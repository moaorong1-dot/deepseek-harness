import { describe, expect, it } from 'vitest'
import { createAssistantMessage, MessageId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { foldRoundTokens } from '../src/tokens.ts'

describe('foldRoundTokens', () => {
  it('sums usage chunks and assistant message usage in a window', () => {
    const session = Session.create(SessionId('tokens'))
    session.append('turn/start', { turn: 1 })
    const admitted = session.append('user/message', {
      id: MessageId('m1'), role: 'user', source: { kind: 'goal', goalId: 'g1' as never, revision: 1, round: 1 },
      content: [{ type: 'text', text: 'go' }],
    }, { surfaceOp: 'append' })
    const start = admitted.seq + 1
    session.append('assistant/chunk', { turn: 1, step: 0, chunk: { type: 'block-start', index: 0, blockType: 'text' } })
    session.append('assistant/chunk', { turn: 1, step: 0, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: 'hi' } } })
    session.append('assistant/chunk', { turn: 1, step: 0, chunk: { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } } })
    const assistant = createAssistantMessage({
      content: [{ type: 'text', text: 'hi' }],
      source: { provider: 'mock', model: 'mock' },
    })
    session.append('assistant/message', { turn: 1, step: 0, message: assistant, usage: { inputTokens: 10, outputTokens: 5 } }, { surfaceOp: 'append', sourceEventSeqs: [] })
    const end = session.append('turn/end', { turn: 1, reason: { kind: 'completed' } }).seq
    const total = foldRoundTokens(session.events, start, end + 1)
    // The assistant message replaces the same turn/step's usage chunk (last-wins).
    expect(total).toBe(15)
  })
})
