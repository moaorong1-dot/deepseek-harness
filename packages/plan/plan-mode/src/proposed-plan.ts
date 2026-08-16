/**
 * Machine-readable `<proposed_plan>` block protocol for plan-mode output.
 * The block is a markdown plan wrapped in `<proposed_plan>` tags, one tag per
 * line. Extraction is deliberately lenient: a missing or malformed block
 * returns `undefined` so callers fall back to the raw plan text.
 * @module @deepseek-ai/dsh-plan-mode/proposed-plan
 */

const OPEN_TAG = /^\s*<proposed_plan>\s*$/m
const CLOSE_TAG = /^\s*<\/proposed_plan>\s*$/m

/**
 * Extract the `<proposed_plan>` block from a model plan string.
 * @param text - the full plan text, possibly containing a proposed-plan block.
 * @returns the block's inner markdown (trimmed), or `undefined` when the text
 * has no well-formed block.
 */
export function extractProposedPlan(text: string): string | undefined {
  const open = OPEN_TAG.exec(text)
  if (open === null) return undefined
  const afterOpen = text.slice(open.index + open[0].length)
  const close = CLOSE_TAG.exec(afterOpen)
  if (close === null) return undefined
  return afterOpen.slice(0, close.index).trim()
}

/**
 * Whether a plan string carries a well-formed `<proposed_plan>` block.
 * @param text - the full plan text.
 * @returns whether the block is present.
 */
export function hasProposedPlan(text: string): boolean {
  return extractProposedPlan(text) !== undefined
}
