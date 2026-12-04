export class AppError extends Error {
  constructor(public statusCode: number, message: string, public data?: unknown) { super(message) }
}
export function fail(code: number, message: string, data?: unknown): never {
  throw new AppError(code, message, data)
}
