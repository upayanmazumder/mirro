from __future__ import annotations

import json
import os
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol, TypeVar, cast

from mirro_worker.errors import WorkerError
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2

StateT = TypeVar("StateT")
PlanT = TypeVar("PlanT")

MAX_CREATED_OBJECTS = 40
_ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def new_object_id() -> str:
    timestamp_ms = time.time_ns() // 1_000_000
    randomness = int.from_bytes(os.urandom(10), "big")
    value = (timestamp_ms << 80) | randomness
    chars = [_ULID_ALPHABET[(value >> (shift * 5)) & 31] for shift in range(25, -1, -1)]
    return "".join(chars)


def parse_record(value: object) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise WorkerError("ai_output_invalid")
    return cast(dict[str, Any], value)


def parse_string_list(value: object) -> list[str]:
    if not isinstance(value, list):
        raise WorkerError("ai_output_invalid")
    items = cast(list[Any], value)
    if not all(isinstance(item, str) for item in items):
        raise WorkerError("ai_output_invalid")
    return [cast(str, item) for item in items]


def guard_mutations(
    mutations: Sequence[sync_pb2.Mutation],
    *,
    allowed_update_ids: set[str],
) -> None:
    created = 0
    for mutation in mutations:
        operation = mutation.WhichOneof("operation")
        if operation == "create":
            created += 1
        elif operation == "update":
            if mutation.update.id not in allowed_update_ids:
                raise WorkerError("ai_output_invalid")
        else:
            raise WorkerError("ai_output_invalid")
    if created > MAX_CREATED_OBJECTS:
        raise WorkerError("ai_output_invalid")


def changeset_from_response(
    response: sync_pb2.ApplyMutationsResponse,
) -> dict[str, Any]:
    if not response.changeset_json:
        return {}
    try:
        decoded: object = json.loads(response.changeset_json)
    except ValueError as exc:
        raise WorkerError("internal_error", cause=exc) from exc
    if not isinstance(decoded, dict):
        raise WorkerError("internal_error")
    return cast(dict[str, Any], decoded)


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
