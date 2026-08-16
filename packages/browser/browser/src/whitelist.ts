/**
 * Loopback allowlist for the browser seam's navigation target.
 * @module @deepseek-ai/dsh-browser/whitelist
 */

import { BrowserError } from './error.ts'

/**
 * A single allowlisted remote host. `host` matches by lowercase hostname
 * (without port); an optional `port` narrows the match to that exact port.
 * IPv6 literals are normalized to their `[::1]` bracket form by {@link URL}.
 */
export interface AllowRemoteHost {
  /** Hostname to allow; matched case-insensitively. */
  readonly host: string
  /** When present, only this exact port is allowed. */
  readonly port?: number
}

/**
 * Loopback-allowlist policy for one browser deployment.
 */
export interface BrowserWhitelistConfig {
  /** When true (default), navigation is restricted to localhost / 127.0.0.1 / ::1. */
  readonly allowLoopbackOnly?: boolean
  /** When `allowLoopbackOnly` is false, the additional remote hosts allowed. */
  readonly allowRemote?: readonly AllowRemoteHost[]
}

/** Whether a normalized hostname is one of the loopback aliases (IPv6 may carry brackets). */
function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'
}

/**
 * Assert that `url` is an http/https target permitted by the deployment's
 * allowlist. Throws {@link BrowserError} `BROWSER_LOOPBACK_DENIED` otherwise.
 *
 * Rules, in order:
 * - A target that fails {@link URL} parsing is denied (invalid URL).
 * - Only the `http:` and `https:` protocols are permitted.
 * - A URL carrying userinfo (username/password) is denied.
 * - Under `allowLoopbackOnly`, only localhost / 127.0.0.1 / `[::1]` are allowed.
 * - Otherwise the hostname must match an entry in `allowRemote`; when an entry
 *   specifies a port, the target port must equal it.
 *
 * @param url - the navigation target, as a URL string.
 * @param config - the deployment allowlist policy.
 * @throws {@link BrowserError} `BROWSER_LOOPBACK_DENIED` with the reason.
 */
export function assertLoopback(url: string, config: BrowserWhitelistConfig): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new BrowserError('无效 URL', 'BROWSER_LOOPBACK_DENIED')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BrowserError('仅��许 http/https 协议', 'BROWSER_LOOPBACK_DENIED')
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new BrowserError('URL 不得包含用户名或密码', 'BROWSER_LOOPBACK_DENIED')
  }
  const hostname = parsed.hostname.toLowerCase()
  if (config.allowLoopbackOnly !== false) {
    if (isLoopbackHostname(hostname)) return
    throw new BrowserError(`URL 主机 ${hostname} 不在回环地址白名单内`, 'BROWSER_LOOPBACK_DENIED')
  }
  for (const entry of config.allowRemote ?? []) {
    if (entry.host.toLowerCase() !== hostname) continue
    if (entry.port !== undefined && String(entry.port) !== parsed.port) continue
    return
  }
  throw new BrowserError(
    `URL 主机 ${hostname} 不在允许的远程主机列表内`,
    'BROWSER_LOOPBACK_DENIED',
  )
}
