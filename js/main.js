const { gsap, ScrollTrigger, Lenis } = window;
const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];

/* ---------- language (Arabic first, English optional) ---------- */
let lang = 'ar';
try { lang = localStorage.getItem('olc-lang') || 'ar'; } catch (e) { /* storage unavailable */ }
if (lang === 'en') {
  root.lang = 'en'; root.dir = 'ltr';
  $$('[data-en]').forEach(el => { el.textContent = el.dataset.en; });
  document.title = 'OLC — We develop logistics, to lead the future';
  $('#langBtn').textContent = 'ع';
  $('#burger').setAttribute('aria-label', 'Menu');
}
$('#langBtn').addEventListener('click', () => {
  try { localStorage.setItem('olc-lang', lang === 'en' ? 'ar' : 'en'); } catch (e) { /* ignore */ }
  location.reload();
});
$('#yr').textContent = new Date().getFullYear();

/* ---------- 3D world ---------- */
let world = null;
window.__olc = () => world?.stats();
try {
  const { createWorld } = await import('./scene.js');
  world = createWorld($('#world'), { reduced });
} catch (err) {
  console.warn('WebGL unavailable, using static backdrop', err);
  root.classList.add('no-webgl');
}

/* ---------- nav ---------- */
const nav = $('#nav'), burger = $('#burger'), links = $('#navLinks');
const closeMenu = () => { links.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); };
burger.addEventListener('click', () => {
  const open = links.classList.toggle('is-open');
  burger.setAttribute('aria-expanded', String(open));
});

/* ---------- smooth scroll ---------- */
let lenis = null;
if (!reduced && Lenis) {
  lenis = new Lenis({ duration: 1.15, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(t => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
$$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const target = $(a.getAttribute('href'));
  if (!target) return;
  e.preventDefault(); closeMenu();
  if (lenis) lenis.scrollTo(target, { offset: 0, duration: 1.6 });
  else target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
}));

gsap.registerPlugin(ScrollTrigger);

/* ---------- nav state, rail, active link ---------- */
const railFill = $('#railFill'), railNum = $('#railNum');
let lastY = 0;
ScrollTrigger.create({
  start: 0, end: 'max',
  onUpdate(self) {
    const y = self.scroll();
    nav.classList.toggle('is-solid', y > 40);
    nav.classList.toggle('is-hidden', y > lastY && y > 600 && !links.classList.contains('is-open'));
    lastY = y;
    railFill.style.transform = `scaleY(${self.progress})`;
  },
});
$$('[data-rail]').forEach(sec => ScrollTrigger.create({
  trigger: sec, start: 'top 55%', end: 'bottom 55%',
  onToggle(self) {
    if (!self.isActive) return;
    railNum.textContent = sec.dataset.rail;
    $$('a', links).forEach(a => a.classList.toggle('is-on', a.getAttribute('href') === '#' + sec.id));
  },
}));

/* ---------- pinned platform section ---------- */
const feats = $$('.feat');
let activeFeat = 0;
const setFeat = i => {
  if (i === activeFeat) return;
  activeFeat = i;
  feats.forEach((f, k) => f.classList.toggle('is-active', k === i));
};
const techST = ScrollTrigger.create({
  trigger: '#tech', start: 'top top', end: 'bottom bottom',
  onUpdate: self => setFeat(Math.min(3, Math.floor(self.progress * 4))),
});
feats.forEach((f, i) => $('.feat__head', f).addEventListener('click', () => {
  const y = techST.start + (techST.end - techST.start) * ((i + .5) / 4);
  if (lenis) lenis.scrollTo(y, { duration: 1.2 }); else scrollTo(0, y);
}));
// live-looking HUD numbers
if (!reduced) setInterval(() => {
  $('#hudA').textContent = String(6 + Math.floor(Math.random() * 4)).padStart(2, '0');
  $('#hudB').textContent = 72 + Math.floor(Math.random() * 9) + '%';
}, 2200);

/* ---------- ROI bars ---------- */
const runBars = instant => $$('.bar').forEach((bar, i) => {
  const d = instant ? 0 : 1.6, delay = instant ? 0 : i * .18;
  gsap.to(bar, { '--w': +bar.dataset.w, duration: d, delay, ease: 'power3.out' });
  [['.n1', 'from'], ['.n2', 'to']].forEach(([sel, key]) => {
    const el = $(sel, bar); if (!el) return;
    const o = { v: 0 };
    gsap.to(o, { v: +bar.dataset[key], duration: d, delay, ease: 'power2.out', onUpdate: () => { el.textContent = Math.round(o.v); } });
  });
});

/* ---------- motion ---------- */
function splitWords(el) {
  const walk = node => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.append(' '); return; }
          // whole words only — splitting Arabic into letters would break the joining
          const w = document.createElement('span'); w.className = 'w';
          const wi = document.createElement('span'); wi.className = 'wi'; wi.textContent = part;
          w.append(wi); frag.append(w);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) walk(n);
    });
  };
  walk(el);
  return $$('.wi', el);
}

