/**
 * Names why the browser did not start, as a short code that is safe to show on
 * the page. The full error, with paths and flags, goes to the server log only.
 */
const MISSING_LIBRARY = /error while loading shared libraries: ([\w.+-]+)/

const KNOWN_FAILURES: readonly (readonly [RegExp, string])[] = [
  [/ENOSPC|no space left/i, 'disk-full'],
  [/ETXTBSY|text file busy/i, 'file-busy'],
  [/input directory .* does not exist/i, 'browser-files-missing'],
  [/Cannot find (module|package)|ERR_MODULE_NOT_FOUND|Failed to load external module/i, 'package-missing'],
  [/Executable doesn't exist|ENOENT/i, 'executable-missing'],
  [/EACCES|permission denied/i, 'no-permission'],
  [/ENOMEM|out of memory|SIGKILL/i, 'out-of-memory'],
  [/Timeout .*exceeded/i, 'start-timeout'],
  [/has been closed|SIG[A-Z]+|exitCode=/i, 'browser-crashed'],
]

export function launchFailureCode(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const library = text.match(MISSING_LIBRARY)?.[1]
  if (library) return `missing-library ${library}`
  return KNOWN_FAILURES.find(([pattern]) => pattern.test(text))?.[1] ?? 'unknown'
}
