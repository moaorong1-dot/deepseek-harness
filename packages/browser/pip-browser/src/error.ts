/**
 * 画中画域错误词汇表。
 * @module @deepseek-ai/dsh-pip-browser/error
 */

/**
 * Stable error codes the pip domain surfaces.
 *
 * - `PIP_NO_SESSION` — the calling agent is not live in the registry.
 * - `PIP_INVALID_REQUEST` — a wire request failed validation.
 * - `PIP_ANNOTATION_NOT_FOUND` — the addressed annotation does not exist (or was removed).
 * - `PIP_ALREADY_SENT` — an already-sent annotation cannot be removed.
 * - `PIP_NO_SENDABLE_ANNOTATIONS` — a send addressed no non-sent annotations.
 * - `PIP_TOO_MANY_ANNOTATIONS` — a send batch exceeds the configured cap.
 */
export type PipErrorCode =
  | 'PIP_NO_SESSION'
  | 'PIP_INVALID_REQUEST'
  | 'PIP_ANNOTATION_NOT_FOUND'
  | 'PIP_ALREADY_SENT'
  | 'PIP_NO_SENDABLE_ANNOTATIONS'
  | 'PIP_TOO_MANY_ANNOTATIONS'

/** Structured error thrown by the pip domain. */
export class PipError extends Error {
  readonly code: PipErrorCode

  constructor(message: string, code: PipErrorCode) {
    super(message)
    this.name = 'PipError'
    this.code = code
  }
}
