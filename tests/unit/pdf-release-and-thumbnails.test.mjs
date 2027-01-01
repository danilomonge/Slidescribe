// Letting go of a PDF that is no longer shown, and marking a thumbnail that
// could not be drawn, with the DOM and PDF.js replaced by small stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load-scripts.mjs';

const SCRIPTS = ['assets/scripts/config.js', 'assets/scripts/anthropic.js', 'assets/scripts/core.js', 'assets/scripts/page-marks.js'];
const noop = () => {};
const tick = () => new Promise(resolve => setImmediate(resolve));

function fakeClassList(initial = []) {
  const names = new Set(initial);
  return {
    contains: name => names.has(name),
    add: name => names.add(name),
    remove: name => names.delete(name),
    toggle: (name, force = !names.has(name)) => { force ? names.add(name) : names.delete(name); return force; }
  };
}

// A PDF.js document that records when it is destroyed.
function fakeDoc(name, events, { numPages = 3, destroy } = {}) {
  return {
    name,
    numPages,
    destroyed: 0,
    getPage: async () => ({ getViewport: ({ scale }) => ({ width: 100 * scale, height: 75 * scale }) }),
    destroy() {
      this.destroyed++;
      events.push(`destroy ${name}`);
      return destroy ? destroy() : Promise.resolve();
    }
  };
}

function loadingHarness() {
  const events = [];
  const warnings = [];
  const opening = [];
  const pdfjsLib = {
    getDocument: () => {
      const next = opening.shift();
      const task = {
        promise: next.promise ?? (next.fails ? Promise.reject(new Error('Invalid PDF structure')) : Promise.resolve(next.doc)),
        destroy: () => { events.push('destroy loading task'); return Promise.resolve(); }
      };
      return task;
    }
  };
  const run = loadScripts(SCRIPTS, {
    AbortController, AbortSignal, Promise,
    console: { ...console, warn: (...args) => warnings.push(args.join(' ')) },
    pdfjsLib,
    pdf: null, pdfBuffer: null, pdfFileMeta: null, selectedPages: [], previewRenderToken: 0,
    fileName: { textContent: '' }, fileSize: { textContent: '' }, fileBadge: { classList: fakeClassList(['hidden']) },
    fileInput: { value: '' }, previewWrap: { classList: fakeClassList() },
    thumbGrid: { style: { setProperty: noop }, classList: fakeClassList(), children: [], replaceChildren() { this.children = []; } },
    pgFrom: { value: '' }, pgTo: { value: '' },
    dropZone: { scrollIntoView: noop },
    isRunning: false, currentRun: null, pageResults: new Map(),
    formatBytes: () => '1 KB'
  });
  // Screen updates are not what these tests look at; the order of the steps is.
  run('globalThis.__events = []');
  for (const name of ['renderPreview', 'refreshUI', 'showError', 'hideError', 'discardRun']) run(`${name} = async () => {}`);
  run('stopThumbnailRenders = () => { __events.push("stop thumbnails"); return ++previewRenderToken; }');
  run('closePageModal = () => { __events.push("close viewer"); }');
  const steps = () => [...run('__events'), ...events];
  const open = (entry, name = 'slides.pdf', { fresh = false } = {}) => {
    opening.push(entry);
    return run(`loadPdfSource(new ArrayBuffer(4), { name: ${JSON.stringify(name)}, size: 4 }, { fresh: ${fresh} })`);
  };
  return { run, events, warnings, open, steps, clearSteps: () => { run('__events.length = 0'); events.length = 0; } };
}

