from __future__ import annotations

from unittest.mock import AsyncMock
from uuid import UUID

import pytest

from conftest import BOARD_ID, USER_ID, make_config, make_job
from feature_fakes import FakeBoardSync, FakeInternalApi, make_runner
from mirro_worker.errors import WorkerError
from mirro_worker.features.voice import VoiceFeature, sentence_notes
from mirro_worker.llm.agents import AgentRunner, build_agent_set
from mirro_worker.llm.providers import build_model


class AudioApi(FakeInternalApi):
    async def get_audio(self, job_id: UUID) -> tuple[bytes, str]:
        assert job_id == self.job.id
        return b"recording", "audio/webm"


class Transcript:
    def __init__(self, text: str) -> None:
        self.text = text
        self.audio: list[bytes] = []

    async def transcribe(self, audio: bytes) -> str:
        self.audio.append(audio)
        return self.text


def agents() -> AgentRunner:
    return AgentRunner(build_agent_set(build_model(make_config())))


async def test_voice_creates_editable_stickies_at_upload_position() -> None:
    job = make_job(kind="voice", input={"x": 100, "y": 200})
    api = AudioApi(job=job)
    board = FakeBoardSync()
    transcript = Transcript("First note. Second note.")
    feature = VoiceFeature(agents(), api, board, transcript)
    assert await make_runner(api, board, {"voice": feature}).process(str(job.id))
    assert transcript.audio == [b"recording"]
    board_id, actor_id, origin, mutations = board.calls[0]
    assert (board_id, actor_id, origin) == (str(BOARD_ID), str(USER_ID), f"ai:{job.id}")
    assert 1 <= len(mutations) <= 12
    assert (mutations[0].create.x, mutations[0].create.y) == (100.0, 200.0)
    assert all(0 < len(m.create.text) <= 140 for m in mutations)
    assert api.completed[0][1] == board.changeset


async def test_voice_provider_failure_uses_bounded_sentence_notes() -> None:
    runner = agents()
    runner.voice_notes = AsyncMock(side_effect=WorkerError("ai_provider_unavailable"))
    job = make_job(kind="voice", input={"x": 0, "y": 0})
    api, board = AudioApi(job=job), FakeBoardSync()
    text = "First task. " + "x" * 300 + ". Last task."
    feature = VoiceFeature(runner, api, board, Transcript(text))
    state = await feature.think(job, [])
    assert state.notes == tuple(sentence_notes(text))
    assert state.notes[0] == "First task."
    assert all(len(note) <= 140 for note in state.notes)
    assert len(sentence_notes("One. " * 20)) == 12


async def test_voice_cancel_before_apply_leaves_board_unchanged() -> None:
    job = make_job(kind="voice", input={"x": 0, "y": 0})
    api, board = AudioApi(job=job, cancel_at=90), FakeBoardSync()
    feature = VoiceFeature(agents(), api, board, Transcript("One note."))
    assert await make_runner(api, board, {"voice": feature}).process(str(job.id))
    assert board.calls == []
    assert api.completed == []


async def test_voice_empty_transcript_fails_without_creating_objects() -> None:
    job = make_job(kind="voice", input={"x": 0, "y": 0})
    api, board = AudioApi(job=job), FakeBoardSync()
    feature = VoiceFeature(agents(), api, board, Transcript("  "))
    with pytest.raises(WorkerError, match="ai_output_invalid"):
        await feature.think(job, [])
    assert board.calls == []
