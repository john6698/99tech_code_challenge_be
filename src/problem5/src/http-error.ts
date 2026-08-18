export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }

  static notFound(what: string) {
    return new HttpError(404, `${what} not found`);
  }

  static conflict(message: string) {
    return new HttpError(409, message);
  }
}
