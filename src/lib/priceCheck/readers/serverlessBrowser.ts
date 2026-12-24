/**
 * Prepares the Chromium that `@sparticuz/chromium` ships for the hosting
 * platform: unpacked once per server instance, with its system libraries.
 */
export interface ServerlessBrowser {
  args: string[]
  executablePath: string
}

type Env = Record<string, string | undefined>

export const isServerless = (env: Env = process.env): boolean => Boolean(env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME)

/**
 * The package unpacks the system libraries Chromium needs only when it
 * recognises the platform, and `VERCEL` is not always exposed at run time.
 * Naming the runtime makes it recognise the platform in either case. The
 * package looks at this when it is first loaded, so it has to be set before.
 */
export function declareRuntime(env: Env = process.env, nodeVersion: string = process.versions.node): void {
  env.AWS_LAMBDA_JS_RUNTIME ??= `nodejs${nodeVersion.split('.')[0]}.x`
}

/**
 * Runs `task` once and shares its result, also between calls that overlap.
 * A failure is not kept, so the next call tries again.
 */
export function shareOnce<T>(task: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null
  return () => {
    pending ??= task().catch((error: unknown) => {
      pending = null
      throw error
    })
    return pending
  }
}

/** Shared: a second reading must not start a browser file the first is still writing. */
export const prepareServerlessBrowser = shareOnce(async (): Promise<ServerlessBrowser> => {
  declareRuntime()
  const { default: chromium } = await import('@sparticuz/chromium')
  return { args: chromium.args, executablePath: await chromium.executablePath() }
})
