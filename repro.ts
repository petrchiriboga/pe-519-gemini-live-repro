/**
 * Minimal repro for `@mastra/voice-google-gemini-live` session-resumption bugs.
 *
 * Proves at runtime:
 *   FAILURE (a) — getSessionHandle() returns a client-side UUID (the internal
 *                  sessionId), not a server-issued opaque token from a
 *                  `sessionResumptionUpdate` frame.
 *   FAILURE (c) — resumeSession(handle) always rejects with
 *                  "Failed to resume session: Session creation timeout".
 *
 * FAILURE (b) — setup frame is missing the `sessionResumption` field — is
 *                proven statically in the issue body by quoting
 *                `sendInitialConfig` (voice/google-gemini-live-api/src/index.ts,
 *                lines 1792–1916), so it is not asserted here.
 *
 * Run:
 *   GOOGLE_API_KEY=... npx tsx repro.ts
 *
 * Expected stdout (abridged):
 *   Captured handle: 9f3a...-...-4...-...-...
 *   Handle is a client-side UUID v4? true
 *   FAILURE (c): Failed to resume session: Session creation timeout
 */

import { GeminiLiveVoice } from '@mastra/voice-google-gemini-live';

const apiKey = process.env.GOOGLE_API_KEY;
if (!apiKey) {
  throw new Error('Set GOOGLE_API_KEY before running this script.');
}

const config = {
  apiKey,
  model: 'gemini-3.1-flash-live-preview' as const,
  sessionConfig: { enableResumption: true },
};

// --- Session 1: connect, speak a memorable fact, disconnect, capture handle ---
const voice1 = new GeminiLiveVoice(config);
await voice1.connect();

// Wait for the model to finish responding so disconnect() does not race the
// in-flight turn. `speak()` itself returns once the client_content frame is
// sent — it does not wait for the model.
const turnDone = new Promise<void>(resolve => {
  voice1.on('turnComplete', () => resolve());
});
await voice1.speak('My favorite color is blue. Please remember this.');
await turnDone;

await voice1.disconnect();

// `getSessionHandle()` only returns a value AFTER disconnect(), and only when
// `sessionConfig.enableResumption` is true (see provider source, lines 549–555).
const handle = voice1.getSessionHandle();
console.log('Captured handle:', handle);

// FAILURE (a): handle is a client-side UUID v4 (equal to the internal sessionId),
// not a server-issued opaque token.
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
console.log('Handle is a client-side UUID v4?', uuidV4.test(handle ?? ''));
if (!uuidV4.test(handle ?? '')) {
  throw new Error(
    'Unexpected: captured handle is NOT a UUID — provider behavior may have changed; rerun and inspect.',
  );
}

// --- Session 2: try to resume — expected to time out ---
const voice2 = new GeminiLiveVoice(config);
try {
  await voice2.resumeSession(handle!);
  throw new Error(
    'Unexpected: resumeSession() succeeded — provider behavior may have changed; rerun and inspect.',
  );
} catch (err) {
  // FAILURE (c)
  console.error('FAILURE (c): resumeSession rejected:', (err as Error).message);
}

await voice2.disconnect().catch(() => {});

console.log('\nRepro complete. See README.md for how each failure maps to provider source.');