function motion() {
  $$('.split').forEach(el => {
    if (el.closest('.hero')) return;
    const words = splitWords(el);
    gsap.from(words, {
      yPercent: 115, duration: 1, ease: 'power4.out', stagger: .045,
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  });

  ScrollTrigger.batch('.reveal', {
    start: 'top 90%', once: true,
    onEnter: els => gsap.to(els, { autoAlpha: 1, y: 0, scale: 1, duration: 1.1, ease: 'power3.out', stagger: .12, overwrite: true }),
  });
  gsap.set('.reveal', { autoAlpha: 0, y: 50, scale: .97 });

  $$('.sec__no').forEach(el => gsap.from(el, {
    autoAlpha: 0, x: root.dir === 'rtl' ? 40 : -40, duration: .9, ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 90%', once: true },
  }));
  $$('.awards li, .chips li, .values li, .svc__col li, .tags li, .modes li').forEach(el => gsap.from(el, {
    autoAlpha: 0, y: 24, duration: .8, ease: 'power3.out',
    delay: ([...el.parentNode.children].indexOf(el)) * .09,
    scrollTrigger: { trigger: el.parentNode, start: 'top 86%', once: true },
  }));
  $$('.vcard__no').forEach(el => gsap.fromTo(el, { yPercent: 40 }, {
    yPercent: -20, ease: 'none',
    scrollTrigger: { trigger: el.parentNode, start: 'top bottom', end: 'bottom top', scrub: true },
  }));

  // platform panel arrives as the camera lands in the yard
  gsap.from('.tech__panel > *, .hud > *', {
    autoAlpha: 0, y: 40, duration: 1, ease: 'power3.out', stagger: .1,
    scrollTrigger: { trigger: '#tech', start: 'top 45%', once: true },
  });

  ScrollTrigger.create({ trigger: '#bars', start: 'top 80%', once: true, onEnter: () => runBars(false) });

  // hero recedes while leaving (wrappers only — the intro animates the children)
  gsap.to('.hero__inner', {
    yPercent: -14, scale: 1.1, autoAlpha: 0, ease: 'none',
    scrollTrigger: { trigger: '#hero', start: 'top top', end: '70% top', scrub: true },
  });
  gsap.to('.hero__meta, .scrollcue', {
    autoAlpha: 0, ease: 'none',
    scrollTrigger: { trigger: '#hero', start: 'top top', end: '30% top', scrub: true },
  });
}

const introEl = $('#intro'), vid = $('#introVid');
let heroWords = null;

function heroIn() {
  heroWords ??= splitWords($('.hero__tag'));
  world?.pause(false);
  world?.intro();
  return gsap.timeline({ defaults: { ease: 'power4.out' } })
    .to(introEl, { clipPath: 'circle(0% at 50% 46%)', duration: 1.25, ease: 'power3.inOut' }, 0)
    .to('.intro__stage', { scale: .82, duration: 1.25, ease: 'power3.inOut' }, 0)
    .set(introEl, { display: 'none' })
    .fromTo('.hero__mark .ch', { yPercent: 40, autoAlpha: 0, scale: 1.25 }, { yPercent: 0, autoAlpha: 1, scale: 1, duration: 1.5, stagger: .09 }, .35)
    .fromTo('.hero__eyebrow, .hero__sub', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: .9, stagger: .1 }, .8)
    .fromTo(heroWords, { yPercent: 115 }, { yPercent: 0, duration: 1, stagger: .07 }, .95)
    .fromTo('.hero__cta > *, .hero__meta > div, .scrollcue > *', { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: .9, stagger: .07 }, 1.15)
    .fromTo('.nav', { yPercent: -120 }, { yPercent: 0, duration: 1, clearProps: 'transform' }, .8)
    .add(() => { lenis?.start(); ScrollTrigger.refresh(); world?.measure(); }, 1);
}

const FRAMES = 80, SEQ_FPS = 12 * 1.1;

// Fallback for phones that refuse video autoplay (Low Power Mode, data saver, in-app browsers):
// the same film as an image sequence, which needs no autoplay permission.
function playSequence(onDone, isDone) {
  const cv = $('#introSeq'), g = cv.getContext('2d');
  const imgs = Array.from({ length: FRAMES }, (_, i) => {
    const im = new Image(); im.decoding = 'async';
    im.src = `media/seq/f${String(i).padStart(3, '0')}.webp`;
    return im;
  });
  const ready = i => imgs[i].complete && imgs[i].naturalWidth > 0;
  vid.hidden = true; cv.hidden = false;
  let t0 = 0, shown = -1;
  const step = now => {
    if (isDone()) return;
    // hold on the first frame until a short run is buffered, then never wait again
    if (!t0) { if (ready(0)) g.drawImage(imgs[0], 0, 0, 800, 450); if (!imgs.slice(0, 12).every((_, i) => ready(i))) return requestAnimationFrame(step); t0 = now; }
    let f = Math.min(FRAMES - 1, Math.floor((now - t0) / 1000 * SEQ_FPS));
    while (f > shown && !ready(f)) f--;
    if (f > shown) { g.drawImage(imgs[f], 0, 0, 800, 450); shown = f; }
    gsap.set('#introBar', { scaleX: Math.min(1, (now - t0) / 1000 * SEQ_FPS / FRAMES) });
    if ((now - t0) / 1000 * SEQ_FPS >= FRAMES + 4) return onDone();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// plays the truck → logo film on every load, then irises into the live hero
function playIntro() {
  let done = false, guard = 0, watch = 0, seq = false;
  const finish = () => {
    if (done) return; done = true;
    clearTimeout(guard); clearTimeout(watch); vid.pause();
    heroIn();
  };
  const fallback = () => { if (done || seq) return; seq = true; clearTimeout(watch); vid.pause(); playSequence(finish, () => done); };
  lenis?.stop();
  scrollTo(0, 0);
  gsap.set('.hero__mark .ch, .hero__eyebrow, .hero__sub, .hero__cta > *, .hero__meta > div, .scrollcue > *', { autoAlpha: 0 });
  $('#introSkip').onclick = finish;

  world?.pause(true); // give the decoder the whole GPU while the film runs
  gsap.fromTo('.intro__cap, .intro__skip', { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: .8, delay: .4, stagger: .15 });
  vid.ontimeupdate = () => { if (vid.duration && !seq) gsap.to('#introBar', { scaleX: vid.currentTime / vid.duration, duration: .3, ease: 'none', overwrite: true }); };
  vid.onended = () => { if (!seq) setTimeout(finish, 350); };
  vid.onerror = fallback;
  vid.muted = true; vid.defaultMuted = true; vid.playsInline = true;
  vid.playbackRate = 1.1;
  const p = vid.play();
  if (p?.catch) p.catch(fallback);
  watch = setTimeout(() => { if (vid.paused || vid.currentTime < .05) fallback(); }, 1600); // stalled or silently blocked
  guard = setTimeout(finish, 20000);
}

if (reduced) {
  runBars(true);
} else {
  root.classList.add('js');
  motion();
  playIntro();
}

const remeasure = () => { ScrollTrigger.refresh(); world?.measure(); };
ScrollTrigger.addEventListener('refresh', () => world?.measure());
document.fonts?.ready.then(remeasure);
addEventListener('load', remeasure);
