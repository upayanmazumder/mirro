import type { Point } from "@mirro/board-model";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toUserMessage } from "../../api/errors";
import { listAiJobsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { AI_JOB_CREATE } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import {
  audioProblem,
  createVoiceJob,
  MAX_RECORD_MS,
  pickMimeType,
} from "./voice";

interface VoiceRecorderProps {
  boardId: string;
  isDisabled: boolean;
  /** Where the notes go: the middle of the visible part of the board. */
  origin: () => Point;
}

interface Recording {
  recorder: MediaRecorder;
  stream: MediaStream;
  timer: number;
}

/** Records up to 60 s with MediaRecorder and sends the audio as a voice job. */
export function VoiceRecorder({
  boardId,
  isDisabled,
  origin,
}: VoiceRecorderProps) {
  const queryClient = useQueryClient();
  const recording = useRef<Recording | null>(null);
  const [isRecording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const send = useMutation({
    mutationKey: AI_JOB_CREATE,
    mutationFn: (audio: Blob) =>
      createVoiceJob(boardId, audio, origin(), crypto.randomUUID()),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: listAiJobsQueryKey({ path: { board_id: boardId } }),
      }),
  });

  // Release the microphone when the panel closes during a recording.
  useEffect(
    () => () => {
      const current = recording.current;
      if (current === null) return;
      window.clearInterval(current.timer);
      current.recorder.ondataavailable = null;
      if (current.recorder.state !== "inactive") current.recorder.stop();
      for (const track of current.stream.getTracks()) track.stop();
    },
    [],
  );

  function finish(keep: boolean) {
    const current = recording.current;
    if (current === null) return;
    recording.current = null;
    window.clearInterval(current.timer);
    if (!keep) current.recorder.ondataavailable = null;
    current.recorder.stop();
    for (const track of current.stream.getTracks()) track.stop();
    setRecording(false);
  }

  async function start() {
    if (send.isPending) return;
    setProblem(null);
    send.reset();
    const type = pickMimeType((value) => MediaRecorder.isTypeSupported(value));
    if (type === null) {
      setProblem("This browser cannot record WebM or Ogg audio.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setProblem(
        "The browser did not give access to the microphone. Allow it in the site settings, then try again.",
      );
      return;
    }
    const recorder = new MediaRecorder(stream, { mimeType: type });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      chunks.push(event.data);
      if (recorder.state !== "inactive") return;
      const audio = new Blob(chunks, { type });
      const reason = audioProblem(audio);
      if (reason === null) send.mutate(audio);
      else setProblem(reason);
    };
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      setSeconds(Math.min(60, Math.floor(elapsed / 1000)));
      if (elapsed >= MAX_RECORD_MS) finish(true);
    }, 250);
    recording.current = { recorder, stream, timer };
    recorder.start();
    setSeconds(0);
    setRecording(true);
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-bold">Record your ideas</h3>
      {isRecording ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onPress={() => finish(true)}>
            <Square aria-hidden size={16} />
            Stop and send
          </Button>
          <Button variant="quiet" onPress={() => finish(false)}>
            Discard
          </Button>
          <output aria-label="Recording time">{seconds} s of 60 s</output>
        </div>
      ) : (
        <Button
          isDisabled={isDisabled}
          isPending={send.isPending}
          onPress={() => void start()}
        >
          <Mic aria-hidden size={16} />
          Record voice notes
        </Button>
      )}
      <p className="text-sm">
        Speak for up to 60 seconds. Each idea becomes a sticky note.
      </p>
      {problem !== null || send.error ? (
        <FormError
          message={problem ?? (send.error ? toUserMessage(send.error) : null)}
        />
      ) : null}
    </div>
  );
}
