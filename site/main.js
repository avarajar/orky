const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode or storage off: the choice just isn't remembered
  }
}

// Theme: saved choice, else the system setting (the inline script in <head> applies it before paint).
const themeBtn = document.querySelector('[data-theme-toggle]');

function applyTheme(theme) {
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#DDDDE1' : '#0E0E0F';
}

function toggleTheme() {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  store('forge-theme', next);
  applyTheme(next);
  slots.forEach(retheme);
}

applyTheme(root.dataset.theme);
themeBtn.addEventListener('click', toggleTheme);
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
    e.preventDefault();
    toggleTheme();
  }
});

// The start field: say what a link is, as the console does
const card = document.querySelector('[data-start-card]');
const input = document.querySelector('[data-task]');
const label = document.querySelector('[data-type-label]');
const msg = document.querySelector('[data-type-msg]');

function detect(value) {
  const v = value.trim();
  if (!v) return { type: 'task', msg: 'Paste a link or say what you need.' };
  const pr = v.match(/github\.com\/[^/]+\/([^/]+)\/pull\/\d+/);
  if (pr) return { type: 'review', msg: `A pull request. Orky starts a review of it on ${pr[1]}.` };
  if (/linear\.app/.test(v)) return { type: 'task', msg: 'A Linear issue. The agent reads it and starts in its own worktree.' };
  if (/notion\.(so|site)/.test(v)) return { type: 'task', msg: 'A Notion page. The agent reads it and starts in its own worktree.' };
  return { type: 'task', msg: 'A new task on your last project, in its own worktree.' };
}

function renderDetection() {
  const d = detect(input.value);
  card.dataset.type = d.type;
  label.textContent = d.type === 'review' ? 'Review' : 'Dev';
  msg.textContent = d.msg;
}

input.addEventListener('input', renderDetection);
document.querySelectorAll('[data-try]').forEach((btn) => {
  btn.addEventListener('click', () => {
    input.value = btn.dataset.try;
    renderDetection();
  });
});
renderDetection();

// Copy buttons copy the sibling <code>.
document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const code = btn.parentElement.querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent.trim());
    } catch {
      return;
    }
    btn.textContent = 'Copied';
    clearTimeout(btn._reset);
    btn._reset = setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
  });
});

// Videos: files and step lists come from videos/manifest.json; a slot it doesn't list keeps its placeholder frame.
const slots = [...document.querySelectorAll('[data-video]')].map((el) => ({
  el,
  id: el.dataset.video,
  autoplay: el.hasAttribute('data-autoplay'),
  video: el.querySelector('video'),
  toggle: el.querySelector('[data-video-toggle]'),
  stepsEl: document.querySelector(`[data-video-steps="${el.dataset.video}"]`),
  meta: null,
  loaded: false,
  failed: false,
  inView: false,
  userPaused: false,
  buttons: [],
  current: -1,
  running: false,
}));
const slotOf = new Map(slots.map((s) => [s.el, s]));

const fileOf = (s) => `videos/${s.id}-${root.dataset.theme}`;

// the recordings exist in both themes: change file, keep the moment
function retheme(s) {
  if (!s.loaded || s.failed) return;
  const t = s.video.currentTime;
  const playing = !s.video.paused;
  s.video.poster = `${fileOf(s)}.jpg`;
  s.video.src = `${fileOf(s)}.mp4`;
  s.video.addEventListener('loadedmetadata', () => {
    s.video.currentTime = t;
    if (playing) play(s);
  }, { once: true });
}

function markReady(s) {
  s.el.classList.add('is-ready');
}

function loadSlot(s) {
  if (s.loaded) return;
  s.loaded = true;
  const base = fileOf(s);
  const poster = new Image();
  poster.onload = () => { s.video.poster = poster.src; markReady(s); };
  poster.src = `${base}.jpg`;
  s.video.src = `${base}.mp4`;
  s.video.addEventListener('error', () => failSlot(s));
  s.video.addEventListener('loadeddata', () => markReady(s), { once: true });
  s.video.preload = s.autoplay ? 'auto' : 'metadata';
  s.video.load();
}

function failSlot(s) {
  s.failed = true;
  s.el.classList.add('is-missing');
  if (s.toggle) s.toggle.hidden = true;
}

function play(s) {
  if (s.failed) return;
  loadSlot(s);
  const p = s.video.play();
  if (p) p.catch(() => {});
}

function pause(s) {
  if (!s.video.paused) s.video.pause();
}

function wantsAutoplay(s) {
  return !reduced && !s.userPaused && s.inView && !document.hidden;
}

function syncToggle(s) {
  if (!s.toggle) return;
  const playing = !s.video.paused;
  s.toggle.classList.toggle('is-playing', playing);
  s.toggle.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
}

function togglePlay(s) {
  s.userPaused = !s.video.paused;
  if (s.userPaused) pause(s);
  else play(s);
}

