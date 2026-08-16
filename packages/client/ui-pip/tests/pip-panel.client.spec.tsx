// @vitest-environment jsdom
/**
 * PipPanel component behavior: renders null when closed, shows the iframe and
 * address bar when open, and toggles into annotation mode.
 */

import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import type { PipProjection } from '@deepseek-ai/dsh-pip-browser/client'
import type { PipPanelProps } from '../src/client/PipPanel.tsx'
import { PipPanel } from '../src/client/PipPanel.tsx'

function makeProjection(over: Partial<PipProjection> = {}): PipProjection {
  return { active: true, annotate: false, annotations: {}, ...over }
}

/** Build props with stubbed hooks and recorded actions. */
function makeProps(projection: PipProjection | undefined, current = 's1' as const) {
  const calls: { verb: string; args: unknown[] }[] = []
  const props = {
    usePipProjection: (sel: (p: PipProjection | undefined) => unknown) => sel(projection),
    useSessions: (sel: (s: { current?: string }) => unknown) => sel({ current }),
    onOpen: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'open', args }); return { ok: true } }),
    onClose: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'close', args }); return { ok: true } }),
    onAnnotate: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'annotate', args }); return { ok: true } }),
    onRefresh: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'refresh', args }); return { ok: true } }),
    onAddAnnotation: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'add', args }); return { ok: true } }),
    onRemoveAnnotation: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'remove', args }); return { ok: true } }),
    onSendAnnotations: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'send', args }); return { ok: true } }),
    onVerify: vi.fn(async (...args: unknown[]) => { calls.push({ verb: 'verify', args }); return { ok: true } }),
    t: (key: string) => key,
  } as unknown as PipPanelProps
  return { props, calls }
}

describe('PipPanel', () => {
  afterEach(cleanup)

  it('renders nothing when the projection is loading (undefined)', () => {
    const { props } = makeProps(undefined)
    const { container } = render(<PipPanel {...props} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing when the panel is closed', () => {
    const { props } = makeProps(makeProjection({ active: false }))
    const { container } = render(<PipPanel {...props} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders the iframe and address bar when open', () => {
    const { props } = makeProps(makeProjection({ url: 'http://localhost:5173' }))
    render(<PipPanel {...props} />)
    expect(screen.getByTitle('frame.title')).toBeDefined()
    expect(screen.getByLabelText('address.aria')).toBeDefined()
  })

  it('calls onAnnotate when the annotation toggle is clicked', () => {
    const { props, calls } = makeProps(makeProjection({ url: 'http://localhost:5173' }))
    render(<PipPanel {...props} />)
    fireEvent.click(screen.getAllByLabelText('frame.annotate.title')[0]!)
    expect(calls[0]).toMatchObject({ verb: 'annotate', args: ['s1', true] })
  })

  it('collapses to the compact rail and expands back', () => {
    const { props } = makeProps(makeProjection({ url: 'http://localhost:5173' }))
    render(<PipPanel {...props} />)
    fireEvent.click(screen.getAllByLabelText('collapse')[0]!)
    expect(screen.queryByTitle('frame.title')).toBeNull()
    fireEvent.click(screen.getByLabelText('expand'))
    expect(screen.getByTitle('frame.title')).toBeDefined()
  })
})
