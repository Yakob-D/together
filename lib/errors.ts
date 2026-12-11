export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** One answer for "doesn't exist" and "not yours", so IDs can't be probed. */
export const notFound = () => new AppError(404, "not_found", "We couldn't find that.");
