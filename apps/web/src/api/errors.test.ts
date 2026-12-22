import { z } from "zod/mini";
import { describe, expect, it } from "vitest";
import {
  ApiError,
  fieldMessage,
  issueFieldErrors,
  toApiError,
  toUserMessage,
} from "./errors";
import { zLoginBody, zLoginResponse } from "./gen/zod.gen";

describe("toApiError", () => {
  it("uses the catalog message for a server error body, not the server text", () => {
    const error = toApiError({
      error: {
        code: "email_taken",
        message: "Server text that the UI must not show",
        request_id: "req-1",
      },
    });
    expect(error.code).toBe("email_taken");
    expect(error.message).toBe(new ApiError("email_taken").message);
    expect(error.message).not.toContain("Server text");
    expect(error.requestId).toBe("req-1");
  });

  it("maps server field errors to catalog field messages", () => {
    const error = toApiError({
      error: {
        code: "validation_error",
        message: "x",
        request_id: "req-2",
        details: [
          { field: "email", code: "invalid_format", message: "x" },
          { field: "password", code: "too_short", message: "x" },
        ],
      },
    });
    expect(error.fieldErrors).toEqual({
      email: "Email has an invalid format.",
      password: "Check Password.",
    });
  });

  it("treats an unknown server code as an internal error", () => {
    expect(
      toApiError({ error: { code: "made_up", message: "x", request_id: "r" } })
        .code,
    ).toBe("internal_error");
  });

  it("maps a failed fetch to a retryable network error", () => {
    const error = toApiError(new TypeError("Failed to fetch"));
    expect(error.code).toBe("network_error");
    expect(toApiError(new TypeError("Load failed")).code).toBe("network_error");
    // A crash in app code is not an outage, so it must not show the server-down page.
    expect(
      toApiError(new TypeError("Cannot read properties of undefined")).code,
    ).toBe("internal_error");
    expect(error.retryable).toBe(true);
  });

  it("maps a timeout to request_timeout", () => {
    expect(toApiError(new DOMException("timeout", "TimeoutError")).code).toBe(
      "request_timeout",
    );
  });

  it("maps a response that fails its schema to invalid_response", () => {
    const result = zLoginResponse.safeParse({ access_token: 1 });
    expect(
      toApiError(result.error, new Response("{}", { status: 200 })).code,
    ).toBe("invalid_response");
  });

  it("maps request input that fails its schema to field errors", () => {
    const result = z
      .object({ name: z.string().check(z.minLength(1)) })
      .safeParse({ name: "" });
    const error = toApiError(result.error);
    expect(error.code).toBe("validation_error");
    expect(error.fieldErrors).toEqual({ name: "Name is required." });
  });

  it("maps a generated request validator failure to field errors", () => {
    const result = zLoginBody.safeParse({
      email: "not-an-email",
      password: "short",
    });
    const error = toApiError(result.error);
    expect(error.code).toBe("validation_error");
    expect(Object.keys(error.fieldErrors)).toEqual(["email", "password"]);
  });

  it("maps a gateway failure without a body by status", () => {
    expect(
      toApiError("Bad gateway", new Response("Bad gateway", { status: 502 }))
        .code,
    ).toBe("service_unavailable");
    expect(toApiError("", new Response("", { status: 418 })).code).toBe(
      "internal_error",
    );
  });

  it("gives a user message for any thrown value", () => {
    expect(toUserMessage(new Error("boom"))).toBe(
      new ApiError("internal_error").message,
    );
  });
});

describe("issueFieldErrors", () => {
  it("fills catalog templates with the schema limits", () => {
    const schema = z.object({
      password: z.string().check(z.minLength(10), z.maxLength(128)),
      name: z.string().check(z.maxLength(3)),
    });
    const result = schema.safeParse({ password: "short", name: "toolong" });
    expect(issueFieldErrors(result.error?.issues ?? [])).toEqual({
      password: "Password must have at least 10 characters.",
      name: "Name must have at most 3 characters.",
    });
  });

  it("keeps the first error for each field", () => {
    const result = z
      .object({ email: z.email().check(z.maxLength(3)) })
      .safeParse({ email: "not-an-email" });
    expect(Object.keys(issueFieldErrors(result.error?.issues ?? []))).toEqual([
      "email",
    ]);
  });
});

describe("fieldMessage", () => {
  it("turns snake case field names into labels", () => {
    expect(fieldMessage("required", "expires_at")).toBe(
      "Expires at is required.",
    );
  });
});
