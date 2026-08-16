import { describe, expect, it } from 'vitest'
import { assertEvalAllowed } from '../src/eval-filter.ts'
import { BrowserError } from '../src/error.ts'

/** Assert that a script is refused with BROWSER_EVAL_BLOCKED. */
function expectBlocked(script: string): void {
  try {
    assertEvalAllowed(script)
    throw new Error(`expected BROWSER_EVAL_BLOCKED for: ${script}`)
  } catch (error) {
    expect(error).toBeInstanceOf(BrowserError)
    expect((error as BrowserError).code).toBe('BROWSER_EVAL_BLOCKED')
  }
}

describe('assertEvalAllowed', () => {
  it('blocks direct browser storage access', () => {
    expectBlocked('document.cookie')
    expectBlocked('return localStorage.getItem("x")')
    expectBlocked('sessionStorage.clear()')
    expectBlocked('indexedDB.open("db")')
  })

  it('blocks quoted string-concatenation bypass of document members', () => {
    expectBlocked("document['coo'+'kie']")
    expectBlocked('document["loc"+"alStorage"].setItem("k","v")')
  })

  it('blocks access hidden in comments or string wrappers that still reach storage', () => {
    // A comment that mentions the identifier is stripped, so only real code counts.
    expectBlocked('/* document.cookie */ document["coo"+"kie"]')
  })

  it('allows normal scripts that do not reach forbidden storage', () => {
    expect(() => assertEvalAllowed('window.scrollBy(0, 100)')).not.toThrow()
    expect(() => assertEvalAllowed('return document.title')).not.toThrow()
    expect(() => assertEvalAllowed('const x = 1 + 2; return x')).not.toThrow()
    expect(() => assertEvalAllowed('document.querySelector("h1").textContent')).not.toThrow()
  })

  it('allows a literal string mentioning a forbidden word when it is not executed as access', () => {
    // A plain string literal "cookie" is stripped and does not denote an access.
    expect(() => assertEvalAllowed('const label = "cookie"; return label')).not.toThrow()
  })
})
