### Describe the Bug

`@mastra/voice-google-gemini-live` exposes a session-resumption API
(`enableResumption`, `getSessionHandle()`, `resumeSession()`) but the
implementation does not speak Gemini Live's session-resumption protocol.
Three independent failures combine to make resumption unusable:

- **(a) Client-side UUID handle.** `getSessionHandle()` returns the
  provider's internal `sessionId` (a client-generated `randomUUID()`),
  not a server-issued opaque token. The Gemini Live API never sees this
  value, so it cannot be used to resume anything.
  - Source: `voice/google-gemini-live-api/src/index.ts` around line 551
    sets `this.sessionHandle = this.sessionId` with a TODO comment
    admitting it's a placeholder.

- **(b) Setup frame is missing `sessionResumption`.** The setup message
  sent on connect (`sendInitialConfig`, lines 1792–1916) never includes
  a `sessionResumption` field, so the server is never told to issue
  resumption tokens or to honour a resume attempt.

- **(c) `resumeSession()` does not use the documented resume mechanism.**
  `sendSessionResumption()` (lines 1098–1112) emits a non-standard
  `{ session_resume: { handle, context } }` frame. The Gemini Live API
  resumes via the **setup** message's `sessionResumption.handle` field,
  not via a custom event. As a result `resumeSession()` always rejects
  with `Failed to resume session: Session creation timeout`.

The public API documents resumption as a supported feature, so the
current behaviour is a broken contract, not a missing capability.

### Steps To Reproduce

The repro is a single TypeScript file that talks directly to
`GeminiLiveVoice` — no Mastra agent, no memory, no WebSocket bridge.

1. `cd` into the linked repro directory.
2. `pnpm install --ignore-workspace`
3. `GOOGLE_API_KEY='your-key' ./node_modules/.bin/tsx repro.ts`

What the script does:

1. Constructs `new GeminiLiveVoice({ apiKey, model, sessionConfig: { enableResumption: true } })`.
2. Connects, sends one user turn, waits for `turnComplete`, disconnects.
3. Reads `voice1.getSessionHandle()` → asserts it matches a UUID v4 regex
   (this is failure (a) — a server-issued opaque token would not match).
4. Constructs a fresh `GeminiLiveVoice` and calls `resumeSession(handle)`
   → expects the promise to reject with a timeout (this is failure (c)).

Observed output:

```
Captured handle: 1b12c392-94a5-4889-877e-edc7170bc174
Handle is a client-side UUID v4? true
FAILURE (c): resumeSession rejected: Failed to resume session: Session creation timeout
```

Failure (b) is proven by inspection of `sendInitialConfig` — see the
provider source linked above.

### Link to Minimal Reproducible Example

https://github.com/petrchiriboga/pe-519-gemini-live-repro

The repo contains `repro.ts` plus an isolated install harness
(`package.json`, `pnpm-workspace.yaml`, `tsconfig.json`) and a
`README.md` with run instructions. Clone and run:

```bash
git clone https://github.com/petrchiriboga/pe-519-gemini-live-repro
cd pe-519-gemini-live-repro
pnpm install --ignore-workspace
GOOGLE_API_KEY='your-key' ./node_modules/.bin/tsx repro.ts
```

### Expected Behavior

Calling `resumeSession(handle)` should restore the previous
conversational context. Concretely, the provider should implement
Gemini Live's documented session-resumption protocol:

1. **Setup frame must declare resumption.** Include
   `sessionResumption: {}` (new session) or
   `sessionResumption: { handle: "<token>" }` (resume) in the setup
   payload sent by `sendInitialConfig`.
2. **Handle must come from the server.** Listen for inbound
   `sessionResumptionUpdate` frames and store
   `update.newHandle` as the current handle. Do not assign the
   client-side `sessionId` as the handle.
3. **`resumeSession()` should route through the setup frame.** Resuming
   means opening a new WebSocket and sending the setup message with
   `sessionResumption.handle` populated — not emitting a custom
   `session_resume` event mid-stream.

Protocol references:

- Gemini API (AI Studio): https://ai.google.dev/gemini-api/docs/live-session
- Vertex AI surface: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/start-manage-session

Both pages document the setup field, the `SessionResumptionUpdate`
frame, and the token TTL (2 h on Gemini API, 24 h on Vertex AI).

### Environment Information

- `@mastra/voice-google-gemini-live`: **0.12.3** (latest on npm at time of filing)
- Node.js: 20.x (also reproduced on 22.x)
- OS: platform-independent (verified on macOS arm64)
- Transport: Gemini Live WebSocket (Google AI Studio surface, not Vertex)
- Model: `gemini-3.1-flash-live-preview`

### Verification

- [x] I have searched the existing issues and confirmed this is not a duplicate.
- [x] I have provided a minimal reproducible example.
- [x] I have included the relevant environment information.
- [x] I have verified this is reproducible against the latest published version.