test('loading another PDF destroys the previous one after its renders are stopped', async () => {
  const { run, events, open, steps, clearSteps } = loadingHarness();
  const first = fakeDoc('first', events);
  const second = fakeDoc('second', events);
  assert.equal(await open({ doc: first }), true);
  await tick();
  // The first PDF had nothing before it to let go.
  assert.equal(first.destroyed, 0);

  clearSteps();
  assert.equal(await open({ doc: second }), true);
  await tick();
  assert.equal(run('pdf.name'), 'second');
  assert.equal(first.destroyed, 1);
  assert.equal(second.destroyed, 0);
  const order = steps();
  assert.ok(order.indexOf('stop thumbnails') < order.indexOf('destroy first'), order.join(', '));
  assert.ok(order.lastIndexOf('close viewer') < order.indexOf('destroy first'), order.join(', '));
});

test('a PDF that cannot be opened keeps the current one and lets go of its own loading task', async () => {
  const { run, events, open } = loadingHarness();
  const current = fakeDoc('current', events);
  await open({ doc: current });
  assert.equal(await open({ fails: true }), false);
  await tick();
  assert.equal(run('pdf.name'), 'current');
  assert.equal(current.destroyed, 0);
  assert.ok(events.includes('destroy loading task'));
});

test('a PDF that refuses to be destroyed is only reported', async () => {
  const { events, warnings, open } = loadingHarness();
  const stubborn = fakeDoc('stubborn', events, { destroy: () => Promise.reject(new Error('Worker was terminated')) });
  await open({ doc: stubborn });
  await open({ doc: fakeDoc('next', events) });
  await tick();
  await tick();
  assert.equal(stubborn.destroyed, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Could not release the previous PDF/);
});

// A promise that the test settles by hand, to finish loads in any order.
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('an older PDF that finishes opening late does not replace the newer one', async () => {
  const { run, events, open } = loadingHarness();
  run('showError = message => { __events.push(`error ${message}`); }');
  const older = fakeDoc('older', events);
  const newer = fakeDoc('newer', events);
  const slow = deferred();
  const first = open({ promise: slow.promise }, 'older.pdf');
  assert.equal(await open({ doc: newer }, 'newer.pdf'), true);

  slow.resolve(older);
  assert.equal(await first, false);
  await tick();
  assert.equal(run('pdf.name'), 'newer');
  assert.equal(run('fileName.textContent'), 'newer.pdf');
  // The late document is let go; the one on screen is kept.
  assert.equal(older.destroyed, 1);
  assert.equal(newer.destroyed, 0);
  assert.deepEqual([...run('__events')].filter(step => step.startsWith('error')), []);
});

test('an older PDF that fails to open late shows no error over the newer one', async () => {
  const { run, events, open } = loadingHarness();
  run('showError = message => { __events.push(`error ${message}`); }');
  const slow = deferred();
  const first = open({ promise: slow.promise }, 'broken.pdf');
  assert.equal(await open({ doc: fakeDoc('newer', events) }, 'newer.pdf'), true);

  slow.reject(new Error('Invalid PDF structure'));
  assert.equal(await first, false);
  await tick();
  assert.equal(run('pdf.name'), 'newer');
  assert.ok(events.includes('destroy loading task'));
  assert.deepEqual([...run('__events')].filter(step => step.startsWith('error')), []);
});

test('the PDF chosen last is shown even when an earlier, larger file finishes reading later', async () => {
  const { run, events } = loadingHarness();
  const docs = { 8: fakeDoc('big', events, { numPages: 4 }), 2: fakeDoc('small', events, { numPages: 2 }) };
  const opened = [];
  // The file's size in bytes says which document PDF.js opens.
  run('(open => { pdfjsLib.getDocument = ({ data }) => ({ promise: Promise.resolve(open(data.length)), destroy: () => Promise.resolve() }); })')(size => { opened.push(docs[size].name); return docs[size]; });
  const reading = { big: deferred(), small: deferred() };
  const file = name => ({ name: `${name}.pdf`, type: 'application/pdf', size: 4, arrayBuffer: () => reading[name].promise });

  const first = run('loadFile')(file('big'));
  const second = run('loadFile')(file('small'));
  // The small file is read first, the big one only afterwards.
  reading.small.resolve(new ArrayBuffer(2));
  await second;
  reading.big.resolve(new ArrayBuffer(8));
  await first;
  await tick();
  assert.equal(run('pdf.name'), 'small');
  assert.equal(run('fileName.textContent'), 'small.pdf');
  // The big file was never opened, so nothing of it is left to let go.
  assert.deepEqual(opened, ['small']);
});

