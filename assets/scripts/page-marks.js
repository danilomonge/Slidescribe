// ── Pen marks on the page thumbnails ─────────────────────────────
// Each page carries the mark of how it went. The shapes are the <symbol>s at
// the top of index.html, shared with the key at the end of the page.
const PAGE_MARKS = {
  active: 'being explained',
  waiting: 'waiting',
  done: 'explained',
  truncated: 'cut short',
  declined: 'declined',
  failed: 'failed'
};

function pageMark(pg) {
  const log = currentRun?.logs?.find(item => item.pg === pg)?.type;
  // While a page is being retried, that matters more than its last result.
  if (log === 'active') return isRunning ? 'active' : 'waiting';
  if (log === 'waiting') return 'waiting';
  const status = pageResults.get(pg)?.status;
  if (status) return status === 'ok' ? 'done' : status;
  return log === 'error' ? 'failed' : '';
}

function drawMark(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 60');
  svg.setAttribute('class', `pen-mark mark-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const path of document.getElementById(`mark-${name}`).children) {
    const copy = path.cloneNode();
    copy.setAttribute('pathLength', '1');
    svg.append(copy);
  }
  return svg;
}

function refreshPageMarks() {
  for (const thumb of thumbGrid.children) {
    const pg = Number(thumb.dataset.page);
    const runMark = pageMark(pg);
    // A thumbnail PDF.js could not draw would otherwise stay blank, so it
    // carries the failed mark until the run has something to say about it.
    const unreadable = !runMark && thumb.dataset.drawFailed === 'true';
    const mark = unreadable ? 'failed' : runMark;
    const label = unreadable ? 'could not be drawn' : (PAGE_MARKS[mark] || '');
    if ((thumb.dataset.mark || '') === mark && (thumb.dataset.markLabel || '') === label) continue;
    thumb.dataset.mark = mark;
    thumb.dataset.markLabel = label;
    thumb.setAttribute('aria-label', `Show page ${pg}${label ? `, ${label}` : ''}`);
    thumb.querySelector('.pen-mark')?.remove();
    if (mark) thumb.append(drawMark(mark));
  }
}

// ── Stage ────────────────────────────────────────────────────────
// The layout follows the run: empty, loaded, running, paused, error,
// cancelled or done. CSS reads it from <body data-stage>.
function refreshStage() {
  let stage = pdf ? 'loaded' : 'empty';
  if (isRunning) stage = 'running';
  else if (currentRun) stage = currentRun.status === 'running' ? 'paused' : currentRun.status;
  const previous = document.body.dataset.stage;
  if (stage === previous) return;
  document.body.dataset.stage = stage;
  setup.open = stage !== 'done';
}
