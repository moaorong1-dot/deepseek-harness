import { describe, expect, it } from 'vitest'
import { assertLoopback } from '../src/whitelist.ts'
import { BrowserError } from '../src/error.ts'

describe('assertLoopback', () => {
  it('allows localhost / 127.0.0.1 / [::1] under loopback-only', () => {
    expect(() => assertLoopback('http://localhost:3000/a', { allowLoopbackOnly: true })).not.toThrow()
    expect(() => assertLoopback('https://127.0.0.1/a', { allowLoopbackOnly: true })).not.toThrow()
    expect(() => assertLoopback('http://[::1]:8080/', { allowLoopbackOnly: true })).not.toThrow()
  })

  it('rejects a remote host under loopback-only', () => {
    expect(() => assertLoopback('https://example.com/', { allowLoopbackOnly: true }))
      .toThrow(/不在回环地址白名单内/)
    try {
      assertLoopback('https://example.com/', { allowLoopbackOnly: true })
    } catch (error) {
      expect(error).toBeInstanceOf(BrowserError)
      expect((error as BrowserError).code).toBe('BROWSER_LOOPBACK_DENIED')
    }
  })

  it('rejects a URL carrying credentials', () => {
    expect(() => assertLoopback('https://user:pass@localhost/', { allowLoopbackOnly: true }))
      .toThrow(/用户名或密码/)
  })

  it('rejects an invalid URL', () => {
    expect(() => assertLoopback('not a url', { allowLoopbackOnly: true }))
      .toThrow(/无效 URL/)
  })

  it('rejects a non-http/https protocol', () => {
    expect(() => assertLoopback('file:///etc/passwd', { allowLoopbackOnly: true }))
      .toThrow(/http\/https/)
  })

  it('matches allowRemote by host and optional port', () => {
    const allowRemote = [
      { host: 'example.com', port: 8080 },
      { host: 'api.test', port: 443 },
    ]
    expect(() => assertLoopback('http://example.com:8080/', {
      allowLoopbackOnly: false,
      allowRemote,
    })).not.toThrow()
    // A different port does not match a port-scoped entry.
    expect(() => assertLoopback('http://example.com:9090/', {
      allowLoopbackOnly: false,
      allowRemote,
    })).toThrow(/不在允许的远程主机列表内/)
    // An entry without a port matches any port.
    expect(() => assertLoopback('http://open.test:7000/', {
      allowLoopbackOnly: false,
      allowRemote: [...allowRemote, { host: 'open.test' }],
    })).not.toThrow()
    // A host not listed at all is denied.
    expect(() => assertLoopback('http://unknown.test/', {
      allowLoopbackOnly: false,
      allowRemote,
    })).toThrow(/不在允许的远程主机列表内/)
  })

  it('hostname matching is case-insensitive', () => {
    expect(() => assertLoopback('http://EXAMPLE.com:8080/', {
      allowLoopbackOnly: false,
      allowRemote: [{ host: 'example.com', port: 8080 }],
    })).not.toThrow()
  })
})
