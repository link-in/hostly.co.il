import { describe, expect, it, vi } from 'vitest'
import { declareRuntime, isServerless, shareOnce } from './serverlessBrowser'

describe('isServerless', () => {
  it('recognises the hosting platform by either variable', () => {
    expect(isServerless({ VERCEL: '1' })).toBe(true)
    expect(isServerless({ AWS_LAMBDA_FUNCTION_NAME: 'fn' })).toBe(true)
  })

  it('is false on a developer machine', () => {
    expect(isServerless({})).toBe(false)
  })
})

describe('declareRuntime', () => {
  it('names the running Node version', () => {
    const env: Record<string, string | undefined> = {}
    declareRuntime(env, '22.17.0')
    expect(env.AWS_LAMBDA_JS_RUNTIME).toBe('nodejs22.x')
  })

  it('keeps a value that is already set', () => {
    const env: Record<string, string | undefined> = { AWS_LAMBDA_JS_RUNTIME: 'nodejs24.x' }
    declareRuntime(env, '22.17.0')
    expect(env.AWS_LAMBDA_JS_RUNTIME).toBe('nodejs24.x')
  })
})

describe('shareOnce', () => {
  it('runs once for calls that overlap and for later calls', async () => {
    const task = vi.fn(async () => 'ready')
    const shared = shareOnce(task)

    expect(await Promise.all([shared(), shared()])).toEqual(['ready', 'ready'])
    expect(await shared()).toBe('ready')
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('tries again after a failure', async () => {
    const task = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('first')).mockResolvedValueOnce('ready')
    const shared = shareOnce(task)

    await expect(shared()).rejects.toThrow('first')
    expect(await shared()).toBe('ready')
  })
})
