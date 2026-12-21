from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC

from mirro_worker.clients.board_sync import BoardSync, create_mutation
from mirro_worker.errors import WorkerError
from mirro_worker.features.base import (
    FeatureOutcome,
    changeset_from_response,
    guard_mutations,
    new_object_id,
    parse_string_list,
)
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.grid import Box, SummaryLayout, layout_summary
from mirro_worker.llm.agents import LlmAgents

MAX_TEXT_CHARS = 30_000
STICKY_STYLE = {
    "fill": "#FFE48A",
    "stroke": "#17212B",
    "fontSize": 15,
    "align": "left",
}
TEXT_STYLE = {"fontSize": 15, "align": "left"}


def collect_texts(
    objects: Sequence[sync_pb2.BoardObject],
    selected_ids: set[str] | None,
) -> list[str]:
    filtered = [
        obj
        for obj in objects
        if obj.type != sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR
        and (selected_ids is None or obj.id in selected_ids)
        and obj.text.strip()
    ]
    filtered.sort(key=lambda obj: (obj.y, obj.x, obj.id))
    texts: list[str] = []
    remaining = MAX_TEXT_CHARS
    for obj in filtered:
        if remaining <= 0:
            break
        text = obj.text.strip()
        if len(text) > remaining:
            text = text[:remaining]
        texts.append(text)
        remaining -= len(text)
    return texts


def board_bounds(objects: Sequence[sync_pb2.BoardObject]) -> Box:
    if not objects:
        return Box(0.0, 0.0, 0.0, 0.0)
    min_x = min(obj.x for obj in objects)
    min_y = min(obj.y for obj in objects)
    max_x = max(obj.x + obj.w for obj in objects)
    max_y = max(obj.y + obj.h for obj in objects)
    return Box(min_x, min_y, max_x - min_x, max_y - min_y)


@dataclass(frozen=True, slots=True)
class SummaryState:
    summary: str
    key_points: tuple[str, ...]
    action_items: tuple[str, ...]
    date: str
    bounds: Box


@dataclass(frozen=True, slots=True)
class SummaryActionPlan:
    id: str
    x: float
    y: float
    w: float
    h: float
    text: str


@dataclass(frozen=True, slots=True)
class SummaryPlan:
    frame_id: str
    frame_label: str
    layout: SummaryLayout
    text_id: str
    summary: str
    actions: tuple[SummaryActionPlan, ...]
    key_points: tuple[str, ...]
    action_items: tuple[str, ...]


class SummaryFeature:
    def __init__(self, agents: LlmAgents, board_sync: BoardSync) -> None:
        self._agents = agents
        self._board_sync = board_sync

    async def think(
        self,
        job: AiJob,
        objects: Sequence[sync_pb2.BoardObject],
    ) -> SummaryState:
        scope = job.input.get("scope", "board")
        if scope == "selection":
            selected = set(parse_string_list(job.input.get("object_ids")))
        elif scope == "board":
            selected = None
        else:
            raise WorkerError("ai_output_invalid")
        texts = collect_texts(objects, selected)
        payload = {"texts": texts}
        output = await self._agents.board_summary(
            json.dumps(payload, ensure_ascii=False)
        )
        date = job.created_at.astimezone(UTC).date().isoformat()
        return SummaryState(
            summary=output.summary,
            key_points=tuple(output.key_points),
            action_items=tuple(output.action_items),
            date=date,
            bounds=board_bounds(objects),
        )

    async def layout(self, job: AiJob, state: SummaryState) -> SummaryPlan:
        del job
        box_layout = layout_summary(state.bounds, state.summary, state.action_items)
        actions = tuple(
            SummaryActionPlan(
                id=new_object_id(),
                x=box.x,
                y=box.y,
                w=box.w,
                h=box.h,
                text=text,
            )
            for box, text in zip(box_layout.actions, state.action_items, strict=True)
        )
        return SummaryPlan(
            frame_id=new_object_id(),
            frame_label=f"Board summary · {state.date}",
            layout=box_layout,
            text_id=new_object_id(),
            summary=state.summary,
            actions=actions,
            key_points=state.key_points,
            action_items=state.action_items,
        )

    async def apply(self, job: AiJob, plan: SummaryPlan) -> FeatureOutcome:
        frame = plan.layout.frame
        text_box = plan.layout.text
        mutations: list[sync_pb2.Mutation] = [
            create_mutation(
                {
                    "id": plan.frame_id,
                    "type": "frame",
                    "x": frame.x,
                    "y": frame.y,
                    "w": frame.w,
                    "h": frame.h,
                    "text": plan.frame_label,
                }
            ),
            create_mutation(
                {
                    "id": plan.text_id,
                    "type": "text",
                    "x": text_box.x,
                    "y": text_box.y,
                    "w": text_box.w,
                    "h": text_box.h,
                    "text": plan.summary,
                    "parent": plan.frame_id,
                    "style": TEXT_STYLE,
                }
            ),
        ]
        for action in plan.actions:
            mutations.append(
                create_mutation(
                    {
                        "id": action.id,
                        "type": "sticky",
                        "x": action.x,
                        "y": action.y,
                        "w": action.w,
                        "h": action.h,
                        "text": action.text,
                        "parent": plan.frame_id,
                        "style": STICKY_STYLE,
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
            "summary": plan.summary,
            "key_points": list(plan.key_points),
            "action_items": list(plan.action_items),
        }
        return FeatureOutcome(
            result=result,
            changeset=changeset_from_response(response),
        )
