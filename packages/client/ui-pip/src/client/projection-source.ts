/**
 * Switching observable tracking the **current** session's `pip` projection.
 *
 * `shell.overlay` is root-scoped, so its kit carries no session-bound
 * `useProjection`; the registrant bridges the two via an inject `hooks`
 * compartment (a bare observable the renderer binds to `usePipProjection`).
 * The source subscribes to `sessions.list` (current-session moves) and, for
 * whichever session is current, to that session's `pip` projection face — so a
 * session switch OR a pip event republishes through the one source.
 *
 * Apply-world subscription composition is permitted (the rule bars subscription
 * machinery only inside business components). Both identities stay stable: the
 * source object is one per inject closure, and `getSnapshot` returns the same
 * reference until the underlying face actually moves.
 * @module @deepseek-ai/dsh-client-ui-pip/projection-source
 */

import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PipProjection } from '@deepseek-ai/dsh-pip-browser/client'

/** A face snapshot or undefined when no session is current or pip is absent. */
type PipSnapshot = PipProjection | undefined

/** The sessions surface the switching source reads (list + binding). */
type SessionsRead = Pick<ISessions, 'list' | 'binding'>

/**
 * Build a stable observable that tracks the current session's pip projection.
 * @param sessions - the client sessions service (list + binding).
 * @returns a HostObservable whose snapshot follows the current session's pip projection.
 */
export function createCurrentPipProjectionSource(sessions: SessionsRead): HostObservable<PipSnapshot> {
  // Per-emit subscriber set; notification fans out to all listeners on any move.
  const listeners = new Set<() => void>()

  let currentSessionId: SessionId | undefined
  let unsubscribeFace: (() => void) | undefined
  let cached: PipSnapshot

  /** Read the pip face snapshot for one session id (undefined when absent). */
  function readFace(sessionId: SessionId | undefined): PipSnapshot {
    if (sessionId === undefined) return undefined
    const face = sessions.binding(sessionId)?.session.projections.faceOf('pip')
    return face === undefined ? undefined : (face.getSnapshot() as PipSnapshot)
  }

  /** (Re)subscribe to the current session's pip face; republish on change. */
  function attachFace(sessionId: SessionId | undefined): void {
    if (sessionId === currentSessionId) return
    unsubscribeFace?.()
    unsubscribeFace = undefined
    currentSessionId = sessionId
    if (sessionId === undefined) {
      cached = undefined
      notify()
      return
    }
    const face = sessions.binding(sessionId)?.session.projections.faceOf('pip')
    if (face === undefined) {
      cached = undefined
      notify()
      return
    }
    cached = face.getSnapshot() as PipSnapshot
    unsubscribeFace = face.subscribe(() => {
      cached = face.getSnapshot() as PipSnapshot
      notify()
    })
    notify()
  }

  /** Fan out to every subscriber. */
  function notify(): void {
    for (const listener of listeners) listener()
  }

  // Seed from the current list state, then follow current-session moves.
  cached = readFace(sessions.list.getSnapshot().current)
  currentSessionId = sessions.list.getSnapshot().current
  if (currentSessionId !== undefined) {
    const face = sessions.binding(currentSessionId)?.session.projections.faceOf('pip')
    if (face !== undefined) {
      cached = face.getSnapshot() as PipSnapshot
      unsubscribeFace = face.subscribe(() => {
        cached = face.getSnapshot() as PipSnapshot
        notify()
      })
    }
  }

  return {
    getSnapshot(): PipSnapshot {
      // Sync with any current move that listeners have not yet observed — a
      // read between a list change and the list subscriber firing still sees the
      // newest face snapshot.
      const latest = sessions.list.getSnapshot().current
      if (latest !== currentSessionId) attachFace(latest)
      return cached
    },
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      // Follow current-session moves for the lifetime of at least one listener.
      // (The list subscription is idempotent: re-subscribing is a no-op when one
      // already exists; cordis SnapshotStore.subscribe returns a disposer.)
      const unsubscribeList = sessions.list.subscribe(() => {
        attachFace(sessions.list.getSnapshot().current)
      })
      return () => {
        listeners.delete(fn)
        if (listeners.size === 0) {
          unsubscribeList()
          unsubscribeFace?.()
          unsubscribeFace = undefined
        }
      }
    },
  }
}
