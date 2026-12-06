import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = readFileSync(new URL('../../assets/scripts/core.js', import.meta.url), 'utf8');
for (const format of ['docx', 'pdf']) {
  test(`${format}: finishing an earlier export does not reuse it for a new document`, async () => {
    let finishFirstExport;
    const firstExport = new Promise(resolve => { finishFirstExport = resolve; });
    const button = () => ({ disabled: false, querySelector: () => ({ textContent: 'Download' }) });
    const build = (_results, fileName) => fileName === 'first.pdf' ? firstExport : 'second blob';
    const downloads = [];
    const context = createContext({
      dlBtn: button(), pdfBtn: button(),
      currentRun: { fileName: 'first.pdf', pages: [1] }, pageResults: new Map([[1, { pg: 1 }]]),
      documentTitle: name => name.replace(/\.pdf$/, ''),
      activeBlob: null, activePdfBlob: null, buildDocx: build, buildPdf: build,
      downloadBlob: (blob, name) => downloads.push({ blob, name }),
      removeGeneratedPreview() {}, doneWrap: { classList: { toggle() {} } },
    });
    runInContext(source, context);
    const download = `downloadExport('${format}')`;
    const pending = runInContext(download, context);
    runInContext('showResults(false); currentRun = { fileName: "second.pdf", pages: [1] }; activeBlob = null; activePdfBlob = null;', context);
    finishFirstExport('first blob');
    await pending;
    await runInContext(download, context);
    assert.deepEqual(downloads, [
      { blob: 'first blob', name: `first explained.${format}` },
      { blob: 'second blob', name: `second explained.${format}` },
    ]);
  });
}
