// The PDF reader and the exporters come from CDNs that a network or an ad
// blocker may refuse. The page must start and say what is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts } from './load-scripts.mjs';

function load(globals = {}) {
  const run = loadScripts(['assets/scripts/config.js', 'assets/scripts/state.js', 'assets/scripts/core.js'], {
    document: { getElementById: () => null }, ...globals
  });
  run('globalThis.errors = []; showError = message => { errors.push(message); }; closePageModal = () => {};');
  return run;
}

test('without the PDF reader the scripts load and opening a PDF says what is missing', async () => {
  const run = load();
  assert.equal(await run('loadPdfSource(new ArrayBuffer(4), { name: "a.pdf", size: 4 }, { fresh: true })'), false);
  assert.equal(run('errors.length'), 1);
  assert.match(run('errors[0]'), /PDF reader could not be loaded from cdnjs\.cloudflare\.com/);
});

test('with the PDF reader its worker is set and nothing is reported missing', () => {
  const run = load({ pdfjsLib: { GlobalWorkerOptions: {} } });
  assert.match(run('pdfjsLib.GlobalWorkerOptions.workerSrc'), /pdf\.worker\.min\.js$/);
  assert.equal(run('missingPdfReader()'), '');
});

test('without an export library the failed download names it and frees the button', async () => {
  const button = () => ({ disabled: false, querySelector: () => ({ textContent: 'Download' }) });
  const run = load({
    console: { ...console, error: () => {} },
    document: { getElementById: id => (id === 'dlBtn' || id === 'pdfBtn' ? button() : null) }
  });
  run('orderedResults = () => [{ pg: 1 }]; documentTitle = name => name; currentRun = { fileName: "a.pdf" };');
  run('buildDocx = async () => { throw new Error("docx is not defined"); }; buildPdf = async () => { throw new Error("no jspdf"); };');
  await run('downloadExport("docx")');
  await run('downloadExport("pdf")');
  assert.match(run('errors[0]'), /Word exporter could not be loaded from cdn\.jsdelivr\.net/);
  assert.match(run('errors[1]'), /PDF exporter could not be loaded from cdnjs\.cloudflare\.com/);
  assert.equal(run('dlBtn.disabled || pdfBtn.disabled'), false);
});
