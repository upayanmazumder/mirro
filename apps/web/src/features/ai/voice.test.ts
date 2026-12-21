import { Blob as NodeBlob } from "node:buffer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import {
  audioProblem,
  createVoiceJob,
  MAX_AUDIO_BYTES,
  pickMimeType,
} from "./voice";

configureClient();

const BOARD = "5d2f0e7a-1c3b-4a6d-8e9f-0a1b2c3d4e5f";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const queued = {
  id: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
  board_id: BOARD,
  kind: "voice",
  status: "queued",
  progress: 0,
  stage: "Waiting",
  input: {},
  result: null,
  changeset: null,
  error: null,
  attempts: 0,
  requested_by: "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10",
  created_at: "2026-12-21T10:00:00Z",
  started_at: null,
  finished_at: null,
};

describe("voice", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("picks the first format that the browser records", () => {
    expect(pickMimeType((type) => type.startsWith("audio/ogg"))).toBe(
      "audio/ogg;codecs=opus",
    );
    expect(pickMimeType(() => false)).toBeNull();
  });

  it("refuses empty, large, and unknown recordings", () => {
    expect(audioProblem(new Blob([], { type: "audio/webm" }))).not.toBeNull();
    expect(
      audioProblem(
        new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], { type: "audio/webm" }),
      ),
    ).not.toBeNull();
    expect(audioProblem(new Blob(["x"], { type: "audio/mp4" }))).not.toBeNull();
    expect(
      audioProblem(new Blob(["x"], { type: "audio/webm;codecs=opus" })),
    ).toBeNull();
  });

  it("sends the audio as multipart form data", async () => {
    // jsdom's FormData and Blob do not reach Node's Request, so the test uses Node's own classes.
    const nodeForm = await new Response("a=1", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }).formData();
    vi.stubGlobal("FormData", nodeForm.constructor);
    vi.stubGlobal("Blob", NodeBlob);
    const fetch = vi.fn((request: Request) =>
      Promise.resolve(
        request.url.endsWith("/config")
          ? jsonResponse(200, {
              api_url: "http://localhost:3000",
              sync_url: "ws://localhost:3000",
            })
          : jsonResponse(202, queued),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const audio = new NodeBlob(["x"], { type: "audio/webm" }) as Blob;
    const created = await createVoiceJob(
      BOARD,
      audio,
      { x: 10, y: 20 },
      "key-1",
    );
    expect(created.kind).toBe("voice");
    const request = fetch.mock.calls.at(-1)?.[0] as Request;
    expect(request.headers.get("Content-Type")).toMatch(
      /^multipart\/form-data/,
    );
    expect(request.headers.get("Idempotency-Key")).toBe("key-1");
    const form = await request.formData();
    expect(form.get("kind")).toBe("voice");
    expect(form.get("x")).toBe("10");
    expect(form.get("audio")).toBeInstanceOf(NodeBlob);
  });
});
