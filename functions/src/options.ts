/**
 * Options every trigger shares. Spread it into a trigger's options rather than writing `{ region }`
 * again, or the trigger silently falls back to the 256 MiB default and gets OOM-killed.
 *
 * Why 512 MiB: every function is a separate Cloud Run service, but they all load the same bundle
 * (index.ts pulls in the lot), so a cold instance pays for every dependency whichever function it
 * serves. `googleapis` alone is about 117 MiB resident (it loads every Google API though only Drive
 * is used) and the whole import graph is ~200 MiB before Firestore or the request is touched. On
 * 256 MiB that leaves no room, and the container is killed mid-request with "Memory limit of 256
 * MiB exceeded" — the caller sees a bare 500 and, because the process is killed rather than
 * throwing, Sentry never hears of it (it shows only in Cloud Logging). `uploadAttachment` and `mcp`
 * already ran at 512 MiB and never hit it.
 */
export const globalFunctionOptions = { region: 'asia-east1', memory: '512MiB' } as const;
