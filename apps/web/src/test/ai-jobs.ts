import { vi, type Mock } from "vitest";
import type { AiJob } from "../api/gen";
import { jsonResponse } from "./render";

export const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
export const BOARD = "5d2f0e7a-1c3b-4a6d-8e9f-0a1b2c3d4e5f";

export function job(overrides: Partial<AiJob>): AiJob {
  return {
    id: "9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
    board_id: BOARD,
    kind: "cluster",
    status: "running",
    progress: 40,
    stage: "Grouping notes",
    input: {},
    result: null,
    changeset: null,
    error: null,
    attempts: 1,
    requested_by: USER,
    created_at: "2026-12-21T10:00:00Z",
    started_at: "2026-12-21T10:00:01Z",
    finished_at: null,
    ...overrides,
  };
}

export type FetchMock = Mock<(request: Request) => Promise<Response>>;

/** How many times the page read the board's job list. */
export function listReads(fetch: FetchMock): number {
  return fetch.mock.calls.filter(
    ([request]) =>
      request.method === "GET" &&
      new URL(request.url).pathname.endsWith("/ai-jobs"),
  ).length;
}

/** How many times the page polled one job. */
export function jobReads(fetch: FetchMock): number {
  return fetch.mock.calls.filter(
    ([request]) =>
      request.method === "GET" &&
      new URL(request.url).pathname.includes("/api/ai-jobs/"),
  ).length;
}

/** The list shows the running job until the first poll, which returns the finished job. */
export function serve(running: AiJob, finished: AiJob): FetchMock {
  let listed = running;
  const fetch = vi.fn((request: Request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/config"))
      return Promise.resolve(
        jsonResponse(200, {
          api_url: "http://localhost:3000",
          sync_url: "ws://localhost:3000",
        }),
      );
    if (url.pathname.endsWith("/ai-jobs"))
      return Promise.resolve(
        jsonResponse(200, { items: [listed], next_cursor: null }),
      );
    listed = finished;
    return Promise.resolve(jsonResponse(200, finished));
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
