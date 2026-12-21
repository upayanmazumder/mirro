import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { createBoardRealtimeTicket } from "../../api/gen";
import { boardSocketUrl, boardTicketSource } from "./ticket";

vi.mock("../../api/gen", () => ({ createBoardRealtimeTicket: vi.fn() }));
const create = vi.mocked(createBoardRealtimeTicket);

describe("boardTicketSource", () => {
  it("returns the ticket from the API", async () => {
    create.mockResolvedValueOnce({ data: { ticket: "jwt" } } as never);
    await expect(boardTicketSource("b1")()).resolves.toBe("jwt");
    expect(create).toHaveBeenCalledWith({
      path: { board_id: "b1" },
      throwOnError: true,
    });
  });

  it("returns null when the user has no access, and throws on other errors", async () => {
    create.mockRejectedValueOnce(new ApiError("board_not_found"));
    await expect(boardTicketSource("b1")()).resolves.toBeNull();
    create.mockRejectedValueOnce(new ApiError("service_unavailable"));
    await expect(boardTicketSource("b1")()).rejects.toThrow(ApiError);
  });
});

describe("boardSocketUrl", () => {
  it("puts the board id in the path and the ticket in the query", () => {
    expect(boardSocketUrl("wss://sync.test", "b 1")("a.b+c")).toBe(
      "wss://sync.test/v1/boards/b%201?ticket=a.b%2Bc",
    );
  });
});
