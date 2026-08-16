/**
 * PipPanel: the floating picture-in-picture card over the whole frame. One
 * `shell.overlay` list entry renders this; the live pip projection arrives
 * through `usePipProjection` (bound from the inject `hooks` compartment, which
 * tracks the current session's pip face). Mutation verbs are the injected face;
 * the current session id comes from the root-scope `useSessions` standard kit.
 *
 * When the panel is closed (active=false) it renders nothing. When open it
 * shows an address bar, a refresh button, an annotation-mode toggle, and the
 * iframe target; annotation mode swaps the iframe for the srcdoc wrapper that
 * carries the collector overlay.
 */

import { useCallback, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconRefreshOutline16, IconCloseOutline16, IconChecklistOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PipPanelInjectFace } from './slots.ts'
import { AnnotateOverlay } from './AnnotateOverlay.tsx'
import { buildAnnotationWrapper, PIP_MESSAGE_SOURCE } from './overlay/inject.ts'
import css from './PipPanel.module.css'

/** Full props of the shell.overlay entry: owner share + injected face (hooks bound) + locale. */
export type PipPanelProps =
  & PropsRuntime<'shell.overlay'>
  & InjectFace<PipPanelInjectFace>
  & PropsLocale<'pip'>

/**
 * Render the picture-in-picture panel; null when closed or still loading.
 */
export function PipPanel(props: PipPanelProps) {
  const projection = props.usePipProjection(p => p)
  const sessionId = props.useSessions(s => s.current)
  const [address, setAddress] = useState('')
  const [collapsed, setCollapsed] = useState(false)

  const open = useCallback((url: string) => {
    if (sessionId === undefined || url.trim() === '') return
    void props.onOpen(sessionId, url.trim())
  }, [sessionId, props])

  if (projection === undefined || !projection.active) return null

  const targetUrl = projection.url ?? ''
  const annotate = projection.annotate

  if (collapsed) {
    return (
      <div className={css.panel} data-pip-panel data-collapsed>
        <button
          type="button"
          className={css.expandBtn}
          onClick={() => { setCollapsed(false) }}
          aria-label={props.t('expand')}
        >
          <IconChecklistOutline14 size={16} />
        </button>
      </div>
    )
  }

  // The srcdoc wrapper carries the collector overlay in annotation mode; a
  // plain iframe shows the target directly otherwise. buildAnnotationWrapper
  // embeds the collector script and a same-origin child iframe of the target.
  const srcDoc = annotate && targetUrl !== ''
    ? buildAnnotationWrapper({ source: PIP_MESSAGE_SOURCE, dshOrigin: window.location.origin, targetUrl })
    : undefined

  return (
    <div className={css.panel} data-pip-panel>
      <div className={css.header}>
        <span className={css.title}>{props.t('frame.title')}</span>
        <input
          className={css.address}
          type="text"
          aria-label={props.t('address.aria')}
          placeholder={props.t('address.placeholder')}
          value={address === '' ? targetUrl : address}
          onChange={(e) => { setAddress(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { open(address); setAddress('') } }}
        />
        <button
          type="button"
          className={css.iconBtn}
          onClick={() => { if (sessionId !== undefined) void props.onRefresh(sessionId) }}
          disabled={targetUrl === ''}
          aria-label={props.t('refresh')}
        >
          <IconRefreshOutline16 size={14} />
        </button>
        <button
          type="button"
          className={annotate ? css.iconBtnActive : css.iconBtn}
          onClick={() => { if (sessionId !== undefined) void props.onAnnotate(sessionId, !annotate) }}
          aria-label={props.t('frame.annotate.title')}
        >
          <IconChecklistOutline14 size={14} />
        </button>
        <button
          type="button"
          className={css.iconBtn}
          onClick={() => { setCollapsed(true) }}
          aria-label={props.t('collapse')}
        >
          <IconCloseOutline16 size={14} />
        </button>
      </div>
      <iframe
        className={css.iframe}
        src={srcDoc === undefined ? targetUrl : undefined}
        srcDoc={srcDoc}
        title={props.t('frame.title')}
      />
      {annotate && sessionId !== undefined && (
        <AnnotateOverlay
          projection={projection}
          sessionId={sessionId}
          actions={props}
          t={props.t}
        />
      )}
    </div>
  )
}
