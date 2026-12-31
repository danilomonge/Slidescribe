// Waits for a freshly started Chrome to accept DevTools connections and returns
// the WebSocket addresses of its first page and of the browser itself.
//
// A cold start on a busy CI runner can take well over ten seconds, so the wait
// is measured in time rather than in attempts, and the error says how long it
// waited and what went wrong last.
export const CHROME_WAIT_MS = 30_000;

export async function waitForChrome(port, {
  timeoutMs = CHROME_WAIT_MS,
  intervalMs = 100,
  fetchJson = async url => (await fetch(url)).json(),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => Date.now()
} = {}) {
  const start = now();
  let lastProblem = 'no page target yet';
  for (;;) {
    try {
      const targets = await fetchJson(`http://127.0.0.1:${port}/json`);
      const page = targets.find(t => t.type === 'page');
      if (page) {
        const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
        return { pageWs: page.webSocketDebuggerUrl, browserWs: version.webSocketDebuggerUrl };
      }
      lastProblem = 'no page target yet';
    } catch (error) {
      lastProblem = error?.cause?.code || error?.message || String(error);
    }
    const waited = now() - start;
    if (waited >= timeoutMs) {
      throw new Error(`Could not connect to Chrome on port ${port} after waiting ${(waited / 1000).toFixed(1)} s (last problem: ${lastProblem})`);
    }
    await sleep(intervalMs);
  }
}
