/** Error with an HTTP status: thrown by services, turned into JSON by `route()` */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Extra response headers (Retry-After on 429) */
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}
