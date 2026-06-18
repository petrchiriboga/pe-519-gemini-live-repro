# PE-519 upstream repro — `@mastra/voice-google-gemini-live` session resumption

Minimal repro for the upstream GitHub issue.

## What this proves

| Failure | Proof method | Where |
| --- | --- | --- |
| (a) `getSessionHandle()` returns a client UUID, not a server token | Runtime | `repro.ts` |
| (b) Setup frame is missing the `sessionResumption` field | Static | Quoted in issue body from `voice/google-gemini-live-api/src/index.ts` lines 1792–1916 |
| (c) `resumeSession()` always times out | Runtime | `repro.ts` |

## How to run

This folder is self-contained — `package.json` pins the published
`@mastra/voice-google-gemini-live@0.12.3` and uses `--ignore-workspace` to stay
outside the Mastra monorepo's pnpm graph. That way maintainers can run the
exact same harness against the published package.

```bash
cd .scratch/pe-519-upstream-bug
pnpm install --ignore-workspace
GOOGLE_API_KEY='your-key' ./node_modules/.bin/tsx repro.ts
```

A Gemini API key is required because the script connects to the real Gemini
Live WebSocket. Get one at https://aistudio.google.com/apikey.

### Notes on `pnpm install` warnings

- **`ERR_PNPM_IGNORED_BUILDS`** — pnpm 11 warns about `@google/genai`,
  `esbuild`, and `protobufjs` having postinstall build scripts. These ship
  precompiled artefacts; the warning is informational and the install
  succeeds. Confirm with `ls node_modules/@mastra/voice-google-gemini-live`.
- **pnpm may rewrite `pnpm-workspace.yaml`** on first install, adding a
  `minimumReleaseAgeExclude` block with the two pinned packages. That's
  expected and harmless. The committed file disables `minimumReleaseAge`
  entirely so anyone cloning fresh will succeed without the rewrite.
- **`./node_modules/.bin/tsx`** — invoke tsx directly. `pnpm tsx ...` re-runs
  the dep-check first, which on a fresh shell can trip the release-age gate
  again.

The repro takes ~30 seconds: ~5–10 s to set up + speak + receive
`turnComplete`, then a 15 s timeout while `resumeSession()` waits for a Live
API frame that never arrives.

## Expected output

```
Captured handle: 9f3a8c12-7d6e-4a01-8f5b-1c2d3e4f5a6b   # always a UUID v4
Handle is a client-side UUID v4? true
FAILURE (c): Failed to resume session: Session creation timeout

Repro complete. See README.md for how each failure maps to provider source.
```

The captured handle will be a different UUID every run. The point is that it
matches the v4 UUID shape — i.e. it is `crypto.randomUUID()` generated
client-side, not an opaque token issued by the Gemini Live server.

## Source pointers (Mastra v0.12.3, source tree)

All line numbers are in `voice/google-gemini-live-api/src/index.ts` on `main`:

- **Failure (a)** — handle is the client UUID:
  - Lines 549–555 (save handle on disconnect):
    > `// In a real implementation, the session handle would come from the server`
    > `// For now, we'll use the session ID as a placeholder`
    > `this.sessionHandle = this.sessionId;`
  - Line 1028 (`getSessionHandle()`):
    > `// TODO: Return actual session handle when Gemini Live API supports session resumption`

- **Failure (b)** — `sessionResumption` missing from setup payload:
  - Lines 1801–1856 (`LiveGenerateContentSetup` interface — no `session_resumption` key)
  - Lines 1878–1896 (`setupMessage` literal — no `session_resumption` key)

- **Failure (c)** — `resumeSession()` sends a non-standard frame:
  - Lines 1098–1112 (`sendSessionResumption()` emits `{ session_resume: { handle, context } }`, which Gemini Live does not understand — the spec requires `sessionResumption` in the setup message, not a separate frame)
  - Line 821 (timeout surfaces as `Failed to resume session: Session creation timeout`)

## Google docs (spec)

- https://ai.google.dev/gemini-api/docs/live-session
- https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/start-manage-session
