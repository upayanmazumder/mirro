import type { Point } from "@mirro/board-model";
import { createAiJob, type AiJob, type AiJobInput } from "../../api/gen";
import { formDataBodySerializer } from "../../api/gen/core/bodySerializer.gen";

/** A recording stops by itself after this time. */
export const MAX_RECORD_MS = 60_000;
/** The API refuses larger audio files. */
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

/** The API takes WebM or Ogg. Chrome and Firefox record WebM, and some browsers record only Ogg. */
const MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/ogg",
];

export function pickMimeType(
  isSupported: (type: string) => boolean,
): string | null {
  return MIME_TYPES.find((type) => isSupported(type)) ?? null;
}

/** Returns the reason that the API would refuse the audio, or null when it is acceptable. */
export function audioProblem(audio: Blob): string | null {
  if (audio.size === 0) return "The recording is empty. Record again.";
  if (audio.size > MAX_AUDIO_BYTES)
    return "The recording is larger than 2 MB. Record a shorter note.";
  if (!/^audio\/(webm|ogg)\b/.test(audio.type))
    return "This browser records a format that Mirro cannot read.";
  return null;
}

/** Sends a recording as a voice job. The notes go in a grid at `origin`. */
export async function createVoiceJob(
  boardId: string,
  audio: Blob,
  origin: Point,
  idempotencyKey: string,
): Promise<AiJob> {
  const { data } = await createAiJob({
    path: { board_id: boardId },
    // The SDK types and validates only the JSON body of this operation. The multipart body
    // is VoiceInput, so it skips that validator, and fetch sets the multipart Content-Type.
    body: {
      kind: "voice",
      audio,
      x: origin.x,
      y: origin.y,
    } as unknown as AiJobInput,
    ...formDataBodySerializer,
    requestValidator: undefined,
    headers: { "Content-Type": null, "Idempotency-Key": idempotencyKey },
    throwOnError: true,
  });
  return data;
}
