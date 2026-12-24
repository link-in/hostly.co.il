import { describe, expect, it } from 'vitest'
import { launchFailureCode } from './launchFailure'

describe('launchFailureCode', () => {
  it.each([
    ['/tmp/chromium: error while loading shared libraries: libnss3.so: cannot open shared object file', 'missing-library libnss3.so'],
    ['spawn ETXTBSY', 'file-busy'],
    ['ENOSPC: no space left on device, write', 'disk-full'],
    ['The input directory "/var/task/node_modules/x/bin" does not exist. If you are using a bundler', 'browser-files-missing'],
    ["Cannot find package '@sparticuz/chromium' imported from /var/task/x.js", 'package-missing'],
    ["browserType.launch: Executable doesn't exist at /tmp/chromium", 'executable-missing'],
    ['spawn /tmp/chromium EACCES', 'no-permission'],
    ['browserType.launch: Timeout 180000ms exceeded.', 'start-timeout'],
    ['browserType.launch: Target page, context or browser has been closed', 'browser-crashed'],
    ['something new', 'unknown'],
  ])('%s -> %s', (message, code) => {
    expect(launchFailureCode(new Error(message))).toBe(code)
  })

  it('accepts a failure that is not an Error', () => {
    expect(launchFailureCode('spawn ETXTBSY')).toBe('file-busy')
    expect(launchFailureCode(undefined)).toBe('unknown')
  })

  it('never repeats the path of the server in the code', () => {
    expect(launchFailureCode(new Error('spawn /var/task/secret/chromium ENOENT'))).toBe('executable-missing')
  })
})
