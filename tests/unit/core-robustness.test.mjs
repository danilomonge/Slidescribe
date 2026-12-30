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

function fakeClassList(initial = []) {
  const names = new Set(initial);
  return {
    contains: name => names.has(name),
    add: name => names.add(name),
    remove: name => names.delete(name),
    toggle: (name, force = !names.has(name)) => { force ? names.add(name) : names.delete(name); return force; }
  };
}

// A PDF whose pages load, draw and fail when the test says so, in any order.
function fakePdf() {
  const drawn = [];
  const cancelled = [];
  const pending = new Map();
  const failed = new Map();
  const renders = new Map();
  const pdf = {
    getPage: pg => new Promise((resolve, reject) => {
      failed.set(pg, () => reject(new Error('Invalid PDF structure')));
      pending.set(pg, () => resolve({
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
      }));
    })
  };
  return { pdf, drawn, cancelled, pending, failed, renders };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const fakeContext = () => ({ fillRect: noop, clearRect: noop, set fillStyle(_) {} });

function viewerHarness() {
  const fake = fakePdf();
  const warnings = [];
  const run = loadCore({
    console: { ...console, warn: (...args) => warnings.push(args.join(' ')) },
    window: { devicePixelRatio: 1, innerWidth: 1000 },
    document: { activeElement: null },
    pageModal: { classList: { contains: () => false, remove: noop, add: noop }, setAttribute: noop },
    pageModalTitle: { textContent: '' },
    pageModalClose: { focus: noop },
    pageModalCanvas: { width: 0, height: 0, classList: fakeClassList(), getContext: fakeContext },
    pageModalMsg: { textContent: '', classList: fakeClassList(['hidden']) },
    loadImage: () => Promise.reject(new Error('Bad image')),
    pdf: fake.pdf
  });
  return { run, warnings, ...fake };
}

test('two quick clicks in the page viewer leave the last page drawn', async () => {
  const { run, drawn, pending, renders } = viewerHarness();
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
  const { run, drawn, cancelled, pending, renders } = viewerHarness();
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

test('the viewer says so when a page cannot be drawn, and the next page clears it', async () => {
  const { run, failed, pending, renders, warnings } = viewerHarness();
  const broken = run('openPageModal(4)');
  failed.get(4)();
  await broken;
  assert.equal(run('pageModalMsg.textContent'), 'Page 4 could not be drawn from the PDF.');
  assert.equal(run('pageModalMsg.classList.contains("hidden")'), false);
  assert.equal(run('pageModalCanvas.classList.contains("hidden")'), true);
  assert.equal(warnings.length, 1);

  const next = run('openPageModal(1)');
  assert.equal(run('pageModalMsg.classList.contains("hidden")'), true);
  pending.get(1)();
  await tick();
  renders.get(1)();
  await next;
  assert.equal(run('pageModalMsg.textContent'), '');
  assert.equal(run('pageModalCanvas.classList.contains("hidden")'), false);
});

test('a page replaced or cancelled in the viewer shows no message', async () => {
  const { run, failed, pending, renders, warnings } = viewerHarness();
  const first = run('openPageModal(1)');
  const second = run('openPageModal(2)');
  // The first page fails after the second one was asked for: nothing to say.
  failed.get(1)();
  await first;
  pending.get(2)();
  await tick();
  run('closePageModal()');
  await second;
  assert.equal(run('pageModalMsg.classList.contains("hidden")'), true);
  assert.equal(run('pageModalCanvas.classList.contains("hidden")'), false);
  assert.deepEqual(warnings, []);
  assert.equal(renders.size, 1);
});

test('the viewer says so when a page image cannot be shown', async () => {
  const { run } = viewerHarness();
  await run('openImageModal("data:image/jpeg;base64,", "Page 2")');
  assert.equal(run('pageModalMsg.textContent'), 'This image could not be shown.');
  assert.equal(run('pageModalCanvas.classList.contains("hidden")'), true);
});

function thumbnailHarness() {
  const fake = fakePdf();
  const warnings = [];
  const observers = [];
  class FakeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    unobserve() {}
    disconnect() { this.disconnected = true; }
    // Every thumbnail scrolls into view at once.
    showAll() { this.callback(this.targets.map(target => ({ isIntersecting: true, target }))); }
  }
  const el = (tag, props = {}) => {
    const node = {
      tag, ...props, dataset: {}, children: [],
      append(...nodes) { this.children.push(...nodes); },
      addEventListener: noop,
      querySelector(selector) { return this.children.find(child => child.tag === selector) || null; }
    };
    if (tag === 'canvas') Object.assign(node, { width: 0, height: 0, getContext: fakeContext });
    return node;
  };
  const run = loadCore({
    console: { ...console, warn: (...args) => warnings.push(args.join(' ')) },
    IntersectionObserver: FakeObserver,
    el,
    previewRenderToken: 0,
    previewWrap: { classList: fakeClassList(['hidden']) },
    previewTitle: { textContent: '' },
    previewHint: { textContent: '' },
    thumbGrid: { children: [], replaceChildren(...nodes) { this.children = nodes; } },
    // A run is going, so the thumbnails have no bin and the selection is locked.
    isRunning: true, currentRun: null, pageResults: new Map(),
    selectedPages: [1, 2, 3],
    pdf: fake.pdf
  });
  return { run, warnings, observers, ...fake };
}

test('redrawing the thumbnail grid cancels the thumbnails still being drawn', async () => {
  const { run, warnings, observers, drawn, cancelled, pending, renders } = thumbnailHarness();
  run('renderPreview()');
  observers[0].showAll();
  pending.get(1)();
  pending.get(2)();
  await tick();
  assert.deepEqual(drawn, [1, 2]);
  assert.equal(run('thumbRenderTasks.size'), 2);
  const oldPage3 = pending.get(3);

  run('renderPreview()');
  assert.equal(observers[0].disconnected, true);
  assert.deepEqual(cancelled.sort(), [1, 2]);
  assert.equal(run('thumbRenderTasks.size'), 0);
  // A page of the old grid that loads late is not drawn at all.
  oldPage3();
  await tick();
  assert.deepEqual(drawn, [1, 2]);
  // Cancelling is expected, so it is not reported as a problem.
  assert.deepEqual(warnings, []);

  // The new grid draws normally and lets go of its finished renders.
  observers[1].showAll();
  pending.get(1)();
  await tick();
  renders.get(1)();
  await tick();
  assert.deepEqual(drawn, [1, 2, 1]);
  assert.deepEqual(cancelled.sort(), [1, 2]);
  assert.equal(run('thumbRenderTasks.size'), 0);
});

test('a thumbnail PDF.js cannot draw is still reported', async () => {
  const { run, warnings, observers, failed } = thumbnailHarness();
  run('renderPreview()');
  observers[0].showAll();
  failed.get(2)();
  await tick();
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Could not draw page 2/);
});

test('with no PDF left, redrawing the grid also stops the thumbnails', async () => {
  const { run, observers, pending, cancelled } = thumbnailHarness();
  run('renderPreview()');
  observers[0].showAll();
  pending.get(1)();
  await tick();
  run('pdf = null');
  run('renderPreview()');
  assert.deepEqual(cancelled, [1]);
  assert.equal(run('previewWrap.classList.contains("hidden")'), true);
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
