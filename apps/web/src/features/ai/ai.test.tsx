import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import type { AiJob } from "../../api/gen";
import { BOARD, job, serve, USER } from "../../test/ai-jobs";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { AiPanel } from "./AiPanel";
import { newer, revertMessage } from "./jobs";

configureClient();

function panel(selection: string[] = []) {
  renderWithProviders(
    <AiPanel
      boardId={BOARD}
      userId={USER}
      canRun
      canRevert
      selection={selection}
      origin={() => ({ x: 0, y: 0 })}
    />,
  );
}

describe("AiPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows progress, then offers undo once the job succeeds", async () => {
    serve(
      job({}),
      job({
        status: "succeeded",
        progress: 100,
        changeset: { created: [], updated: [], deleted: [] },
      }),
    );
    panel();
    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(
      await screen.findByRole(
        "button",
        { name: "Undo for everyone" },
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });

  it("needs three selected notes to cluster and has no axe violations", async () => {
    serve(job({ status: "failed", error: "ai_job_timeout" }), job({}));
    panel(["a", "b"]);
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

describe("AiPanel empty list", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never says nothing yet while the first request is on its way", async () => {
    let created = false;
    let finishPost: () => void = () => undefined;
    const posted = new Promise<void>((resolve) => {
      finishPost = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith("/config"))
          return jsonResponse(200, {
            api_url: "http://localhost:3000",
            sync_url: "ws://localhost:3000",
          });
        if (!url.pathname.endsWith("/ai-jobs")) return jsonResponse(200, {});
        if (request.method === "POST") {
          await posted;
          created = true;
          return jsonResponse(202, job({}));
        }
        return jsonResponse(200, {
          items: created ? [job({})] : [],
          next_cursor: null,
        });
      }),
    );
    panel();
    expect(
      await screen.findByText("Nothing yet. Ask Mo to start."),
    ).toBeVisible();

    // From the press until the new request shows, no frame may carry the empty text.
    const empty = /Nothing yet/;
    const seen: boolean[] = [];
    const watcher = new MutationObserver(() =>
      seen.push(empty.test(document.body.textContent)),
    );
    watcher.observe(document.body, { childList: true, subtree: true });
    await userEvent.click(
      screen.getByRole("button", { name: "Summarize board" }),
    );
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    finishPost();
    expect(await screen.findByRole("progressbar")).toBeVisible();
    watcher.disconnect();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    expect(seen).not.toContain(true);
  });
});

describe("AiPanel single flight", () => {
  afterEach(() => vi.unstubAllGlobals());

  function serveCreate(created: AiJob) {
    let finishPost: () => void = () => undefined;
    const posted = new Promise<void>((resolve) => {
      finishPost = resolve;
    });
    let sent = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith("/config"))
          return jsonResponse(200, {
            api_url: "http://localhost:3000",
            sync_url: "ws://localhost:3000",
          });
        if (!url.pathname.endsWith("/ai-jobs"))
          return jsonResponse(200, created);
        if (request.method === "POST") {
          sent += 1;
          await posted;
          return jsonResponse(202, created);
        }
        return jsonResponse(200, {
          items: sent > 0 ? [created] : [],
          next_cursor: null,
        });
      }),
    );
    return { finishPost, sent: () => sent };
  }

  it("sends one request for a double press while the first is on its way", async () => {
    const server = serveCreate(job({ kind: "summary" }));
    panel();
    await userEvent.dblClick(
      await screen.findByRole("button", { name: "Summarize board" }),
    );
    expect(server.sent()).toBe(1);
    expect(
      screen.getByRole("button", { name: "Summarize board" }),
    ).toHaveAttribute("data-pending");
    server.finishPost();
  });

  it("shows the diagram as pending and locks the prompt until the job ends", async () => {
    const server = serveCreate(job({ kind: "diagram" }));
    panel();
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Diagram prompt/ }),
      "a login flow",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Draw a diagram" }),
    );
    const field = screen.getByRole("textbox", { name: /Diagram prompt/ });
    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveValue("a login flow");
    expect(
      screen.getByRole("button", { name: "Draw a diagram" }),
    ).toHaveAttribute("data-pending");
    expect(await screen.findByText(/Mo is drawing your diagram/)).toBeVisible();
    // A second submit while the job runs sends nothing.
    await userEvent.type(field, "{Enter}");
    server.finishPost();
    expect(server.sent()).toBe(1);
    expect(await screen.findByText(/Grouping notes\./)).toBeVisible();
  });
});

describe("AiPanel diagram prompt", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A diagram request that stays running for one poll, then finishes with the given job. */
  function serveDiagram(final: AiJob) {
    const running = job({ kind: "diagram" });
    let state: "empty" | "running" | "final" = "empty";
    let polls = 0;
    function respond(request: Request): Response {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/config"))
        return jsonResponse(200, {
          api_url: "http://localhost:3000",
          sync_url: "ws://localhost:3000",
        });
      if (url.pathname.endsWith("/ai-jobs")) {
        if (request.method === "POST") {
          state = "running";
          return jsonResponse(202, running);
        }
        const item = state === "final" ? final : running;
        return jsonResponse(200, {
          items: state === "empty" ? [] : [item],
          next_cursor: null,
        });
      }
      polls += 1;
      if (polls === 1) return jsonResponse(200, running);
      state = "final";
      return jsonResponse(200, final);
    }
    vi.stubGlobal(
      "fetch",
      vi.fn((request: Request) => Promise.resolve(respond(request))),
    );
  }

  async function draw() {
    panel();
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Diagram prompt/ }),
      "a login flow",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Draw a diagram" }),
    );
    expect(await screen.findByText(/Mo is drawing your diagram/)).toBeVisible();
  }

  it("clears the prompt after the diagram succeeds", async () => {
    serveDiagram(job({ kind: "diagram", status: "succeeded", progress: 100 }));
    await draw();
    await waitFor(
      () =>
        expect(
          screen.getByRole("textbox", { name: /Diagram prompt/ }),
        ).toHaveValue(""),
      { timeout: 3000 },
    );
  });

  it("keeps the prompt after the diagram fails", async () => {
    serveDiagram(
      job({ kind: "diagram", status: "failed", error: "ai_job_timeout" }),
    );
    await draw();
    await waitFor(
      () =>
        expect(
          screen.queryByText(/Mo is drawing your diagram/),
        ).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(screen.getByRole("textbox", { name: /Diagram prompt/ })).toHaveValue(
      "a login flow",
    );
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