function seek(s, t) {
  loadSlot(s);
  s.userPaused = false;
  const go = () => {
    s.video.currentTime = t;
    play(s);
  };
  if (s.video.readyState >= 1) go();
  else s.video.addEventListener('loadedmetadata', go, { once: true });
  highlight(s, t);
}

function highlight(s, t) {
  const steps = s.meta?.steps;
  if (!steps?.length) return;
  let i = 0;
  while (i + 1 < steps.length && steps[i + 1].start <= t + 0.05) i++;
  const end = steps[i + 1]?.start ?? s.meta.duration ?? s.video.duration;
  const span = end - steps[i].start;
  const p = span > 0 ? Math.min(1, Math.max(0, (t - steps[i].start) / span)) : 0;
  if (i !== s.current) {
    s.buttons[s.current]?.removeAttribute('aria-current');
    s.buttons[i].setAttribute('aria-current', 'step');
    s.current = i;
  }
  s.buttons[i].style.setProperty('--p', p.toFixed(3));
}

function renderSteps(s) {
  const steps = s.meta?.steps;
  if (!s.stepsEl || !steps?.length) return;
  s.stepsEl.replaceChildren(...steps.map((step) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'step-btn';
    btn.innerHTML = '<span class="step-bar" aria-hidden="true"><i></i></span><span class="step-label"></span>';
    btn.querySelector('.step-label').textContent = step.label;
    btn.addEventListener('click', () => seek(s, step.start));
    li.append(btn);
    return li;
  }));
  s.buttons = [...s.stepsEl.querySelectorAll('.step-btn')];
  s.current = -1;
  s.stepsEl.hidden = false;
  highlight(s, 0);
}

function track(s) {
  const tick = () => highlight(s, s.video.currentTime);
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    // one loop per video: a play while a callback is still pending doesn't start a second
    const loop = () => {
      tick();
      if (s.video.paused) s.running = false;
      else s.video.requestVideoFrameCallback(loop);
    };
    s.video.addEventListener('play', () => {
      if (s.running) return;
      s.running = true;
      s.video.requestVideoFrameCallback(loop);
    });
  } else {
    s.video.addEventListener('timeupdate', tick);
  }
  s.video.addEventListener('seeked', tick);
}

function setupSlot(s) {
  s.video.muted = true;
  s.video.loop = !reduced;
  if (s.meta?.width && s.meta?.height) s.el.style.setProperty('--ar', `${s.meta.width} / ${s.meta.height}`);
  renderSteps(s);
  track(s);
  s.video.addEventListener('play', () => syncToggle(s));
  s.video.addEventListener('pause', () => syncToggle(s));
  s.toggle?.addEventListener('click', () => togglePlay(s));
  s.video.addEventListener('click', () => togglePlay(s));
  if (s.toggle) s.toggle.hidden = false;
  syncToggle(s);
}

// the first poster shows before the manifest arrives
slots.filter((s) => s.autoplay).forEach((s) => { s.video.poster = `${fileOf(s)}.jpg`; });

async function readManifest() {
  try {
    const r = await fetch('videos/manifest.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const data = await r.json();
    return data && typeof data.videos === 'object' ? data.videos : null;
  } catch {
    return null;
  }
}

readManifest().then((videos) => {
  if (!videos) return;
  const listed = slots.filter((s) => videos[s.id]);
  listed.forEach((s) => {
    s.meta = videos[s.id];
    setupSlot(s);
    if (s.autoplay) loadSlot(s);
  });
  if (!('IntersectionObserver' in window)) {
    listed.forEach(loadSlot);
    return;
  }
  const near = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      loadSlot(slotOf.get(e.target));
      near.unobserve(e.target);
    });
  }, { rootMargin: '600px 0px' });
  const half = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const s = slotOf.get(e.target);
      s.inView = s.autoplay ? e.isIntersecting : e.intersectionRatio >= 0.5;
      if (wantsAutoplay(s)) play(s);
      else if (!s.inView) pause(s);
    });
  }, { threshold: [0, 0.5] });
  listed.forEach((s) => {
    near.observe(s.el);
    half.observe(s.el);
  });
  document.addEventListener('visibilitychange', () => {
    listed.forEach((s) => {
      if (document.hidden) pause(s);
      else if (wantsAutoplay(s)) play(s);
    });
  });
});

// Real star count; the counters stay hidden when it can't be read or is zero.
fetch('https://api.github.com/repos/avarajar/orky')
  .then((r) => (r.ok ? r.json() : null))
  .then((repo) => {
    const n = repo?.stargazers_count;
    if (!n) return;
    const text = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
    document.querySelectorAll('[data-stars]').forEach((el) => {
      el.querySelector('[data-stars-n]').textContent = text;
      el.hidden = false;
    });
  })
  .catch(() => {});
