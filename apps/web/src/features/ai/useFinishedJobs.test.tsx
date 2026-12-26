import { useMutation, useQueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import { listAiJobsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import {
  BOARD,
  job,
  jobReads,
  listReads,
  serve,
  USER,
} from "../../test/ai-jobs";
import { mutations } from "../../api/mutations";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { useFinishedJobs } from "./useFinishedJobs";
import type { AiJob } from "../../api/gen";

configureClient();

const CHANGESET = { created: [], updated: [], deleted: [] };
const OTHER = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

function Watcher({ onApplied }: { onApplied: (job: AiJob) => void }) {
  useFinishedJobs(BOARD, USER, onApplied);
  return null;
}

/** Mounts only the watcher, as the board page does while the AI panel is closed. */
function watch() {
  const onApplied = vi.fn();
  renderWithProviders(<Watcher onApplied={onApplied} />);
  return onApplied;
}

describe("useFinishedJobs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("applies a job that it saw run once, with no panel mounted", async () => {
    const fetch = serve(
      job({}),
      job({ status: "succeeded", progress: 100, changeset: CHANGESET }),
    );
    const onApplied = watch();
    await waitFor(() => expect(onApplied).toHaveBeenCalledOnce(), {
      timeout: 3000,
    });
    expect(onApplied.mock.calls[0]?.[0]).toMatchObject({
      status: "succeeded",
      changeset: CHANGESET,
    });
    // The list reloads once after the job settles, and the job must not apply again.
    await waitFor(() => expect(listReads(fetch)).toBeGreaterThan(1));
    await act(() => Promise.resolve());
    expect(onApplied).toHaveBeenCalledOnce();
  });

  it("never applies a job that was already done at first sight", async () => {
    const done = job({ status: "succeeded", changeset: CHANGESET });
    const fetch = serve(done, done);
    const onApplied = watch();
    await waitFor(() => expect(listReads(fetch)).toBe(1));
    await act(() => Promise.resolve());
    expect(onApplied).not.toHaveBeenCalled();
    expect(jobReads(fetch)).toBe(0);
  });

  it("never applies a failed job", async () => {
    const fetch = serve(
      job({}),
      job({ status: "failed", error: "ai_job_timeout" }),
    );
    const onApplied = watch();
    await waitFor(() => expect(listReads(fetch)).toBeGreaterThan(1), {
      timeout: 3000,
    });
    await act(() => Promise.resolve());
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("never applies a job that someone else started", async () => {
    const fetch = serve(
      job({ requested_by: OTHER }),
      job({ requested_by: OTHER, status: "succeeded", changeset: CHANGESET }),
    );
    const onApplied = watch();
    await waitFor(() => expect(listReads(fetch)).toBe(1));
    await act(() => Promise.resolve());
    expect(onApplied).not.toHaveBeenCalled();
    expect(jobReads(fetch)).toBe(0);
  });

  it("applies a job that this browser created and that finished before the list showed it", async () => {
    const done = job({ status: "succeeded", changeset: CHANGESET });
    let created = false;
    const fetch = vi.fn((request: Request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/config"))
        return Promise.resolve(
          jsonResponse(200, {
            api_url: "http://localhost:3000",
            sync_url: "ws://localhost:3000",
          }),
        );
      if (request.method === "POST") {
        created = true;
        return Promise.resolve(jsonResponse(202, done));
      }
      return Promise.resolve(
        jsonResponse(200, { items: created ? [done] : [], next_cursor: null }),
      );
    });
    vi.stubGlobal("fetch", fetch);
    const onApplied = vi.fn();
    function Starter() {
      useFinishedJobs(BOARD, USER, onApplied);
      const queryClient = useQueryClient();
      const create = useMutation({
        ...mutations.createAiJob(),
        // The panel does the same, so the list shows the new job.
        onSuccess: () =>
          queryClient.invalidateQueries({
            queryKey: listAiJobsQueryKey({ path: { board_id: BOARD } }),
          }),
      });
      return (
        <button
          type="button"
          onClick={() =>
            create.mutate({
              path: { board_id: BOARD },
              body: { kind: "summary", scope: "board" },
            })
          }
        >
          Start
        </button>
      );
    }
    renderWithProviders(<Starter />);
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledOnce());
    // A later list read must not apply it again.
    await waitFor(() => expect(listReads(fetch)).toBeGreaterThan(1));
    await act(() => Promise.resolve());
    expect(onApplied).toHaveBeenCalledOnce();
    expect(jobReads(fetch)).toBe(0);
  });
});
