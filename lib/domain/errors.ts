/**
 * Application error with a human-readable message and an optional technical
 * detail the UI can show in an expandable section. Client-safe.
 *
 * `userMessage` must never contain secrets, file paths or raw payloads.
 */

export type ErrorCategory =
  | "CONFIGURATION"
  | "VALIDATION"
  | "NOT_FOUND"
  | "EXTRACTION"
  | "TRANSCRIPTION"
  | "AI_OUTPUT"
  | "PROVIDER"
  | "RATE_LIMIT"
  | "TIMEOUT"
  | "ASSEMBLY"
  | "STATE"
  | "UNKNOWN";

export class AppError extends Error {
  readonly userMessage: string;
  readonly category: ErrorCategory;
  readonly technicalDetail?: string;
  readonly httpStatus: number;
  readonly retryable: boolean;

  constructor(
    userMessage: string,
    options: {
      category?: ErrorCategory;
      technicalDetail?: string;
      httpStatus?: number;
      retryable?: boolean;
      cause?: unknown;
    } = {},
  ) {
    super(userMessage);
    this.name = "AppError";
    this.userMessage = userMessage;
    this.category = options.category ?? "UNKNOWN";
    this.technicalDetail = options.technicalDetail;
    this.httpStatus = options.httpStatus ?? defaultStatus(this.category);
    this.retryable = options.retryable ?? (this.category !== "VALIDATION" && this.category !== "NOT_FOUND");
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

function defaultStatus(category: ErrorCategory): number {
  switch (category) {
    case "VALIDATION":
      return 400;
    case "NOT_FOUND":
      return 404;
    case "STATE":
      return 409;
    case "RATE_LIMIT":
      return 429;
    case "CONFIGURATION":
      return 503;
    default:
      return 500;
  }
}

/** Strips anything key-shaped or payload-shaped before a detail is stored/shown. */
export function sanitizeDetail(raw: unknown, max = 600): string {
  const text = raw instanceof Error ? `${raw.name}: ${raw.message}` : String(raw ?? "");
  const cleaned = text
    .replace(/[A-Za-z0-9+/]{60,}={0,2}/g, "<data>")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "<redacted>")
    .replace(/sk-[0-9A-Za-z_-]{10,}/g, "<redacted>")
    .replace(/Bearer\s+[0-9A-Za-z._-]{10,}/gi, "Bearer <redacted>")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
}

/** Converts any thrown value into an AppError without leaking internals. */
export function toAppError(error: unknown, fallbackMessage = "Something went wrong. Please try again."): AppError {
  if (error instanceof AppError) return error;
  return new AppError(fallbackMessage, {
    category: "UNKNOWN",
    technicalDetail: sanitizeDetail(error),
    cause: error,
  });
}

export interface ErrorPayload {
  error: string;
  category: ErrorCategory;
  detail?: string;
  retryable: boolean;
}

export function errorPayload(error: AppError): ErrorPayload {
  return {
    error: error.userMessage,
    category: error.category,
    detail: error.technicalDetail,
    retryable: error.retryable,
  };
}
