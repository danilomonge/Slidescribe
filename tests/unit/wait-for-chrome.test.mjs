// The end-to-end test's wait for Chrome, on a clock the test moves by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { waitForChrome, CHROME_WAIT_MS } from '../e2e/wait-for-chrome.mjs';

// Chrome that starts answering once `readyAt` ms have passed on the fake clock.
function slowChrome(readyAt) {
  let clock = 0;
  const requests = [];
  const refused = Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  return {
    requests,
    options: {
      now: () => clock,
      sleep: async ms => { clock += ms; },
      fetchJson: async url => {
        requests.push(url);
        if (clock < readyAt) throw refused;
        return url.endsWith('/json/version')
          ? { webSocketDebuggerUrl: 'ws://browser' }
          : [{ type: 'background_page' }, { type: 'page', webSocketDebuggerUrl: 'ws://page' }];
      }
    }
  };
}

test('a Chrome that takes 15 s to start on a busy runner is still reached', async () => {
  const chrome = slowChrome(15_000);
  assert.deepEqual(await waitForChrome(9555, chrome.options), { pageWs: 'ws://page', browserWs: 'ws://browser' });
  assert.ok(chrome.requests.every(url => url.startsWith('http://127.0.0.1:9555/')));
});

test('the wait for Chrome lasts at least 30 s by default', () => {
  assert.ok(CHROME_WAIT_MS >= 30_000, `only ${CHROME_WAIT_MS} ms`);
});

test('giving up says how long it waited and what went wrong last', async () => {
  const chrome = slowChrome(Infinity);
  await assert.rejects(waitForChrome(9555, chrome.options), error => {
    assert.match(error.message, /Could not connect to Chrome on port 9555 after waiting 30\.0 s/);
    assert.match(error.message, /ECONNREFUSED/);
    return true;
  });
});

test('a Chrome with no page yet is asked again instead of failing at once', async () => {
  let clock = 0;
  let calls = 0;
  const found = await waitForChrome(9555, {
    timeoutMs: 1000,
    now: () => clock,
    sleep: async ms => { clock += ms; },
    fetchJson: async url => {
      if (url.endsWith('/json/version')) return { webSocketDebuggerUrl: 'ws://browser' };
      return ++calls < 3 ? [] : [{ type: 'page', webSocketDebuggerUrl: 'ws://page' }];
    }
  });
  assert.equal(found.pageWs, 'ws://page');
  assert.equal(calls, 3);
});

test('the end-to-end test uses this wait', () => {
  const source = readFileSync(new URL('../e2e/run.mjs', import.meta.url), 'utf8');
  assert.match(source, /await waitForChrome\(port\)/);
  assert.doesNotMatch(source, /i < 100 && !pageWs/);
});
