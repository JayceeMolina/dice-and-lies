/** The tests read a few of our own files as plain text. This is the one call they use, so no extra type package is needed. */
declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string;
}
