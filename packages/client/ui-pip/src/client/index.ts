/**
 * Picture-in-picture browser surface plugin, browser half. One `shell.overlay`
 * list entry renders the PipPanel; the live pip projection is bridged into the
 * root-scoped panel via an inject `hooks` compartment (a switching observable
 * that tracks the current session's pip face — root scope has no
 * session-bound `useProjection`). Mutation verbs call the generated pip Remote
 * API (`ctx.remote.pip.*`) and the `/pip` command channel.
 * @module @deepseek-ai/dsh-client-ui-pip/client
 */

import type { ClientContext, ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the generated Remote API and ctx.remote merge through the Client assembly boundary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ui-layout SlotMap merge (shell.overlay declaration).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { AddAnnotationRequest, BrowserVerifyRequest } from '@deepseek-ai/dsh-pip-browser/client'
import type { PipPanelActions } from './slots.ts'
import { PipPanel } from './PipPanel.tsx'
import { createCurrentPipProjectionSource } from './projection-source.ts'
import { en, zh, type PipKey } from './locales.ts'

export type { PipPanelActions, PipActionResult } from './slots.ts'
export type { PipKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The pip panel's copy. */
    pip: PipKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'pip'

/** Required services: slots, sessions (list/binding), locale, and the generated remote namespaces. */
export const inject = ['slots', 'sessions', 'locale', 'remote', 'remote.commands', 'remote.pip']

/**
 * Client plugin body: locale dictionaries, then the shell.overlay entry with
 * its switching projection source and mutation verbs.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-pip: dictionaries')

  // Mutation verbs: /pip commands for open/close/annotate/refresh; pip Remote
  // for structured annotation/verify data. The current session id is threaded
  // from the component (useSessions) since root scope has no session binding.
  const actions: PipPanelActions = {
    onOpen: async (sessionId: SessionId, url: string) =>
      await ctx.remote.commands.execute(sessionId, `/pip open ${url}`),
    onClose: async (sessionId: SessionId) =>
      await ctx.remote.commands.execute(sessionId, '/pip close'),
    onAnnotate: async (sessionId: SessionId, on: boolean) =>
      await ctx.remote.commands.execute(sessionId, `/pip annotate ${on ? 'on' : 'off'}`),
    onRefresh: async (sessionId: SessionId) =>
      await ctx.remote.commands.execute(sessionId, '/pip open'),
    onAddAnnotation: async (sessionId: SessionId, snapshot: AddAnnotationRequest) =>
      await ctx.remote.pip['annotations.add'](sessionId, snapshot),
    onRemoveAnnotation: async (sessionId: SessionId, annotationId: string) =>
      await ctx.remote.pip['annotations.remove'](sessionId, { annotationId }),
    onSendAnnotations: async (sessionId: SessionId, ids, additionalContext) =>
      await ctx.remote.pip['annotations.send'](sessionId, {
        ids,
        ...additionalContext === undefined || additionalContext.trim() === '' ? {} : { additionalContext: additionalContext.trim() },
      }),
    onVerify: async (sessionId: SessionId, request: BrowserVerifyRequest) =>
      await ctx.remote.pip.verify(sessionId, request),
  }

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'pip',
    order: 50,
    locale: NS,
    inject: () => ({
      ...actions,
      // The switching observable bridging the current session's pip face into
      // root scope; the renderer binds it to `usePipProjection`.
      // The switching observable bridging the current session's pip face into
      // root scope; the renderer binds it to `usePipProjection`. ctx.sessions is
      // the client SessionRuntime (list + binding); the cast crosses the
      // host/client sessions-type split (clean-build artifact, not a runtime gap).
      hooks: { pipProjection: createCurrentPipProjectionSource(ctx.sessions as unknown as Pick<ISessions, 'list' | 'binding'>) },
    }),
  }, PipPanel))
}
