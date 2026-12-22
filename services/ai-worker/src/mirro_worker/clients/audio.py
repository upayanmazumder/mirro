from __future__ import annotations

from io import BytesIO

import av
import av.error
import numpy as np
from numpy.typing import NDArray

SAMPLE_RATE = 16_000
# The recorder stops at 60 s. The extra seconds absorb container rounding.
MAX_AUDIO_SECONDS = 65
MAX_SAMPLES = MAX_AUDIO_SECONDS * SAMPLE_RATE
_MICROSECONDS = 1_000_000


class AudioTooLong(Exception):
    pass


class AudioUnreadable(Exception):
    pass


def _pcm(frame: av.AudioFrame) -> NDArray[np.int16]:
    return frame.to_ndarray().reshape(-1).astype(np.int16, copy=False)


def decode_limited(audio: bytes) -> NDArray[np.float32]:
    """Decodes to 16 kHz mono float samples and stops once the cap is passed.

    Small compressed files can expand into hours of samples, so the header
    duration is checked first and the decoder never produces more than the cap.
    """
    try:
        with av.open(BytesIO(audio), mode="r") as container:
            if not container.streams.audio:
                raise AudioUnreadable
            duration = container.duration
            if duration is not None and duration > MAX_AUDIO_SECONDS * _MICROSECONDS:
                raise AudioTooLong
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            chunks: list[NDArray[np.int16]] = []
            total = 0
            for frame in container.decode(audio=0):
                for resampled in resampler.resample(frame):
                    total += resampled.samples
                    if total > MAX_SAMPLES:
                        raise AudioTooLong
                    chunks.append(_pcm(resampled))
            for resampled in resampler.resample(None):
                total += resampled.samples
                if total > MAX_SAMPLES:
                    raise AudioTooLong
                chunks.append(_pcm(resampled))
    except av.error.FFmpegError as exc:
        raise AudioUnreadable from exc
    if not chunks:
        raise AudioUnreadable
    return np.concatenate(chunks).astype(np.float32) / 32768.0