test('a load overtaken while it reads its first page steps aside without an error', async () => {
  const { run, events, open } = loadingHarness();
  run('renderPreview = () => { __events.push(`draw ${pdf.name}`); }');
  const older = fakeDoc('older', events);
  const firstPage = deferred();
  older.getPage = () => firstPage.promise;
  const first = open({ doc: older }, 'older.pdf');
  await tick();
  assert.equal(run('pdf.name'), 'older');

  const newer = fakeDoc('newer', events);
  assert.equal(await open({ doc: newer }, 'newer.pdf'), true);
  assert.equal(older.destroyed, 1);
  // The destroyed document can no longer hand out its page.
  firstPage.reject(new Error('Transport destroyed'));
  assert.equal(await first, false);
  assert.equal(run('pdf.name'), 'newer');
  assert.deepEqual([...run('__events')].filter(step => step.startsWith('draw')), ['draw newer']);
});

test('a load overtaken while the old run is cleared does not draw over the newer PDF', async () => {
  const { run, events, open } = loadingHarness();
  run('renderPreview = () => { __events.push(`draw ${pdf.name}`); }');
  const clearing = deferred();
  // Clearing the first run waits; the second one is quick.
  run('(wait => { let calls = 0; discardRun = () => (calls++ === 0 ? wait : Promise.resolve()); })')(clearing.promise);
  const older = fakeDoc('older', events);
  const first = open({ doc: older }, 'older.pdf', { fresh: true });
  await tick();
  assert.equal(run('pdf.name'), 'older');

  assert.equal(await open({ doc: fakeDoc('newer', events) }, 'newer.pdf', { fresh: true }), true);
  // The page range typed for the newer PDF stays.
  run('pgFrom.value = "2"');
  clearing.resolve();
  assert.equal(await first, false);
  await tick();
  assert.equal(run('pdf.name'), 'newer');
  assert.equal(run('pgFrom.value'), '2');
  assert.equal(older.destroyed, 1);
  assert.deepEqual([...run('__events')].filter(step => step.startsWith('draw')), ['draw newer']);
});

test('Start over destroys the PDF only once the run in progress has stopped', async () => {
  const { run, events, open, steps, clearSteps } = loadingHarness();
  const doc = fakeDoc('lecture', events);
  await open({ doc });
  clearSteps();

  let stopRun;
  const finished = new Promise(resolve => { stopRun = resolve; });
  run('isRunning = true; cancelRequested = false; runAbort = new AbortController()');
  run('(finished => { runFinished = finished; })')(finished);

  const over = run('startOver()');
  await tick();
  // The run is asked to stop and the PDF waits for it.
  assert.equal(run('cancelRequested'), true);
  assert.equal(run('runAbort.signal.aborted'), true);
  assert.equal(doc.destroyed, 0);

  run('isRunning = false');
  stopRun();
  await over;
  await tick();
  assert.equal(run('pdf'), null);
  assert.equal(doc.destroyed, 1);
  const order = steps();
  assert.ok(order.indexOf('stop thumbnails') < order.indexOf('destroy lecture'), order.join(', '));
  assert.ok(order.indexOf('close viewer') < order.indexOf('destroy lecture'), order.join(', '));
});

