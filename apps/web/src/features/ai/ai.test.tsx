import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import type { AiJob } from "../../api/gen";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { AiPanel } from "./AiPanel";
import { newer, revertMessage } from "./jobs";

configureClient();

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
const BOARD = "5d2f0e7a-1c3b-4a6d-8e9f-0a1b2c3d4e5f";

function job(overrides: Partial<AiJob>): AiJob {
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

function serve(running: AiJob, finished: AiJob) {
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

function panel(onApplied = vi.fn(), selection: string[] = []) {
  renderWithProviders(
    <AiPanel
      boardId={BOARD}
      userId={USER}
      canRun
      canRevert
      selection={selection}
      origin={() => ({ x: 0, y: 0 })}
      onApplied={onApplied}
    />,
  );
  return onApplied;
}

describe("AiPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows progress, then applies the requester's job once", async () => {
    const changeset = { created: [], updated: [], deleted: [] };
    serve(job({}), job({ status: "succeeded", progress: 100, changeset }));
    const onApplied = panel();
    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    await waitFor(() => expect(onApplied).toHaveBeenCalledOnce(), {
      timeout: 3000,
    });
    expect(onApplied.mock.calls[0]?.[0]).toMatchObject({ changeset });
    expect(
      await screen.findByRole("button", { name: "Undo for everyone" }),
    ).toBeInTheDocument();
  });

  it("needs three selected notes to cluster and has no axe violations", async () => {
    serve(job({ status: "failed", error: "ai_job_timeout" }), job({}));
    panel(vi.fn(), ["a", "b"]);
    expect(
      await screen.findByRole("button", { name: "Cluster selected notes" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Critique design" }),
    ).toBeEnabled();
    expect(
      await screen.findByRole("button", { name: "Record voice notes" }),
    ).toBeEnabled();
    expect(await screen.findByText("Failed")).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("jobs", () => {
  it("reports skipped conflicts after a revert", () => {
    expect(revertMessage(3, 0)).toBe("Undid 3 changes.");
    expect(revertMessage(1, 1)).toBe(
      "Undid 1 change. 1 change stays, because someone edited it after Mo changed it.",
    );
  });

  it("keeps a finished job from the list over an older poll", () => {
    const done = job({ status: "succeeded" });
    expect(newer(done, job({}))).toBe(done);
    expect(newer(job({}), done)).toBe(done);
  });
});
