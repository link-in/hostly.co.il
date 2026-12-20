import { afterEach, describe, expect, it, vi } from 'vitest'
import { withTimeout } from './withTimeout'

describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns the value when the promise settles in time', async () => {
    await expect(withTimeout(Promise.resolve('rates'), 100, null)).resolves.toBe('rates')
  })

  it('returns the fallback when the promise is too slow', async () => {
    vi.useFakeTimers()
    const result = withTimeout(new Promise<string>(() => {}), 2000, null)
    await vi.advanceTimersByTimeAsync(2000)
    await expect(result).resolves.toBeNull()
  })

  it('passes rejections through', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 100, null)).rejects.toThrow('boom')
  })
})
