// The run, the page viewer and the live cost, with the DOM and the API replaced
// by small stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load-scripts.mjs';

const SCRIPTS = ['assets/scripts/config.js', 'assets/scripts/anthropic.js', 'assets/scripts/core.js'];
const noop = () => {};

function loadCore(globals = {}) {
  const run = loadScripts(SCRIPTS, { AbortController, AbortSignal, Promise, ...globals });
  // Screen updates are not what these tests look at.
  for (const name of ['refreshPageMarks', 'setStatus', 'showError', 'showResults', 'updateProgress', 'logPage']) {
    run(`${name} = () => {}`);
  }
  return run;
}

test('a page PDF.js cannot draw is marked as failed and the run goes on', async () => {
  const saved = [];
  const run = loadCore({
    apiKey: { value: 'sk-ant-test' },
    pageResults: new Map(),
    cancelRequested: false, pauseRequested: false,
    runAbort: new AbortController(), pauseAbort: new AbortController(),
    savePageResult: async result => { saved.push(result.pg); },
    saveRunMeta: async () => {},
    doneWrap: { classList: { add: noop } },
    console: { ...console, warn: noop },
    currentRun: {
      pages: [1, 2, 3], scale: 2, prompt: 'p', language: 'auto', model: 'claude-haiku-5-5',
      usage: { input: 0, output: 0 }, status: 'running'
    }
  });
  run('globalThis.requested = []');
  run('renderPageImage = async pg => { if (pg === 2) throw new Error("Invalid PDF structure"); return { b64: "aGk=", width: 4, height: 3 }; }');
  run('explainPage = async ({ image }) => { requested.push(image.b64); return { text: "# Explained", stopReason: "end_turn", servedBy: "claude-haiku-5-5", usage: { input: 1, output: 1 } }; }');

  await run('processRun()');

  const results = run('pageResults');
  assert.equal(run('currentRun.status'), 'done');
  assert.deepEqual([...results.keys()].sort(), [1, 2, 3]);
  assert.deepEqual([results.get(1).status, results.get(2).status, results.get(3).status], ['ok', 'failed', 'ok']);
  assert.equal(results.get(2).b64, '');
  assert.match(results.get(2).note, /could not be drawn/);
  assert.deepEqual(saved.sort(), [1, 2, 3]);
  // Only the pages that were drawn are sent to Claude.
  assert.equal(run('requested.length'), 2);
});

function viewerHarness() {
  const drawn = [];
  const cancelled = [];
  const pending = new Map();
  const renders = new Map();
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ fillRect: noop, clearRect: noop, set fillStyle(_) {} })
  };
  const run = loadCore({
    window: { devicePixelRatio: 1, innerWidth: 1000 },
    document: { activeElement: null },
    pageModal: { classList: { contains: () => false, remove: noop, add: noop }, setAttribute: noop },
    pageModalTitle: { textContent: '' },
    pageModalClose: { focus: noop },
    pageModalCanvas: canvas,
    pdf: {
      // Each page loads when the test says so, in any order.
      getPage: pg => new Promise(resolve => pending.set(pg, () => resolve({
        getViewport: ({ scale }) => ({ width: 100 * scale, height: 75 * scale }),
        render: () => {
          let settle;
          const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
          const task = {
            promise,
            cancel: () => {
              cancelled.push(pg);
              const error = new Error('Rendering cancelled');
              error.name = 'RenderingCancelledException';
              settle.reject(error);
            }
          };
          drawn.push(pg);
          renders.set(pg, () => settle.resolve());
          return task;
        }
      })))
    }
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  return { run, drawn, cancelled, pending, renders, tick };
}

test('two quick clicks in the page viewer leave the last page drawn', async () => {
  const { run, drawn, pending, renders, tick } = viewerHarness();
  const first = run('openPageModal(1)');
  const second = run('openPageModal(2)');
  // The second page arrives first, then the first one arrives late.
  pending.get(2)();
  await tick();
  renders.get(2)();
  await second;
  pending.get(1)();
  await first;
  assert.deepEqual(drawn, [2]);
  assert.equal(run('pageModalTitle.textContent'), 'Page 2');
});

test('opening another page cancels a render still in progress', async () => {
  const { run, drawn, cancelled, pending, renders, tick } = viewerHarness();
  const first = run('openPageModal(1)');
  pending.get(1)();
  await tick();
  const second = run('openPageModal(2)');
  pending.get(2)();
  await tick();
  renders.get(2)();
  await Promise.all([first, second]);
  assert.deepEqual(drawn, [1, 2]);
  assert.deepEqual(cancelled, [1]);
});

test('the live cost uses the price of the model that answered when it is known', () => {
  const run = loadCore();
  const cost = run('answerCostUsd');
  const usage = { input: 1e6, output: 1e6 };
  // Sonnet was asked, Opus answered after a fallback: Opus prices.
  assert.equal(cost('claude-sonnet-5-5', { servedBy: 'claude-opus-5-5', usage }), 24);
  // The model that answered has no price in the list: the chosen model's prices.
  assert.equal(cost('claude-sonnet-5-5', { servedBy: 'claude-mystery-9', usage }), 12);
  assert.equal(cost('claude-sonnet-5-5', { servedBy: 'constructor', usage }), 12);
  assert.equal(cost('claude-sonnet-5-5', { usage }), 12);

  run('currentRun = { model: "claude-sonnet-5-5", usage: { input: 0, output: 0 } }');
  run('addUsage({ servedBy: "claude-opus-5-5", usage: { input: 1e6, output: 0 } })');
  run('addUsage({ servedBy: "claude-sonnet-5-5", usage: { input: 1e6, output: 0 } })');
  assert.equal(run('runCostUsd(currentRun)'), 6);
  assert.deepEqual({ ...run('currentRun.usage') }, { input: 2e6, output: 0 });
});

test('a run saved before the cost was kept per answer is priced from its tokens', () => {
  const run = loadCore();
  const runCost = run('runCostUsd');
  assert.equal(runCost({ model: 'claude-haiku-5-5', usage: { input: 1e6, output: 1e6 } }), 0.6);
  assert.equal(runCost({ model: 'claude-haiku-5-5', usage: { input: 1e6, output: 1e6 }, cost: 2 }), 2);
  assert.equal(runCost(null), 0);
});
