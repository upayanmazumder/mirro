from __future__ import annotations

import asyncio
import wave
from collections.abc import Iterable
from dataclasses import dataclass
from io import BytesIO

import numpy as np
import pytest
from faster_whisper.audio import decode_audio  # pyright: ignore[reportMissingTypeStubs]  # faster-whisper ships no type stubs.

from mirro_worker.clients.transcription import Segment, SpeechModel, WhisperTranscriber
from mirro_worker.errors import WorkerError


@dataclass
class TextSegment:
    text: str


class Model:
    def transcribe(
        self,
        audio: BytesIO,
        **options: object,
    ) -> tuple[Iterable[Segment], object]:
        assert audio.read() == b"recording"
        assert options == {
            "language": "en",
            "beam_size": 1,
            "clip_timestamps": [0.0, 60.0],
        }
        return [TextSegment(" First "), TextSegment(" second ")], None


async def test_whisper_loads_lazily_and_reloads_after_idle() -> None:
    loaded: list[Model] = []

    def factory() -> SpeechModel:
        model = Model()
        loaded.append(model)
        return model

    transcriber = WhisperTranscriber(
        "base.en", "/models", model_factory=factory, idle_seconds=0
    )
    assert loaded == []
    assert await transcriber.transcribe(b"recording") == "First second"
    tick = asyncio.get_running_loop().create_future()
    asyncio.get_running_loop().call_later(0, tick.set_result, None)
    await tick
    assert await transcriber.transcribe(b"recording") == "First second"
    assert len(loaded) == 2


async def test_whisper_reuses_model_before_idle() -> None:
    loaded: list[Model] = []

    def factory() -> SpeechModel:
        model = Model()
        loaded.append(model)
        return model

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=factory)
    assert await transcriber.transcribe(b"recording") == "First second"
    assert await transcriber.transcribe(b"recording") == "First second"
    assert len(loaded) == 1


def test_whisper_decodes_audio_with_installed_pyav() -> None:
    audio = BytesIO()
    with wave.open(audio, "wb") as recording:
        recording.setnchannels(1)
        recording.setsampwidth(2)
        recording.setframerate(16000)
        recording.writeframes(b"\0\0" * 1600)
    audio.seek(0)

    samples = decode_audio(audio)
    assert isinstance(samples, np.ndarray)
    assert samples.shape == (1600,)
    assert not samples.any()


async def test_whisper_decode_failure_is_a_safe_job_error() -> None:
    def factory() -> SpeechModel:
        raise ValueError("bad audio")

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=factory)
    with pytest.raises(WorkerError, match="ai_output_invalid"):
        await transcriber.transcribe(b"invalid")
