from __future__ import annotations

import asyncio
import wave
from collections.abc import Iterable
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

import av
import faster_whisper  # pyright: ignore[reportMissingTypeStubs]  # faster-whisper ships no type stubs.
import numpy as np
import pytest
from faster_whisper.audio import decode_audio  # pyright: ignore[reportMissingTypeStubs]  # faster-whisper ships no type stubs.
from numpy.typing import NDArray

from mirro_worker.clients import audio as audio_module
from mirro_worker.clients.audio import (
    MAX_AUDIO_SECONDS,
    SAMPLE_RATE,
    AudioTooLong,
    decode_limited,
)
from mirro_worker.clients.transcription import Segment, SpeechModel, WhisperTranscriber
from mirro_worker.errors import WorkerError

Samples = NDArray[np.float32]


@dataclass
class TextSegment:
    text: str


def wav_bytes(seconds: float, rate: int = SAMPLE_RATE) -> bytes:
    audio = BytesIO()
    with wave.open(audio, "wb") as recording:
        recording.setnchannels(1)
        recording.setsampwidth(2)
        recording.setframerate(rate)
        recording.writeframes(b"\0\0" * int(rate * seconds))
    return audio.getvalue()


def opus_bytes(seconds: int) -> bytes:
    """Silence compresses to a few hundred bytes per second of audio."""
    out = BytesIO()
    with av.open(out, "w", format="webm") as container:
        stream = container.add_stream(  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType]  # PyAV stubs leave the packet type open.
            "libopus", rate=48_000
        )
        stream.layout = "mono"
        step = 960
        for index in range(48_000 * seconds // step):
            frame = av.AudioFrame.from_ndarray(
                np.zeros((1, step), dtype=np.int16), format="s16", layout="mono"
            )
            frame.sample_rate = 48_000
            frame.pts = index * step
            container.mux(stream.encode(frame))  # pyright: ignore[reportUnknownMemberType]
        container.mux(stream.encode(None))  # pyright: ignore[reportUnknownMemberType]
    return out.getvalue()


class Model:
    def transcribe(
        self,
        audio: Samples,
        **options: object,
    ) -> tuple[Iterable[Segment], object]:
        assert isinstance(audio, np.ndarray)
        assert audio.dtype == np.float32
        assert audio.shape == (1600,)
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
    assert await transcriber.transcribe(wav_bytes(0.1)) == "First second"
    tick = asyncio.get_running_loop().create_future()
    asyncio.get_running_loop().call_later(0, tick.set_result, None)
    await tick
    assert await transcriber.transcribe(wav_bytes(0.1)) == "First second"
    assert len(loaded) == 2


async def test_whisper_reuses_model_before_idle() -> None:
    loaded: list[Model] = []

    def factory() -> SpeechModel:
        model = Model()
        loaded.append(model)
        return model

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=factory)
    assert await transcriber.transcribe(wav_bytes(0.1)) == "First second"
    assert await transcriber.transcribe(wav_bytes(0.1)) == "First second"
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


async def test_whisper_rejects_long_audio_before_loading_the_model() -> None:
    def factory() -> SpeechModel:
        raise AssertionError("the model must not load for rejected audio")

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=factory)
    with pytest.raises(WorkerError) as raised:
        await transcriber.transcribe(wav_bytes(MAX_AUDIO_SECONDS + 5))
    assert raised.value.code == "audio_too_long"


async def test_whisper_rejects_small_file_that_decodes_to_long_audio() -> None:
    audio = opus_bytes(MAX_AUDIO_SECONDS * 4)
    assert len(audio) < 2 << 20

    def factory() -> SpeechModel:
        raise AssertionError("the model must not load for rejected audio")

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=factory)
    with pytest.raises(WorkerError) as raised:
        await transcriber.transcribe(audio)
    assert raised.value.code == "audio_too_long"


async def test_whisper_accepts_audio_at_the_recorder_limit() -> None:
    seen: list[int] = []

    class Counting:
        def transcribe(
            self, audio: Samples, **_: object
        ) -> tuple[Iterable[Segment], object]:
            seen.append(audio.shape[0])
            return [TextSegment("ok")], None

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=Counting)
    assert await transcriber.transcribe(opus_bytes(60)) == "ok"
    assert abs(seen[0] - 60 * SAMPLE_RATE) < SAMPLE_RATE // 2


async def test_whisper_resamples_other_rates_to_16_khz() -> None:
    seen: list[int] = []

    class Counting:
        def transcribe(
            self, audio: Samples, **_: object
        ) -> tuple[Iterable[Segment], object]:
            seen.append(audio.shape[0])
            return [TextSegment("ok")], None

    transcriber = WhisperTranscriber("base.en", "/models", model_factory=Counting)
    await transcriber.transcribe(wav_bytes(1, rate=48_000))
    assert abs(seen[0] - SAMPLE_RATE) <= 2


def test_decoder_stops_at_the_sample_cap_when_the_header_is_within_limits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(audio_module, "MAX_SAMPLES", SAMPLE_RATE)
    with pytest.raises(AudioTooLong):
        decode_limited(wav_bytes(3))


def recording_whisper_model(
    monkeypatch: pytest.MonkeyPatch,
) -> list[tuple[tuple[object, ...], dict[str, object]]]:
    calls: list[tuple[tuple[object, ...], dict[str, object]]] = []

    class RecordingWhisperModel:
        def __init__(self, *args: object, **kwargs: object) -> None:
            calls.append((args, kwargs))

    monkeypatch.setattr(faster_whisper, "WhisperModel", RecordingWhisperModel)
    return calls


def test_whisper_loads_the_bundled_model_without_the_network(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls = recording_whisper_model(monkeypatch)
    (tmp_path / "model-name").write_text("base.en\n")
    WhisperTranscriber("base.en", "/models", bundled_dir=tmp_path)._load_model()  # pyright: ignore[reportPrivateUsage]  # The lazy load is private; a job would trigger it.
    assert calls == [
        (
            (str(tmp_path),),
            {
                "device": "cpu",
                "compute_type": "int8",
                "cpu_threads": 2,
                "local_files_only": True,
            },
        )
    ]


@pytest.mark.parametrize("marker", [None, "small.en"])
def test_whisper_downloads_a_model_the_image_does_not_bundle(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, marker: str | None
) -> None:
    calls = recording_whisper_model(monkeypatch)
    if marker is not None:
        (tmp_path / "model-name").write_text(marker)
    WhisperTranscriber("base.en", "/models", bundled_dir=tmp_path)._load_model()  # pyright: ignore[reportPrivateUsage]  # The lazy load is private; a job would trigger it.
    assert calls == [
        (
            ("base.en",),
            {
                "device": "cpu",
                "compute_type": "int8",
                "cpu_threads": 2,
                "download_root": "/models",
            },
        )
    ]
