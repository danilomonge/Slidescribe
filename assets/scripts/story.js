// ── The worked example ───────────────────────────────────────────
// Scrolling annotates one slide and then turns the notes into the finished
// page. Every element with data-t="step,from,to" appears during that part of
// its step. Without JavaScript or with reduced motion the section stays as the
// annotated slide followed by the finished page.
// The scene is drawn on a 1000 by 800 board. What the stage frames at the end of each step: x, y, width, height.
const STORY_VIEWS = {
  wide: [[168, 118, 678, 400], [0, 24, 840, 490], [0, 150, 1000, 430], [0, 180, 1000, 450], [200, -10, 600, 820]],
  narrow: [[180, 130, 654, 376], [0, 0, 576, 470], [450, 160, 552, 410], [172, 200, 646, 440], [246, 30, 508, 480]]
};
const STORY_SLIDE = { from: [190, 140, 0.66], to: [260, 78, 0.5] };

function initStory() {
  const section = $('story');
  const stage = $('storyStage'), world = $('storyWorld'), page = $('storyPage');
  const slide = $('exSlide'), notes = $('storyNotes');
  const steps = [...section.querySelectorAll('.story-steps > li')];
  const timed = [...section.querySelectorAll('[data-t]')].map(node => {
    const [step, from, to] = node.dataset.t.split(',').map(Number);
    return { node, step, from, to, kind: node.localName === 'path' ? 'stroke' : node.closest('#storyNotes') ? 'hand' : 'print', to2: node.dataset.to?.split(' ').map(Number), last: -1 };
  });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 899px)');
  let frame = 0;
  let live = false;

  const between = (a, b, t) => a + (b - a) * t;
  const part = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));
  const ease = t => t * t * (3 - 2 * t);

  function draw() {
    frame = 0;
    if (!live) return;
    const vh = window.innerHeight;
    const box = section.getBoundingClientRect();
    if (box.bottom < -vh || box.top > vh * 2) return;

    const progress = steps.map((li, idx) => {
      const rect = li.getBoundingClientRect();
      if (idx === 0) return 1;
      const start = vh * 0.72;
      const end = rect.height - vh * (idx === steps.length - 1 ? 0.9 : 0.3);
      return part(start - rect.top, 0, Math.max(end, vh * 0.4));
    });

    // Camera.
    const views = narrow.matches ? STORY_VIEWS.narrow : STORY_VIEWS.wide;
    let view = views[0];
    progress.forEach((value, idx) => {
      if (!idx) return;
      const t = ease(part(value, 0, idx === 4 ? 0.4 : 0.2));
      view = view.map((v, i) => between(v, views[idx][i], t));
    });
    if (narrow.matches) view[1] += 262 * ease(part(progress[4], 0.55, 0.9));
    const width = stage.clientWidth, height = stage.clientHeight;
    const scale = Math.min(width / view[2], height / view[3], 1.6);
    const x = width / 2 - (view[0] + view[2] / 2) * scale;
    const y = height / 2 - (view[1] + view[3] / 2) * scale;
    world.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`;

    // From annotated slide to finished page.
    const turn = progress[4];
    const move = ease(part(turn, 0.06, 0.42));
    const [sx, sy, sk] = STORY_SLIDE.from.map((v, i) => between(v, STORY_SLIDE.to[i], move));
    slide.setAttribute('transform', `translate(${sx.toFixed(1)} ${sy.toFixed(1)}) scale(${sk.toFixed(4)})`);
    page.style.transform = `translateY(${((1 - ease(part(turn, 0, 0.36))) * 860).toFixed(1)}px)`;
    page.style.visibility = turn > 0 ? 'visible' : 'hidden';

    for (const item of timed) {
      const t = part(progress[item.step], item.from, item.to);
      if (item.kind === 'stroke') {
        const left = part(turn, 0.04, 0.2);
        const key = t - left;
        if (key === item.last) continue;
        item.last = key;
        item.node.style.strokeDashoffset = String(1 - t);
        item.node.style.opacity = t ? String(1 - left) : '0';
      } else if (item.kind === 'hand') {
        const fly = ease(part(turn, 0.1, 0.5));
        const key = t - fly;
        if (key === item.last) continue;
        item.last = key;
        item.node.style.clipPath = t < 1 ? `inset(-20% ${((1 - t) * 100).toFixed(1)}% -20% -5%)` : 'none';
        item.node.style.opacity = t ? String(1 - part(fly, 0.05, 0.55)) : '0';
        const [dx, dy] = item.to2 || [0, 0];
        item.node.style.transform = `translate(${(dx * fly).toFixed(1)}px, ${(dy * fly).toFixed(1)}px)`;
      } else if (t !== item.last) {
        item.last = t;
        item.node.style.opacity = String(t);
      }
    }
  }

  const request = () => { if (!frame) frame = requestAnimationFrame(draw); };

  function setMode() {
    live = !reduced.matches;
    section.classList.toggle('is-live', live);
    if (live) { request(); return; }
    slide.setAttribute('transform', `translate(${STORY_SLIDE.from[0]} ${STORY_SLIDE.from[1]}) scale(${STORY_SLIDE.from[2]})`);
    for (const node of [world, page, ...timed.map(item => item.node)]) {
      for (const name of ['transform', 'visibility', 'opacity', 'clip-path', 'stroke-dashoffset']) node.style.removeProperty(name);
    }
    timed.forEach(item => { item.last = -1; });
  }

  reduced.addEventListener('change', setMode);
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request, { passive: true });
  setMode();
}
