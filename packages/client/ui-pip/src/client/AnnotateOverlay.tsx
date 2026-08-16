/**
 * AnnotateOverlay: the annotation-mode UI inside the PipPanel — a hint line, a
 * read-only list of the session's annotations (with per-item delete for
 * unsent ones), a batch send box (textarea + send), and the last verify
 * summary. All data is the pip projection (read-only) passed from the panel;
 * mutation verbs are the injected actions.
 */

import { useState } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PipProjection } from '@deepseek-ai/dsh-pip-browser/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { IconTrashOutline16, IconSendOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PipPanelActions } from './slots.ts'
import css from './AnnotateOverlay.module.css'

/** Props for the annotation-mode sub-panel. */
export interface AnnotateOverlayProps {
  /** The full pip projection (annotations + lastVerify). */
  readonly projection: PipProjection
  /** Current session id for mutation verbs. */
  readonly sessionId: SessionId
  /** Mutation verbs shared with the panel. */
  readonly actions: PipPanelActions
  /** Locale translate bound to the pip namespace. */
  readonly t: PropsLocale<'pip'>['t']
}

/**
 * Render the annotation list, send box, and last-verify summary.
 */
export function AnnotateOverlay({ projection, sessionId, actions, t }: AnnotateOverlayProps) {
  const [context, setContext] = useState('')
  const [sending, setSending] = useState(false)
  const annotations = Object.values(projection.annotations)
  const sendableIds = annotations.filter(a => a.state !== 'sent').map(a => a.id)

  const handleSend = () => {
    if (sendableIds.length === 0 || sending) return
    setSending(true)
    void actions.onSendAnnotations(sessionId, sendableIds, context.trim() === '' ? undefined : context.trim())
      .finally(() => { setSending(false); setContext('') })
  }

  return (
    <div className={css.overlay} data-pip-annotate>
      <p className={css.hint}>{t('annotate.hint')}</p>
      {annotations.length > 0 && (
        <ul className={css.list}>
          {annotations.map(annotation => (
            <li key={annotation.id} className={css.item} data-state={annotation.state}>
              <span className={css.itemText}>
                {annotation.feedback ?? annotation.element?.selector ?? `(${annotation.coordinates?.x}, ${annotation.coordinates?.y})`}
              </span>
              <span className={css.itemState}>{annotation.state}</span>
              {annotation.state !== 'sent' && (
                <button
                  type="button"
                  className={css.iconBtn}
                  onClick={() => { void actions.onRemoveAnnotation(sessionId, annotation.id) }}
                  aria-label={t('annotate.off')}
                >
                  <IconTrashOutline16 size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={css.count}>{t('annotations.count').replace('{n}', String(annotations.length))}</p>
      {projection.lastVerify !== undefined && (
        <p className={projection.lastVerify.ok ? css.verifyOk : css.verifyFail}>
          {projection.lastVerify.ok ? t('lastVerify.ok') : t('lastVerify.fail')}
        </p>
      )}
      <div className={css.send}>
        <textarea
          className={css.context}
          placeholder={t('send.context')}
          value={context}
          onChange={(e) => { setContext(e.target.value) }}
          rows={2}
        />
        <button
          type="button"
          className={css.sendBtn}
          onClick={handleSend}
          disabled={sendableIds.length === 0 || sending}
        >
          <IconSendOutline16 size={14} />
          <span>{t('send')}</span>
        </button>
      </div>
    </div>
  )
}
