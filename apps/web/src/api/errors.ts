import { z } from "zod/mini";
import { errors, fieldMessages, type ErrorCode } from "./errors.gen";
import type { FieldError } from "./gen";

type FieldCode = keyof typeof fieldMessages;
type Limits = { min?: number | bigint; max?: number | bigint };

export type FieldErrors = Record<string, string>;

const retryableCodes = new Set<ErrorCode>([
  "network_error",
  "request_timeout",
  "service_unavailable",
  "rate_limited",
  "idempotency_in_progress",
]);

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors: FieldErrors;
  readonly requestId: string | null;

  constructor(
    code: ErrorCode,
    fieldErrors: FieldErrors = {},
    requestId: string | null = null,
  ) {
    super(errors[code].message);
    this.name = "ApiError";
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.requestId = requestId;
  }

  get retryable(): boolean {
    return retryableCodes.has(this.code);
  }
}

// Proxies and gateways can fail before the API writes a catalog body.
const statusCodes = new Map<number, ErrorCode>([
  [404, "not_found"],
  [413, "request_too_large"],
  [429, "rate_limited"],
  [502, "service_unavailable"],
  [503, "service_unavailable"],
  [504, "request_timeout"],
]);

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(errors, value);
}

function fieldLabel(field: string): string {
  const words = field.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function fieldMessage(
  code: FieldCode,
  field: string,
  limits: Limits = {},
): string {
  let message: string = fieldMessages[code].replace(
    "{field}",
    fieldLabel(field),
  );
  if (limits.min !== undefined)
    message = message.replace("{min}", String(limits.min));
  if (limits.max !== undefined)
    message = message.replace("{max}", String(limits.max));
  // The server sends no limits, so a template with open limits falls back to a generic catalog message.
  if (message.includes("{"))
    return fieldMessages.unknown.replace("{field}", fieldLabel(field));
  return message;
}

function fieldCode(value: string): FieldCode {
  return Object.hasOwn(fieldMessages, value) ? (value as FieldCode) : "unknown";
}

function serverFieldErrors(details: FieldError[] | undefined): FieldErrors {
  const result: FieldErrors = {};
  for (const detail of details ?? []) {
    result[detail.field] ??= fieldMessage(fieldCode(detail.code), detail.field);
  }
  return result;
}

export function issueFieldErrors(issues: z.core.$ZodIssue[]): FieldErrors {
  const result: FieldErrors = {};
  for (const issue of issues) {
    const field = issue.path.map(String).join(".");
    if (!field || result[field]) continue;
    result[field] = issueMessage(issue, field);
  }
  return result;
}

function issueMessage(issue: z.core.$ZodIssue, field: string): string {
  switch (issue.code) {
    case "too_small":
      return issue.minimum === 1
        ? fieldMessage("required", field)
        : fieldMessage("too_short", field, { min: issue.minimum });
    case "too_big":
      return fieldMessage("too_long", field, { max: issue.maximum });
    case "invalid_format":
      return fieldMessage("invalid_format", field);
    case "invalid_value":
      return fieldMessage("invalid_enum", field);
    case "invalid_type":
      return fieldMessage("required", field);
    default:
      return fieldMessage("unknown", field);
  }
}

function isZodError(error: unknown): error is z.core.$ZodError {
  return error instanceof z.core.$ZodError;
}

/** The messages that Chromium, Firefox, and Safari give a fetch that never reached the server. */
const FETCH_FAILURE =
  /^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/;

/** Normalizes every failure the generated client can raise into one catalog-backed error. */
export function toApiError(error: unknown, response?: Response): ApiError {
  if (error instanceof ApiError) return error;
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error: Record<string, unknown> }).error;
    const code = isErrorCode(body.code) ? body.code : "internal_error";
    const requestId =
      typeof body.request_id === "string" ? body.request_id : null;
    return new ApiError(
      code,
      serverFieldErrors(body.details as FieldError[] | undefined),
      requestId,
    );
  }
  if (isZodError(error)) {
    // A request validator failure means the form sent bad input. A response mismatch means the server drifted.
    return response?.ok
      ? new ApiError("invalid_response")
      : new ApiError("validation_error", issueFieldErrors(error.issues));
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return new ApiError("request_timeout");
  }
  // fetch rejects with a TypeError when the network fails. Other TypeErrors are bugs, not outages.
  if (error instanceof TypeError && FETCH_FAILURE.test(error.message))
    return new ApiError("network_error");
  return new ApiError(
    statusCodes.get(response?.status ?? 0) ?? "internal_error",
  );
}

export function toUserMessage(error: unknown): string {
  return toApiError(error).message;
}
