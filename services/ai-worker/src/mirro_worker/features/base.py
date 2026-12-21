from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol, TypeVar

from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2

StateT = TypeVar("StateT")
PlanT = TypeVar("PlanT")


@dataclass(frozen=True, slots=True)
class FeatureOutcome:
    result: dict[str, Any]
    changeset: dict[str, Any]


class Feature(Protocol[StateT, PlanT]):
    async def think(
        self, job: AiJob, objects: Sequence[sync_pb2.BoardObject]
    ) -> StateT: ...
    async def layout(self, job: AiJob, state: StateT) -> PlanT: ...
    async def apply(self, job: AiJob, plan: PlanT) -> FeatureOutcome: ...
