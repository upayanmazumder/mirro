from __future__ import annotations

import json
import re
import textwrap
from collections.abc import Sequence
from dataclasses import dataclass

from mirro_worker.clients.board_sync import BoardSync, create_mutation
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.clients.transcription import Transcriber
from mirro_worker.errors import WorkerError
from mirro_worker.features.base import (
    FeatureOutcome,
    changeset_from_response,
    guard_mutations,
    new_object_id,
)
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.grid import grid_positions
from mirro_worker.llm.agents import LlmAgents


@dataclass(frozen=True, slots=True)
class VoiceState:
    transcript: str
    notes: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class VoicePlan:
    state: VoiceState
    mutations: tuple[sync_pb2.Mutation, ...]


def sentence_notes(transcript: str) -> list[str]:
    notes: list[str] = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", transcript.strip()):
        for chunk in textwrap.wrap(sentence.strip(), width=140):
            notes.append(chunk)
            if len(notes) == 12:
                return notes
    return notes


class VoiceFeature:
    def __init__(
        self,
        agents: LlmAgents,
        internal_api: InternalApi,
        board_sync: BoardSync,
        transcriber: Transcriber,
    ) -> None:
        self._agents = agents
        self._internal = internal_api
        self._board_sync = board_sync
        self._transcriber = transcriber

    async def think(
        self, job: AiJob, objects: Sequence[sync_pb2.BoardObject]
    ) -> VoiceState:
        del objects
        audio, _ = await self._internal.get_audio(job.id)
        transcript = (await self._transcriber.transcribe(audio)).strip()
        if not transcript:
            raise WorkerError("ai_output_invalid")
        try:
            output = await self._agents.voice_notes(
                json.dumps({"transcript": transcript})
            )
            notes = output.notes
        except WorkerError as exc:
            if exc.code not in {
                "ai_provider_unavailable",
                "ai_output_invalid",
                "ai_job_timeout",
            }:
                raise
            notes = sentence_notes(transcript)
        if not notes:
            raise WorkerError("ai_output_invalid")
        return VoiceState(transcript=transcript, notes=tuple(notes))

    async def layout(self, job: AiJob, state: VoiceState) -> VoicePlan:
        positions = grid_positions(
            len(state.notes), float(job.input["x"]), float(job.input["y"]), 200.0, 120.0
        )
        mutations = tuple(
            create_mutation(
                {
                    "id": new_object_id(),
                    "type": "sticky",
                    "x": x,
                    "y": y,
                    "w": 200.0,
                    "h": 120.0,
                    "text": text,
                    "style": {"fill": "#FFE48A", "fontSize": 15, "align": "left"},
                }
            )
            for text, (x, y) in zip(state.notes, positions, strict=True)
        )
        guard_mutations(mutations, allowed_update_ids=set())
        return VoicePlan(state=state, mutations=mutations)

    async def apply(self, job: AiJob, plan: VoicePlan) -> FeatureOutcome:
        response = await self._board_sync.apply_mutations(
            str(job.board_id), str(job.requested_by), f"ai:{job.id}", plan.mutations
        )
        return FeatureOutcome(
            result={
                "transcript": plan.state.transcript,
                "notes": list(plan.state.notes),
            },
            changeset=changeset_from_response(response),
        )
