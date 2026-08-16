// @vitest-environment jsdom
// ProgressCard: the docked execution-checklist strip — compact summary,
// expandable checklist, and the loading/absent/empty render-nothing rule —
// driven purely through props, no wire.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { PlanProgressSnapshot } from '@deepseek-ai/dsh-tool-update-plan/client'
import { ProgressCard } from '../src/client/ProgressCard.tsx'
import { zh } from '../src/client/locales.ts'

// The framework-injected t seat, stubbed over the zh dictionaries (the default locale).
const t: Parameters<typeof ProgressCard>[0]['t'] = makeTranslate(zh, commonZh)

afterEach(cleanup)

function makeProgress(over: Partial<PlanProgressSnapshot> = {}): PlanProgressSnapshot {
  return {
    plan: [
      { step: 'Set up the skeleton', status: 'completed' },
      { step: 'Implement the middleware', status: 'in_progress' },
      { step: 'Write tests', status: 'pending' },
    ],
    updatedAt: 1,
    ...over,
  }
}

describe('ProgressCard', () => {
  it('renders nothing while loading, absent, or when the checklist is empty', () => {
    const loading = render(<ProgressCard progress={undefined} t={t} />)
    expect(loading.container.firstChild).toBeNull()
    cleanup()

    const absent = render(<ProgressCard progress={null} t={t} />)
    expect(absent.container.firstChild).toBeNull()
    cleanup()

    const empty = render(<ProgressCard progress={makeProgress({ plan: [] })} t={t} />)
    expect(empty.container.firstChild).toBeNull()
  })

  it('shows the compact summary with status counts', () => {
    render(<ProgressCard progress={makeProgress()} t={t} />)
    expect(screen.getByText('执行进度')).toBeTruthy()
    expect(screen.getByText('已完成 1，进行中 1，待开始 1')).toBeTruthy()
  })

  it('expands to the full checklist and collapses again', () => {
    render(<ProgressCard progress={makeProgress()} t={t} />)
    expect(screen.queryByText('Implement the middleware')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '展开进度' }))
    expect(screen.getByText('Set up the skeleton')).toBeTruthy()
    expect(screen.getByText('Implement the middleware')).toBeTruthy()
    expect(screen.getByText('Write tests')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起进度' }))
    expect(screen.queryByText('Write tests')).toBeNull()
  })

  it('marks completed and active steps distinctly', () => {
    const { container } = render(<ProgressCard progress={makeProgress()} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: '展开进度' }))
    const completed = container.querySelector('[class*="itemCompleted"]')
    expect(completed?.textContent).toContain('Set up the skeleton')
    const active = container.querySelector('[class*="itemActive"]')
    expect(active?.textContent).toContain('Implement the middleware')
  })
})
