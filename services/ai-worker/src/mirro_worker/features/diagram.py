from __future__ import annotations

import asyncio
import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from mirro_worker.clients.board_sync import BoardSync, create_mutation
from mirro_worker.errors import WorkerError
from mirro_worker.features.base import (
    FeatureOutcome,
    changeset_from_response,
    guard_mutations,
    new_object_id,
)
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.graphviz import (
    WIDE_NODE_SEPARATION_INCHES,
    DiagramLayout,
    DotRunner,
    SubprocessDotRunner,
    build_dot,
    layout_diagram,
)
from mirro_worker.layout.grid import Box
from mirro_worker.layout.score import layout_score
from mirro_worker.llm.agents import DiagramGraph, LlmAgents


@dataclass(frozen=True, slots=True)
class DiagramState:
    graph: DiagramGraph
    origin_x: float
    origin_y: float
    occupied: tuple[Box, ...]


class DiagramFeature:
    def __init__(
        self,
        agents: LlmAgents,
        board_sync: BoardSync,
        dot_runner: DotRunner | None = None,
    ) -> None:
        self._agents = agents
        self._board_sync = board_sync
        self._dot_runner = dot_runner or SubprocessDotRunner()

    async def think(
        self,
        job: AiJob,
        objects: Sequence[sync_pb2.BoardObject],
    ) -> DiagramState:
        prompt = job.input.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            raise WorkerError("ai_output_invalid")
        origin_x = _coordinate(job.input.get("x"))
        origin_y = _coordinate(job.input.get("y"))
        payload = {"prompt": prompt}
        graph = await self._agents.diagram_graph(
            json.dumps(payload, ensure_ascii=False)
        )
        # Connectors follow their shapes, so only shapes count as occupied space.
        occupied = tuple(
            Box(obj.x, obj.y, obj.w, obj.h)
            for obj in objects
            if obj.type != sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR
        )
        return DiagramState(
            graph=graph, origin_x=origin_x, origin_y=origin_y, occupied=occupied
        )

    async def layout(self, job: AiJob, state: DiagramState) -> DiagramLayout:
        del job
        # Long chains read better top down or in a taller left to right layout.
        # Wide fan-outs read better left to right. Lay out all three and keep the
        # cleanest one. A tie keeps plain left to right, the first candidate.
        rendered = await asyncio.gather(
            self._dot_runner.render(build_dot(state.graph, "LR")),
            self._dot_runner.render(build_dot(state.graph, "TB")),
            self._dot_runner.render(
                build_dot(state.graph, "LR", WIDE_NODE_SEPARATION_INCHES)
            ),
        )
        layouts = [
            layout_diagram(
                state.graph,
                dot_json,
                state.origin_x,
                state.origin_y,
                new_object_id,
                occupied=state.occupied,
            )
            for dot_json in rendered
        ]
        return min(layouts, key=layout_score)

    async def apply(self, job: AiJob, plan: DiagramLayout) -> FeatureOutcome:
        mutations: list[sync_pb2.Mutation] = []
        for frame in plan.frames:
            mutations.append(
                create_mutation(
                    {
                        "id": frame.id,
                        "type": "frame",
                        "x": frame.x,
                        "y": frame.y,
                        "w": frame.w,
                        "h": frame.h,
                        "text": frame.text,
                    }
                )
            )
        for node in plan.nodes:
            fields: dict[str, Any] = {
                "id": node.id,
                "type": node.kind,
                "x": node.x,
                "y": node.y,
                "w": node.w,
                "h": node.h,
                "text": node.text,
                "style": {"fill": node.fill},
            }
            if node.parent is not None:
                fields["parent"] = node.parent
            mutations.append(create_mutation(fields))
        for edge in plan.edges:
            mutations.append(
                create_mutation(
                    {
                        "id": edge.id,
                        "type": "connector",
                        "x": edge.x,
                        "y": edge.y,
                        "w": edge.w,
                        "h": edge.h,
                        "text": edge.text,
                        "from": {
                            "objectId": edge.source_id,
                            "anchor": edge.source_anchor,
                            "x": edge.source_x,
                            "y": edge.source_y,
                        },
                        "to": {
                            "objectId": edge.target_id,
                            "anchor": edge.target_anchor,
                            "x": edge.target_x,
                            "y": edge.target_y,
                        },
                    }
                )
            )
        guard_mutations(mutations, allowed_update_ids=set())
        response = await self._board_sync.apply_mutations(
            str(job.board_id),
            str(job.requested_by),
            f"ai:{job.id}",
            mutations,
        )
        result = {
            "nodes": len(plan.nodes),
            "edges": len(plan.edges),
            "groups": [frame.text for frame in plan.frames],
        }
        return FeatureOutcome(
            result=result,
            changeset=changeset_from_response(response),
        )


def _coordinate(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise WorkerError("ai_output_invalid")
    return float(value)
