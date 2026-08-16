/**
 * PipPanel's injected business face: mutation verbs over the generated pip
 * Remote API plus the current-session command channel. The live pip projection
 * is NOT part of this face — it arrives through `usePipProjection` (bound from
 * the `hooks` compartment); inject carries only callbacks.
 * @module @deepseek-ai/dsh-client-ui-pip/slots
 */

import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { AddAnnotationRequest, BrowserVerifyRequest } from '@deepseek-ai/dsh-pip-browser/client'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PipProjection } from '@deepseek-ai/dsh-pip-browser/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'

/** One mutation outcome (success value unread — the projection carries state). */
export type PipActionResult = RemoteResult<unknown>

/** The mutation verbs the panel calls (session id threaded from useSessions). */
export interface PipPanelActions {
  /** Open the picture-in-picture at a loopback url (writes pip/panel via /pip open). */
  onOpen: (sessionId: SessionId, url: string) => Promise<PipActionResult>
  /** Close the panel (preserves url for reopen). */
  onClose: (sessionId: SessionId) => Promise<PipActionResult>
  /** Toggle annotation mode on/off. */
  onAnnotate: (sessionId: SessionId, on: boolean) => Promise<PipActionResult>
  /** Reload the iframe target (re-navigate). */
  onRefresh: (sessionId: SessionId) => Promise<PipActionResult>
  /** Report one collected annotation (pending-enrich). */
  onAddAnnotation: (sessionId: SessionId, snapshot: AddAnnotationRequest) => Promise<PipActionResult>
  /** Delete one non-sent annotation. */
  onRemoveAnnotation: (sessionId: SessionId, annotationId: string) => Promise<PipActionResult>
  /** Send a batch of ready annotations with optional additional context. */
  onSendAnnotations: (sessionId: SessionId, ids: readonly string[], additionalContext?: string) => Promise<PipActionResult>
  /** Trigger a browser verify orchestration. */
  onVerify: (sessionId: SessionId, request: BrowserVerifyRequest) => Promise<PipActionResult>
}

/** The full inject face: mutation verbs plus the switching pip projection source. */
export interface PipPanelInjectFace extends PipPanelActions {
  /** Bare observable tracking the current session's pip projection (bound to usePipProjection). */
  readonly hooks: { pipProjection: HostObservable<PipProjection | undefined> }
}
