class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: string,
    readonly field?: string
  ) {
    super(message);
  }
}

class DraftError extends RequestError {}

export { RequestError, DraftError };
