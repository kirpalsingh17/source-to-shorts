/**
 * Browser-side fetch helper. Parses the API error payload into a typed
 * ApiError so components can show the message and the technical detail.
 */

import type { ErrorPayload } from "@/lib/domain/errors";

export class ApiError extends Error {
  readonly detail?: string;
  readonly category: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(payload: ErrorPayload, status: number) {
    super(payload.error);
    this.name = "ApiError";
    this.detail = payload.detail;
    this.category = payload.category;
    this.status = status;
    this.retryable = payload.retryable;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const response = await fetch(path, {
    ...init,
    headers: { ...(isForm ? {} : { "content-type": "application/json" }), ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    const payload = (json as ErrorPayload | null) ?? { error: `Request failed (${response.status})`, category: "UNKNOWN", retryable: true };
    throw new ApiError(payload, response.status);
  }
  return json as T;
}

export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const del = <T>(path: string) => api<T>(path, { method: "DELETE" });

export function describeError(error: unknown): { message: string; detail?: string } {
  if (error instanceof ApiError) return { message: error.message, detail: error.detail };
  if (error instanceof Error) return { message: error.message };
  return { message: "Something went wrong." };
}
