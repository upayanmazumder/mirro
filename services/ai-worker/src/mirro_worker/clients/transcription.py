from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Protocol, cast

import numpy as np
from numpy.typing import NDArray

from mirro_worker.clients.audio import AudioTooLong, AudioUnreadable, decode_limited
from mirro_worker.errors import WorkerError

IDLE_SECONDS = 300.0
# The image build downloads the default Whisper model here and writes its name to
# MODEL_NAME_FILE. The model cache at /models starts empty on every worker start.
# A voice job that relied on it would download from Hugging Face and fail when the
# hub rate limits.
BUNDLED_MODEL_DIR = Path("/opt/models/whisper")
MODEL_NAME_FILE = "model-name"


class Transcriber(Protocol):
    async def transcribe(self, audio: bytes) -> str: ...


class Segment(Protocol):
    @property
    def text(self) -> str: ...


class SpeechModel(Protocol):
    def transcribe(
        self,
        audio: NDArray[np.float32],
        **_options: object,
    ) -> tuple[Iterable[Segment], object]: ...


class WhisperTranscriber:
    def __init__(
        self,
        model_name: str,
        cache_dir: str,
        *,
        model_factory: Callable[[], SpeechModel] | None = None,
        idle_seconds: float = IDLE_SECONDS,
        bundled_dir: Path = BUNDLED_MODEL_DIR,
    ) -> None:
        self._model_name = model_name
        self._cache_dir = cache_dir
        self._bundled_dir = bundled_dir
        self._factory = model_factory or self._load_model
        self._idle_seconds = idle_seconds
        self._model: SpeechModel | None = None
        self._idle: asyncio.TimerHandle | None = None
        self._lock = asyncio.Lock()

    def _is_bundled(self) -> bool:
        try:
            name = (self._bundled_dir / MODEL_NAME_FILE).read_text().strip()
        except FileNotFoundError:
            return False
        return name == self._model_name

    def _load_model(self) -> SpeechModel:
        from faster_whisper import WhisperModel  # pyright: ignore[reportMissingTypeStubs]  # faster-whisper ships no type stubs.

        if self._is_bundled():
            # A directory path makes faster-whisper skip the hub lookup.
            return cast(
                SpeechModel,
                WhisperModel(
                    str(self._bundled_dir),
                    device="cpu",
                    compute_type="int8",
                    cpu_threads=2,
                    local_files_only=True,
                ),
            )
        return cast(
            SpeechModel,
            WhisperModel(
                self._model_name,
                device="cpu",
                compute_type="int8",
                cpu_threads=2,
                download_root=self._cache_dir,
            ),
        )

    async def transcribe(self, audio: bytes) -> str:
        async with self._lock:
            if self._idle is not None:
                self._idle.cancel()
            try:
                return await asyncio.to_thread(self._transcribe, audio)
            except AudioTooLong as exc:
                raise WorkerError("audio_too_long", cause=exc) from exc
            except (AudioUnreadable, OSError, RuntimeError, ValueError) as exc:
                raise WorkerError("ai_output_invalid", cause=exc) from exc
            finally:
                self._idle = asyncio.get_running_loop().call_later(
                    self._idle_seconds, self._unload
                )

    def _transcribe(self, audio: bytes) -> str:
        samples = decode_limited(audio)
        if self._model is None:
            self._model = self._factory()
        segments, _ = self._model.transcribe(
            samples, language="en", beam_size=1, clip_timestamps=[0.0, 60.0]
        )
        return " ".join(segment.text.strip() for segment in segments).strip()[:30_000]

    def _unload(self) -> None:
        self._model = None
        self._idle = None