test('an estimate from a PDF that was let go does not blank the newer one', async () => {
  const { run, events, open } = loadingHarness();
  run('estimateEl = { textContent: "" }');
  run('apiKey = { value: "" }; scaleSel = { value: "2" }; modelSel = { value: "claude-haiku-5-5" }');
  let fail;
  const old = fakeDoc('old', events);
  await open({ doc: old });
  // The estimate asks for a page that only arrives once the PDF is gone.
  old.getPage = () => new Promise((_, reject) => { fail = () => reject(new Error('Transport destroyed')); });
  const pending = run('updateEstimate([1])');
  await open({ doc: fakeDoc('new', events) });
  await run('updateEstimate([1])');
  const fresh = run('estimateEl.textContent');
  assert.match(fresh, /^About /);
  fail();
  await pending;
  assert.equal(run('estimateEl.textContent'), fresh);
});

// ── Thumbnails that cannot be drawn ──────────────────────────────
function thumbnailHarness() {
  const warnings = [];
  const observers = [];
  const failing = new Set();
  class FakeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
    observe(target) { this.targets.push(target); }
    unobserve() {}
    disconnect() {}
    showAll() { this.callback(this.targets.map(target => ({ isIntersecting: true, target }))); }
  }
  const node = (tag, props = {}) => ({
    tag, ...props, dataset: {}, children: [], attributes: {},
    append(...nodes) { for (const child of nodes) { child.parent = this; this.children.push(child); } },
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener: noop,
    querySelector(selector) {
      return this.children.find(child => (selector.startsWith('.') ? child.attributes.class?.split(' ').includes(selector.slice(1)) : child.tag === selector)) || null;
    }
  });
  const el = (tag, props = {}) => {
    const created = node(tag, props);
    if (tag === 'canvas') Object.assign(created, { width: 0, height: 0, getContext: () => ({ fillRect: noop, set fillStyle(_) {} }) });
    return created;
  };
  const pdf = {
    numPages: 3,
    getPage: async pg => {
      if (failing.has(pg)) throw new Error('Invalid PDF structure');
      return {
        getViewport: ({ scale }) => ({ width: 100 * scale, height: 75 * scale }),
        render: () => ({ promise: Promise.resolve(), cancel: noop })
      };
    }
  };
  const run = loadScripts(SCRIPTS, {
    AbortController, AbortSignal, Promise,
    console: { ...console, warn: (...args) => warnings.push(args.join(' ')) },
    IntersectionObserver: FakeObserver,
    el,
    document: {
      createElementNS: (_, tag) => node(tag),
      getElementById: () => ({ children: [{ cloneNode: () => node('path') }] })
    },
    previewRenderToken: 0,
    previewWrap: { classList: fakeClassList(['hidden']) },
    previewTitle: { textContent: '' },
    previewHint: { textContent: '' },
    thumbGrid: { children: [], replaceChildren(...nodes) { this.children = nodes; } },
    isRunning: true, currentRun: null, pageResults: new Map(),
    selectedPages: [1, 2, 3],
    pdf
  });
  const thumb = pg => run('thumbGrid.children').find(item => item.dataset.page === String(pg));
  return { run, warnings, observers, failing, thumb };
}

test('a thumbnail that cannot be drawn gets the failed mark instead of staying blank', async () => {
  const { run, warnings, observers, failing, thumb } = thumbnailHarness();
  failing.add(2);
  run('renderPreview()');
  observers[0].showAll();
  await tick();

  assert.equal(warnings.length, 1);
  assert.equal(thumb(2).dataset.mark, 'failed');
  assert.equal(thumb(2).attributes['aria-label'], 'Show page 2, could not be drawn');
  // The same pen mark the app uses for failed pages.
  assert.equal(thumb(2).querySelector('.pen-mark').attributes.class, 'pen-mark mark-failed');
  for (const pg of [1, 3]) {
    assert.equal(thumb(pg).dataset.mark ?? '', '');
    assert.equal(thumb(pg).querySelector('.pen-mark'), null);
  }

  // Later updates of the marks keep it.
  run('refreshPageMarks()');
  assert.equal(thumb(2).dataset.mark, 'failed');
  assert.equal(thumb(2).children.filter(child => child.attributes.class?.includes('pen-mark')).length, 1);
});

