/**
 * Token-usage folding for admitted goal rounds: sum the provider-reported
 * token usage recorded on `assistant/chunk` (usage chunks) and
 * `assistant/message` events inside one round's event window. Mirrors the
 * token-meter's usage buckets without depending on its service, keeping this
 * driver on the public agent/session/goal seam.
 * @module @deepseek-ai/dsh-goal-round-driver/tokens
 */

import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** Sum disjoint provider usage buckets without double-counting reasoning output. */
function usageTokens(usage: TokenUsage): number {
  return usage.inputTokens
    + (usage.cacheReadTokens ?? 0)
    + (usage.cacheWriteTokens ?? 0)
    + usage.outputTokens
}

/** The usage a chunk or finalized message reports, if any. */
function usageOf(event: SessionEvent): TokenUsage | undefined {
  return event.type === 'assistant/chunk' && event.data.chunk.type === 'usage'
    ? event.data.chunk.usage
    : event.type === 'assistant/message'
      ? event.data.usage
      : undefined
}

/**
 * Sum provider-reported tokens across `events[fromSeq, toSeq)`. A usage chunk
 * and the finalized assistant message of the same turn/step report the same
 * request; the later sample (the assistant message) replaces the earlier one,
 * matching the token-meter's last-wins buckets.
 * @param events - the session log.
 * @param fromSeq - inclusive lower event sequence (start of the round window).
 * @param toSeq - exclusive upper event sequence (end of the round window).
 * @returns the accumulated token count.
 */
export function foldRoundTokens(events: readonly SessionEvent[], fromSeq: number, toSeq: number): number {
  const samples = new Map<string, number>()
  for (const event of events) {
    if (event.seq < fromSeq || event.seq >= toSeq) continue
    const usage = usageOf(event)
    if (usage === undefined) continue
    if (event.type === 'assistant/chunk' || event.type === 'assistant/message') {
      samples.set(`${event.data.turn}:${event.data.step}`, usageTokens(usage))
    }
  }
  let total = 0
  for (const value of samples.values()) total += value
  return total
}
