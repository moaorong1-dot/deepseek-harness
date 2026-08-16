/**
 * ProgressCard: the execution-checklist card docked above the composer (input
 * dock strip, order after GoalBar). A present plan-progress snapshot shows a
 * compact strip (title + status counts) that expands to the full checklist.
 * Absent (null) and loading (undefined) projections render nothing. Live state
 * arrives as the projected whole snapshot; the card is read-only — updates
 * come from the model's `update_plan` tool.
 */

import { useState } from 'react'
import {
  IconChecklistOutline14,
  IconChevronDownOutline14,
  IconChevronUpOutline14,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PlanProgressSnapshot, PlanStepStatus } from '@deepseek-ai/dsh-tool-update-plan/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './ProgressCard.module.css'

export interface ProgressCardProps {
  /** Whole plan-progress snapshot; undefined = capability absent or loading, null = no checklist. */
  progress: {
    plan: readonly { step: string; status: PlanStepStatus }[]
    explanation?: string
    updatedAt: number
  } | null | undefined
  /** Translate a dictionary key of the update-plan namespace. */
  t: PropsLocale<'update-plan'>['t']
}

const MARKERS: Record<PlanStepStatus, string> = {
  pending: '○',
  in_progress: '◐',
  completed: '●',
}

/** Count statuses of one checklist. */
function countsOf(plan: readonly { status: PlanStepStatus }[]): { pending: number; inProgress: number; completed: number } {
  let pending = 0
  let inProgress = 0
  let completed = 0
  for (const item of plan) {
    if (item.status === 'pending') pending++
    else if (item.status === 'in_progress') inProgress++
    else completed++
  }
  return { pending, inProgress, completed }
}

export function ProgressCard({ progress, t }: ProgressCardProps) {
  const [expanded, setExpanded] = useState(false)

  // Loading, absent, and empty checklists have no card.
  if (progress === undefined || progress === null || progress.plan.length === 0) return null

  const counts = countsOf(progress.plan)
  const summary = t('summary', {
    completed: String(counts.completed),
    inProgress: String(counts.inProgress),
    pending: String(counts.pending),
  })

  return (
    <div className={css.dock} data-progress-card>
      <div className={css.bar}>
        <span className={css.glyph}><IconChecklistOutline14 /></span>
        <span className={css.title}>{t('title')}</span>
        <span className={css.summary}>{summary}</span>
        <Tooltip label={expanded ? t('collapse') : t('expand')} side="bottom" delayMs={500}>
          <button
            type="button"
            className={css.toggle}
            aria-label={expanded ? t('collapse') : t('expand')}
            aria-expanded={expanded}
            onClick={() => { setExpanded(current => !current) }}
          >
            {expanded ? <IconChevronUpOutline14 /> : <IconChevronDownOutline14 />}
          </button>
        </Tooltip>
      </div>
      {expanded && (
        <div className={css.list}>
          {progress.plan.map(item => (
            <div
              key={item.step}
              className={item.status === 'completed'
                ? css.itemCompleted
                : item.status === 'in_progress' ? css.itemActive : css.item}
            >
              <span className={css.marker} aria-hidden>{MARKERS[item.status]}</span>
              <span>{item.step}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Full props of the dock entry: InputZone owner share + session standard kit + the locale seat. */
export type ProgressDockProps = import('@deepseek-ai/dsh-client-ui-slots').PropsRuntime<'conversation.input.dock'> & PropsLocale<'update-plan'>

/** Dock adapter: reads the host-computed `plan-progress` projection (whole value; absent or null renders nothing). */
export function ProgressDock({ useProjection, t }: ProgressDockProps) {
  const projection = useProjection('plan-progress') as PlanProgressSnapshot | null | undefined // eslint-disable-line -- the projection hook is untyped at the seat
  return <ProgressCard progress={projection} t={t} />
}
