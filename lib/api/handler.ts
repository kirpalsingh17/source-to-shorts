/**
 * Route-handler helpers (server-only): consistent JSON errors, never leaking
 * stack traces, file paths or secrets to the browser.
 */

import "server-only";

import { NextResponse } from "next/server";

import { AppError, errorPayload, toAppError } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";

export type Params<T extends Record<string, string>> = { params: Promise<T> };

export function handle<T extends Record<string, string> = Record<string, string>>(
  fn: (request: Request, params: T) => Promise<Response>,
) {
  return async (request: Request, context: Params<T>): Promise<Response> => {
    try {
      const params = context?.params ? await context.params : ({} as T);
      return await fn(request, params);
    } catch (error) {
      const app = error instanceof AppError ? error : toAppError(error);
      if (app.httpStatus >= 500) {
        logger.error("api.error", {
          path: new URL(request.url).pathname,
          category: app.category,
          message: app.userMessage,
          detail: app.technicalDetail,
        });
      }
      return NextResponse.json(errorPayload(app), { status: app.httpStatus });
    }
  };
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new AppError("The request body must be JSON.", { category: "VALIDATION" });
  }
}

export function ok<T>(data: T, status = 200): Response {
  return NextResponse.json(data, { status });
}
