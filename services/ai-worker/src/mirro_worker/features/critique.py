from __future__ import annotations

import json
from collections.abc import Sequence
from uuid import UUID

from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.errors import InternalApiError, InternalApiTransportError, WorkerError
from mirro_worker.features.base import FeatureOutcome
from mirro_worker.gen.internal_api import AiJob, ThreadInput
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.llm.agents import DesignCritique, LlmAgents

MAX_BOARD_TEXT = 30_000


class CritiqueFeature:
    def __init__(self, agents: LlmAgents, internal_api: InternalApi) -> None:
        self._agents = agents
        self._internal = internal_api

    async def think(
        self, job: AiJob, objects: Sequence[sync_pb2.BoardObject]
    ) -> DesignCritique:
        del job
        remaining = MAX_BOARD_TEXT
        content: list[dict[str, object]] = []
        for obj in sorted(objects, key=lambda obj: (obj.y, obj.x, obj.id)):
            if remaining <= 0:
                break
            text = obj.text.strip()[:remaining]
            if text:
                content.append({"id": obj.id, "text": text, "x": obj.x, "y": obj.y})
                remaining -= len(text)
        output = await self._agents.design_critique(json.dumps({"objects": content}))
        ids = {obj.id for obj in objects}
        if any(
            f.object_id is not None and f.object_id not in ids for f in output.findings
        ):
            raise WorkerError("ai_output_invalid")
        return output

    async def layout(self, job: AiJob, state: DesignCritique) -> DesignCritique:
        del job
        return state

    async def apply(self, job: AiJob, plan: DesignCritique) -> FeatureOutcome:
        created: list[UUID] = []
        try:
            for finding in plan.findings:
                thread = await self._internal.create_thread(
                    job.board_id,
                    ThreadInput(
                        body=finding.body,
                        object_id=finding.object_id,
                        anchor_x=finding.anchor_x,
                        anchor_y=finding.anchor_y,
                    ),
                )
                created.append(thread.id)
        except InternalApiError, InternalApiTransportError:
            for thread_id in created:
                await self._internal.delete_thread(thread_id)
            raise
        return FeatureOutcome(
            result=plan.model_dump(mode="json"),
            changeset={"comment_thread_ids": [str(thread_id) for thread_id in created]},
        )