test('what the run says about a page wins over a thumbnail that could not be drawn', async () => {
  const { run, observers, failing, thumb } = thumbnailHarness();
  failing.add(1);
  run('renderPreview()');
  observers[0].showAll();
  await tick();
  assert.equal(thumb(1).dataset.mark, 'failed');

  run('pageResults.set(1, { pg: 1, status: "declined" })');
  run('refreshPageMarks()');
  assert.equal(thumb(1).dataset.mark, 'declined');
  assert.equal(thumb(1).attributes['aria-label'], 'Show page 1, declined');
  assert.equal(thumb(1).querySelector('.pen-mark').attributes.class, 'pen-mark mark-declined');

  // The run's own failure reads as a failed page, not as a drawing problem.
  run('pageResults.set(1, { pg: 1, status: "failed" })');
  run('refreshPageMarks()');
  assert.equal(thumb(1).dataset.mark, 'failed');
  assert.equal(thumb(1).attributes['aria-label'], 'Show page 1, failed');
});

test('a thumbnail cancelled by a redraw is not marked, and a redraw tries again', async () => {
  const { run, observers, failing, thumb, warnings } = thumbnailHarness();
  failing.add(3);
  run('renderPreview()');
  observers[0].showAll();
  // The grid is redrawn before page 3 has failed: that failure is old news.
  run('renderPreview()');
  await tick();
  assert.equal(thumb(3).dataset.mark ?? '', '');
  assert.deepEqual(warnings, []);

  // In the new grid the page draws fine, so it has no mark.
  failing.delete(3);
  observers[1].showAll();
  await tick();
  assert.equal(thumb(3).dataset.mark ?? '', '');
  assert.equal(thumb(3).querySelector('.pen-mark'), null);
});

test('a file that cannot be read shows an error instead of failing silently', async () => {
  const { run, events } = loadingHarness();
  run('showError = message => { __events.push(`error ${message}`); }');
  run('fileInput.value = "C:\\\\fakepath\\\\gone.pdf"');
  const opened = [];
  run('(open => { pdfjsLib.getDocument = () => { open(); return { promise: new Promise(() => {}), destroy: () => Promise.resolve() }; }; })')(() => opened.push('opened'));
  const file = { name: 'gone.pdf', type: 'application/pdf', size: 4, arrayBuffer: () => Promise.reject(new Error('The requested file could not be read.')) };

  await run('loadFile')(file);
  const errors = [...run('__events')].filter(step => step.startsWith('error'));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /This file could not be read/);
  assert.match(errors[0], /The requested file could not be read\./);
  // Nothing was opened, and the same file can be picked again.
  assert.deepEqual(opened, []);
  assert.equal(run('fileInput.value'), '');
  assert.deepEqual(events, []);
});

test('an older file that fails to read late shows no error over the newer PDF', async () => {
  const { run, events } = loadingHarness();
  run('showError = message => { __events.push(`error ${message}`); }');
  const docs = { 2: fakeDoc('small', events, { numPages: 2 }) };
  run('(open => { pdfjsLib.getDocument = ({ data }) => ({ promise: Promise.resolve(open(data.length)), destroy: () => Promise.resolve() }); })')(size => docs[size]);
  const reading = { big: deferred(), small: deferred() };
  const file = name => ({ name: `${name}.pdf`, type: 'application/pdf', size: 4, arrayBuffer: () => reading[name].promise });

  const first = run('loadFile')(file('big'));
  const second = run('loadFile')(file('small'));
  reading.small.resolve(new ArrayBuffer(2));
  await second;
  reading.big.reject(new Error('The requested file could not be read.'));
  await first;
  await tick();
  assert.equal(run('pdf.name'), 'small');
  assert.equal(run('fileName.textContent'), 'small.pdf');
  assert.deepEqual([...run('__events')].filter(step => step.startsWith('error')), []);
});
