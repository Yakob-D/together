import { AppError } from "./errors";
import { assertSameOrigin } from "./csrf";

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler: CSRF check on writes, and errors mapped to friendly JSON. */
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof AppError) {
        return Response.json({ error: err.code, message: err.message }, { status: err.status });
      }
      console.error(err);
      return Response.json(
        { error: "server_error", message: "Something went wrong on our side. Please try again." },
        { status: 500 },
      );
    }
  };
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
