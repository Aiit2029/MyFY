export class StudioError extends Error {
  constructor(readonly status: 400 | 404 | 409 | 422 | 503, message: string) {
    super(message)
  }
}
