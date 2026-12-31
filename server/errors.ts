/** An error that is safe to show to the browser: it never contains the API key. */
export class ApiError extends Error {
  status: number
  code: string
  retryable: boolean
  requestId: string | null

  constructor(
    status: number,
    code: string,
    message: string,
    options: { retryable?: boolean; requestId?: string | null } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryable = options.retryable ?? false
    this.requestId = options.requestId ?? null
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
        requestId: this.requestId,
      },
    }
  }
}
