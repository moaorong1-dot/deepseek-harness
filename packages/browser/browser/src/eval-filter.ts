/**
 * Lexical filter for the browser seam's `eval` capability: refuses scripts that
 * reach sensitive browser storage (cookies, localStorage, sessionStorage,
 * indexedDB). This is a heuristic guard at the model-tool boundary, never a
 * security sandbox — a determined caller with a real engine can always evade a
 * textual filter, so the value is stopping accidental or naive exfiltration
 * while keeping normal scripting (DOM reads, layout, scrolling) available.
 * @module @deepseek-ai/dsh-browser/eval-filter
 */

import { BrowserError } from './error.ts'

/** Identifier names whose mere appearance in a script is refused. */
const FORBIDDEN_IDENTIFIERS = ['localStorage', 'sessionStorage', 'indexedDB'] as const

/** Member names refused when accessed on `document`, however spelled. */
const FORBIDDEN_DOCUMENT_MEMBERS = ['cookie', 'localStorage', 'sessionStorage', 'indexedDB'] as const

/** Strip `//` and `/* *​/` comments, plus `'...'`/`"..."`/backtick string literals. */
function stripCommentsAndStrings(script: string): string {
  return script
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, ' ')
    .replace(/`(?:\\.|[^`\\])*`/g, ' ')
}

/** Detect a direct reference to a forbidden identifier or `document.cookie`. */
function detectDirectAccess(stripped: string): boolean {
  if (new RegExp(`\\b(?:${FORBIDDEN_IDENTIFIERS.join('|')})\\b`).test(stripped)) return true
  if (/\bdocument\s*\.\s*cookie\b/.test(stripped)) return true
  return false
}

/**
 * Detect `document['...'+'...']`-style bracket access whose concatenated member
 * name is forbidden. Runs on the RAW script (before string stripping) because
 * the bypass depends on string contents surviving to a value that equals a
 * forbidden member name.
 */
function detectBracketBypass(script: string): boolean {
  const memberPattern = /document\s*\[\s*([\s\S]*?)\s*\]/gi
  const stringLiteral = /['"`]((?:\\.|[^'"`\\])*)['"`]/g
  let access: RegExpExecArray | null
  while ((access = memberPattern.exec(script)) !== null) {
    const body = access[1]
    if (body === undefined) continue
    // A member name is only derivable from pure string concatenation; any
    // non-literal token (identifier, number, operator besides +) voids it.
    if (!/^(?:\s*['"`][\s\S]*?['"`]\s*)(?:\+\s*['"`][\s\S]*?['"`]\s*)*$/.test(body)) continue
    const parts: string[] = []
    stringLiteral.lastIndex = 0
    let literal: RegExpExecArray | null
    while ((literal = stringLiteral.exec(body)) !== null) {
      if (literal[1] !== undefined) parts.push(literal[1])
    }
    const name = parts.join('')
    if ((FORBIDDEN_DOCUMENT_MEMBERS as readonly string[]).includes(name)) return true
  }
  return false
}

/**
 * Assert that a script does not reach forbidden browser storage. Throws
 * {@link BrowserError} `BROWSER_EVAL_BLOCKED` on the first offending access.
 *
 * Detection is token-level:
 * - Direct identifiers `localStorage` / `sessionStorage` / `indexedDB`, and
 *   `document.cookie`, matched after comments and string literals are removed.
 * - `document[...]` bracket access whose member name equals a forbidden member
 *   after string-literal concatenation (`document['coo'+'kie']`).
 *
 * @param script - the script the model wants to evaluate in the page.
 * @throws {@link BrowserError} `BROWSER_EVAL_BLOCKED` when forbidden storage is reached.
 */
export function assertEvalAllowed(script: string): void {
  const stripped = stripCommentsAndStrings(script)
  if (detectDirectAccess(stripped)) {
    throw new BrowserError('脚本被拒绝：禁止访问浏览器敏感存储', 'BROWSER_EVAL_BLOCKED')
  }
  if (detectBracketBypass(script)) {
    throw new BrowserError('脚本被拒绝：禁止访问浏览器敏感存储', 'BROWSER_EVAL_BLOCKED')
  }
}
