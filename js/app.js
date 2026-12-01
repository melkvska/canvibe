/**
 * CanVibe – js/app.js
 * -----------------------------------------------------------------------------
 * Vanilla ES module that runs the whole single page application:
 *   1. Utilities & tiny reactive store
 *   2. Theme switcher (localStorage + system preference)
 *   3. Hash router for #home, #catalog(/:drinkId), #about, #contact
 *   4. Async data loading (fetch + async/await) with skeletons & error states
 *   5. Catalog: multi-parameter filtering, live search, sorting, 3D selection
 *   6. Home: Swiper featured carousel synced with the hero 3D can
 *   7. Vibe Match quiz modal (3 steps + results)
 *   8. Suggest-a-flavor form with strict RegEx validation & phone mask
 *   9. Lazy 3D stages (js/can3d.js is imported on demand, with a static fallback)
 * -----------------------------------------------------------------------------
 */

/* ===========================================================================
 * 1. Utilities
 * ======================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const debounce = (fn, ms) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
};

/**
 * Re-renders Lucide icons for new <i data-lucide> placeholders.
 * Calls are batched into one pass per animation frame, because createIcons() scans the whole document.
 */
let iconFrame = 0;
const refreshIcons = () => {
  if (iconFrame) return;
  iconFrame = requestAnimationFrame(() => {
    iconFrame = 0;
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  });
};

/** Loads a classic <script> from a CDN once; resolves when ready, rejects on error or timeout. */
const scriptCache = new Map();
function loadScript(src, timeoutMs = 10000) {
  if (!scriptCache.has(src)) {
    scriptCache.set(
      src,
      new Promise((resolve, reject) => {
        const el = document.createElement('script');
        const timer = setTimeout(() => reject(new Error(`Timed out loading ${src}`)), timeoutMs);
        el.src = src;
        el.async = true;
        el.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        el.onerror = () => {
          clearTimeout(timer);
          reject(new Error(`Could not load ${src}`));
        };
        document.head.appendChild(el);
      })
    );
  }
  return scriptCache.get(src);
}

/** Runs callback once when the element comes within `margin` of the viewport. */
function whenNear(el, callback, margin = '400px 0px') {
  if (!el) return;
  if (!('IntersectionObserver' in window)) return callback();
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      callback();
    }
  }, { rootMargin: margin });
  io.observe(el);
}

const SWIPER_SRC = 'https://cdn.jsdelivr.net/npm/swiper@11.2.10/swiper-bundle.min.js';

const hexToRgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const hexToRgba = (hex, a) => `rgba(${hexToRgb(hex).join(', ')}, ${a})`;

const rgbToHex = (rgb) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');

/** WCAG relative luminance of a hex color (0 = black, 1 = white). */
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * Darkens (light theme) or lightens (dark theme) a brand color in small steps until it
 * reaches the WCAG AA contrast ratio for normal text against the given background.
 */
function readableOn(hex, bgHex, target = 4.8) {
  const towards = luminance(bgHex) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  const base = hexToRgb(hex);
  let color = hex;
  for (let t = 0; t <= 1 && contrastRatio(color, bgHex) < target; t += 0.04) {
    color = rgbToHex(base.map((c, i) => c + (towards[i] - c) * t));
  }
  return color;
}

/** Solid color of `hex` at `alpha` opacity painted over `bgHex` (what the eye actually sees). */
const blend = (hex, alpha, bgHex) => {
  const fg = hexToRgb(hex);
  const bg = hexToRgb(bgHex);
  return rgbToHex(fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)));
};

const CARD_LIGHT = '#ffffff';
const CARD_DARK = '#13131f';

/** Light-theme and dark-theme text colors for a brand color on plain cards. */
const themedColors = (hex) => ({ light: readableOn(hex, CARD_LIGHT), dark: readableOn(hex, CARD_DARK) });

/**
 * Inline CSS variables consumed by the .flavor-chip / .themed-text classes in src/input.css.
 * Chip text is checked against the tinted chip background, not just the card behind it.
 */
const chipVars = (hex) => {
  const bgLight = blend(hex, 0.12, CARD_LIGHT);
  const bgDark = blend(hex, 0.16, CARD_DARK);
  return `--chip-light:${readableOn(hex, bgLight, 5)};--chip-dark:${readableOn(hex, bgDark, 5)};--chip-bg-light:${bgLight};--chip-bg-dark:${bgDark}`;
};
const textVars = (hex) => {
  const c = themedColors(hex);
  return `--t-light:${c.light};--t-dark:${c.dark}`;
};

/** Glow color of a drink: its primary color, or its accent when the primary is near-white. */
const glowColor = (drink) => (luminance(drink.colors.primary) > 0.75 ? drink.colors.accent : drink.colors.primary);

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.remove('opacity-0', 'translate-y-4');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('opacity-0', 'translate-y-4'), 2800);
}

/** Minimal observable store: set() merges a patch and notifies subscribers. */
function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      listeners.forEach((fn) => fn(state));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}

/* ===========================================================================
 * Static app config
 * ======================================================================== */
const PROFILES = {
  sweet: { label: 'Sweet', color: '#ff4f8b', science: 'Sugars and sweeteners activate the T1R2/T1R3 sweet receptors. Sweetness rounds out acidity and makes fruit taste riper.', tip: 'Great as a treat or a party pick.' },
  sour: { label: 'Sour', color: '#a855f7', science: 'Acids such as citric and malic acid release hydrogen ions that our sour-sensing channels detect. Sour reads as "electric" and mouth-watering.', tip: 'Wakes up the palate fast.' },
  tart: { label: 'Tart', color: '#22c55e', science: 'Tartness is sourness balanced with low sweetness and a dry finish, like green apple, kiwi or lime peel.', tip: 'Refreshing and less sugary-tasting.' },
  tropical: { label: 'Tropical', color: '#f59e0b', science: 'Esters and lactones in mango, passion fruit and pineapple create the juicy, perfumed aromas we call tropical.', tip: 'Big, sunny, summer flavors.' },
  citrus: { label: 'Citrus', color: '#eab308', science: 'Limonene and citral give citrus its zesty top note. Carbonation amplifies that zing by adding carbonic acid.', tip: 'Crisp, clean and bright.' },
  creamy: { label: 'Creamy', color: '#c08457', science: 'Vanilla, dairy and coffee notes coat the tongue and lower perceived acidity, giving a smooth, round body.', tip: 'Dessert-like and mellow.' },
  berry: { label: 'Berry', color: '#e11d48', science: 'Berry aromas come from compounds like furaneol and raspberry ketone, often paired with a gentle tart edge.', tip: 'Fruity with a jammy depth.' }
};

const ROUTES = {
  home: { title: 'CanVibe | Flavor-First Energy Drink Finder & 3D Digital Shelf', description: 'Find your energy drink by flavor. Filter original flavor profiles, spin a live 3D can and match your mood with the Vibe Match quiz.' },
  catalog: { title: 'Flavor Finder & 3D Catalog | CanVibe', description: 'Filter energy drinks by flavor profile, sugar, carbonation and caffeine. Preview every can in interactive 3D and find where to buy in Ukraine.' },
  about: { title: 'About & Flavor Science | CanVibe', description: 'How CanVibe categorizes energy drink flavors: sweetness scale, caffeine levels, carbonation and the science of taste.' },
  contact: { title: 'Suggest a Flavor | CanVibe', description: 'Send your flavor idea or feedback to CanVibe. Tell us the energy drink flavor the shelf is missing.' }
};

const DEFAULT_FILTERS = { profiles: [], sugar: 'all', carbonation: 'all', caffeine: [], search: '', sort: 'rating' };

const store = createStore({
  status: 'idle', // idle | loading | ready | error
  error: null,
  drinks: [],
  retailers: [],
  meta: null,
  filters: { ...DEFAULT_FILTERS },
  activeId: null,
  quiz: null, // { ids: [], scores: {id: percent}, summary: string }
  view: 'home'
});

/* 3D stages are created lazily: hero after first paint, catalog on first visit. */
const stages = { hero: null, catalog: null };

/* ===========================================================================
 * 2. Theme switcher
 * ======================================================================== */
const THEME_KEY = 'canvibe:theme';

function applyTheme(theme) {
  const dark = theme === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  const btn = $('#theme-toggle');
  btn.setAttribute('aria-pressed', String(dark));
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
}

function initTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const stored = localStorage.getItem(THEME_KEY);
  applyTheme(stored || (media.matches ? 'dark' : 'light'));

  $('#theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });

  // Follow the OS setting live until the user makes an explicit choice
  media.addEventListener('change', (e) => {
    if (!localStorage.getItem(THEME_KEY)) applyTheme(e.matches ? 'dark' : 'light');
  });
}

/* ===========================================================================
 * 3. Hash router
 * ======================================================================== */
function parseHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [view, param] = raw.split('/');
  return { view: ROUTES[view] ? view : 'home', param: param || null };
}

let firstRoute = true;

function handleRoute() {
  const { view, param } = parseHash();

  $$('.view').forEach((section) => {
    section.hidden = section.dataset.view !== view;
  });

  $$('.nav-link').forEach((link) => {
    const active = link.dataset.nav === view;
    link.classList.toggle('bg-slate-900', active);
    link.classList.toggle('text-white', active);
    link.classList.toggle('dark:bg-white', active);
    link.classList.toggle('dark:!text-ink-900', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  // SEO: keep title & description in sync with the view
  document.title = ROUTES[view].title;
  $('meta[name="description"]').setAttribute('content', ROUTES[view].description);

  closeMobileMenu();
  store.set({ view });

  // The catalog banner is lazy so the home page never downloads it; once the catalog is on screen it is the LCP image
  const banner = $('#catalog-banner');
  if (view === 'catalog' && banner && banner.loading === 'lazy') {
    banner.fetchPriority = 'high';
    banner.loading = 'eager';
  }

  // Render only the 3D stage that is on screen (create it on first visit)
  ensureStage(view === 'home' ? 'hero' : view === 'catalog' ? 'catalog' : null);
  if (stages.hero) stages.hero.setEnabled(view === 'home');
  if (stages.catalog) stages.catalog.setEnabled(view === 'catalog');

  if (view === 'catalog' && param && store.get().drinks.some((d) => d.id === param)) {
    selectDrink(param, { updateUrl: false });
  }

  if (!firstRoute) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    const heading = $(`[data-view="${view}"] h1`);
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }
  firstRoute = false;
  if (typeof window.va === 'function') window.va('pageview', { path: `/${view}` });
}

/* Mobile menu */
function closeMobileMenu() {
  $('#mobile-nav').classList.add('hidden');
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
}

function initNav() {
  $('#menu-toggle').addEventListener('click', () => {
    const menu = $('#mobile-nav');
    const open = menu.classList.toggle('hidden') === false;
    $('#menu-toggle').setAttribute('aria-expanded', String(open));
  });
  window.addEventListener('hashchange', handleRoute);

  // "Skip to content" must not change the route: move focus to the current view's heading instead
  $('a[href="#main"]').addEventListener('click', (e) => {
    e.preventDefault();
    const heading = $(`[data-view="${store.get().view}"] h1`);
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  });
}

/* ===========================================================================
 * 4. Data loading
 * ======================================================================== */
async function loadData() {
  store.set({ status: 'loading', error: null });
  renderSkeletons();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch('data.json', { signal: controller.signal, cache: 'no-cache' });
    if (!response.ok) throw new Error(`Server responded with ${response.status}`);
    const json = await response.json();
    if (!Array.isArray(json.drinks) || json.drinks.length === 0) throw new Error('No drinks found in data.json');
    store.set({ status: 'ready', drinks: json.drinks, retailers: json.retailers || [], meta: json.meta || null });
  } catch (err) {
    const message = err.name === 'AbortError' ? 'The request timed out.' : err.message;
    console.warn('[CanVibe] Could not load data.json:', message);
    store.set({ status: 'error', error: message });
  } finally {
    clearTimeout(timeout);
  }
}

/* ===========================================================================
 * 5. Rendering helpers
 * ======================================================================== */

/** Bespoke inline SVG can illustration in the drink's colors. */
let svgUid = 0;
function canSvg(drink, cls = 'h-28 w-auto') {
  const { primary, secondary, accent, text } = drink.colors;
  // Gradient ids must be unique per instance: the same drink can appear in several views at once
  const id = `g-${drink.id}-${++svgUid}`;
  return `
  <svg class="${cls} drop-shadow-xl" viewBox="0 0 80 160" aria-hidden="true">
    <defs>
      <linearGradient id="${id}" x1="0" x2="1">
        <stop offset="0" stop-color="${primary}" stop-opacity=".75"/>
        <stop offset=".45" stop-color="${primary}"/>
        <stop offset=".55" stop-color="#ffffff" stop-opacity=".55"/>
        <stop offset=".62" stop-color="${primary}"/>
        <stop offset="1" stop-color="${primary}" stop-opacity=".7"/>
      </linearGradient>
      <linearGradient id="${id}-rim" x1="0" x2="1">
        <stop offset="0" stop-color="#8a94a3"/><stop offset=".5" stop-color="#f1f5f9"/><stop offset="1" stop-color="#8a94a3"/>
      </linearGradient>
    </defs>
    <rect x="8" y="14" width="64" height="136" rx="10" fill="url(#${id})"/>
    <path d="M8 104 C 28 92, 52 120, 72 100 L72 118 C 52 138, 28 108, 8 122Z" fill="${secondary}" opacity=".85"/>
    <path d="M8 126 C 28 114, 52 140, 72 122" stroke="${accent}" stroke-width="3" fill="none"/>
    <path d="M24 46l16 32 16-32" stroke="${accent}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>
    <rect x="12" y="4" width="56" height="14" rx="5" fill="url(#${id}-rim)"/>
    <rect x="10" y="146" width="60" height="8" rx="4" fill="url(#${id}-rim)"/>
    <text x="40" y="92" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="11" fill="${text}">${escapeHtml(drink.name.split(' ')[0].toUpperCase())}</text>
    ${drink.sugarFree ? `<circle cx="60" cy="32" r="9" fill="${accent}"/><text x="60" y="35.5" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="9" fill="#0b0b14">0</text>` : ''}
  </svg>`;
}

function profileBadge(key, size = 'sm') {
  const p = PROFILES[key];
  if (!p) return '';
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm';
  return `<span class="flavor-chip inline-flex items-center gap-1 rounded-full font-semibold ${pad}" style="${chipVars(p.color)}">
    <svg class="h-3.5 w-3.5" aria-hidden="true"><use href="#badge-${key}"></use></svg>${p.label}</span>`;
}

function stars(rating) {
  return `<span class="inline-flex items-center gap-1 text-sm font-bold"><i data-lucide="star" class="h-4 w-4 fill-amber-400 text-amber-400"></i>${rating.toFixed(1)}</span>`;
}

function skeletonCard() {
  return `<div class="skeleton rounded-3xl border border-slate-200 bg-white p-5 dark:border-white/5 dark:bg-ink-800" aria-hidden="true">
    <div class="mx-auto h-28 w-16 rounded-xl bg-slate-200 dark:bg-white/10"></div>
    <div class="mt-5 h-5 w-2/3 rounded bg-slate-200 dark:bg-white/10"></div>
    <div class="mt-2 h-4 w-full rounded bg-slate-200 dark:bg-white/10"></div>
    <div class="mt-4 flex gap-2"><div class="h-6 w-16 rounded-full bg-slate-200 dark:bg-white/10"></div><div class="h-6 w-16 rounded-full bg-slate-200 dark:bg-white/10"></div></div>
  </div>`;
}

function renderSkeletons() {
  $('#drink-grid').innerHTML = Array.from({ length: 6 }, skeletonCard).join('');
  $('#featured-wrapper').innerHTML = Array.from({ length: 4 }, () => `<div class="swiper-slide !h-auto">${skeletonCard()}</div>`).join('');
  $('#results-count').textContent = 'Loading flavors…';
}

function errorBlock(message) {
  return `<div class="col-span-full rounded-3xl border border-red-300 bg-red-50 p-8 text-center dark:border-red-500/30 dark:bg-red-500/10" role="alert">
    <i data-lucide="triangle-alert" class="mx-auto h-10 w-10 text-red-500"></i>
    <h3 class="mt-3 text-lg font-bold">We could not stock the shelf</h3>
    <p class="mt-1 text-slate-600 dark:text-slate-300">${escapeHtml(/[.!?]$/.test(message) ? message : `${message}.`)} Make sure the site is served from a local or remote web server (not opened as a file).</p>
    <button type="button" data-retry class="mt-5 inline-flex items-center gap-2 rounded-full bg-ink-900 px-5 py-2.5 font-semibold text-white dark:bg-white dark:text-ink-900"><i data-lucide="refresh-cw" class="h-4 w-4"></i> Try again</button>
  </div>`;
}

/* ---------------- Catalog: filtering & sorting ---------------- */
function caffeineBucket(mg) {
  if (mg <= 120) return 'low';
  if (mg <= 150) return 'medium';
  return 'high';
}

function getVisibleDrinks(state) {
  const { drinks, filters, quiz } = state;
  const q = filters.search.trim().toLowerCase();
  let list = drinks.filter((d) => {
    if (quiz && !quiz.ids.includes(d.id)) return false;
    if (filters.profiles.length && !filters.profiles.some((p) => d.profiles.includes(p))) return false;
    if (filters.sugar === 'free' && !d.sugarFree) return false;
    if (filters.sugar === 'regular' && d.sugarFree) return false;
    if (filters.carbonation !== 'all' && d.carbonation !== filters.carbonation) return false;
    if (filters.caffeine.length && !filters.caffeine.includes(caffeineBucket(d.caffeineMg))) return false;
    if (q) {
      const haystack = [d.name, d.series, d.tagline, d.description, ...d.notes, ...d.profiles, d.sugarFree ? 'zero sugar sugar-free' : 'regular sugar', d.carbonation]
        .join(' ')
        .toLowerCase();
      if (!q.split(/\s+/).every((term) => haystack.includes(term))) return false;
    }
    return true;
  });

  const sorters = {
    match: (a, b) => (quiz ? quiz.scores[b.id] - quiz.scores[a.id] : 0),
    rating: (a, b) => b.rating - a.rating,
    'sweet-desc': (a, b) => b.sweetness - a.sweetness || b.rating - a.rating,
    'sweet-asc': (a, b) => a.sweetness - b.sweetness || b.rating - a.rating,
    'caffeine-desc': (a, b) => b.caffeineMg - a.caffeineMg || b.rating - a.rating,
    'caffeine-asc': (a, b) => a.caffeineMg - b.caffeineMg || b.rating - a.rating,
    name: (a, b) => a.name.localeCompare(b.name)
  };
  list = [...list].sort(sorters[filters.sort] || sorters.rating);
  return list;
}

function drinkCard(d, state) {
  const active = d.id === state.activeId;
  const match = state.quiz ? state.quiz.scores[d.id] : null;
  return `<article class="group relative flex flex-col rounded-3xl border-2 bg-white p-5 transition duration-300 hover:-translate-y-1 hover:shadow-card dark:bg-ink-800 ${active ? 'border-volt-400 shadow-glow' : 'border-transparent ring-1 ring-slate-200 dark:ring-white/5'}">
    <div class="relative grid h-36 place-items-center overflow-hidden rounded-2xl" style="background:radial-gradient(circle at 50% 60%, ${hexToRgba(glowColor(d), 0.35)}, transparent 70%)">
      ${canSvg(d, 'h-32 w-auto transition duration-500 group-hover:-rotate-6 group-hover:scale-105')}
      ${match ? `<span class="absolute right-2 top-2 rounded-full bg-volt-400 px-2.5 py-1 text-xs font-bold text-ink-900">${match}% match</span>` : ''}
    </div>
    <div class="mt-4 flex items-start justify-between gap-2">
      <h3 class="text-lg font-bold leading-tight">${escapeHtml(d.name)}</h3>
      ${stars(d.rating)}
    </div>
    <p class="mt-1 text-sm text-slate-600 dark:text-slate-400">${escapeHtml(d.tagline)}</p>
    <div class="mt-3 flex flex-wrap gap-1.5">${d.profiles.map((p) => profileBadge(p)).join('')}</div>
    <dl class="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
      <div class="rounded-xl bg-slate-100 py-2 dark:bg-white/5"><dt class="text-slate-600 dark:text-slate-400">Sugar</dt><dd class="font-bold">${d.sugarFree ? 'Zero' : 'Regular'}</dd></div>
      <div class="rounded-xl bg-slate-100 py-2 dark:bg-white/5"><dt class="text-slate-600 dark:text-slate-400">Fizz</dt><dd class="font-bold">${d.carbonation === 'still' ? 'Still' : 'Sparkling'}</dd></div>
      <div class="rounded-xl bg-slate-100 py-2 dark:bg-white/5"><dt class="text-slate-600 dark:text-slate-400">Caffeine</dt><dd class="font-bold">${d.caffeineMg} mg</dd></div>
    </dl>
    <button type="button" data-select="${d.id}" class="mt-4 inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition ${active ? 'bg-volt-400 text-ink-900' : 'bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-ink-900 dark:hover:bg-slate-200'}" aria-pressed="${active}">
      <i data-lucide="rotate-3d" class="h-4 w-4"></i> ${active ? 'On the 3D stage' : 'View in 3D'}
    </button>
  </article>`;
}

function renderGrid(state) {
  const grid = $('#drink-grid');
  if (state.status === 'loading') return;
  if (state.status === 'error') {
    grid.innerHTML = errorBlock(state.error);
    $('#results-count').textContent = '';
    refreshIcons();
    return;
  }
  const list = getVisibleDrinks(state);
  $('#results-count').textContent = `${list.length} of ${state.drinks.length} flavors`;
  grid.innerHTML = list.length
    ? list.map((d) => drinkCard(d, state)).join('')
    : `<div class="col-span-full rounded-3xl border border-dashed border-slate-300 p-10 text-center dark:border-white/10">
        <i data-lucide="glass-water" class="mx-auto h-10 w-10 text-slate-600 dark:text-slate-400"></i>
        <h3 class="mt-3 text-lg font-bold">No cans match that combo</h3>
        <p class="mt-1 text-slate-600 dark:text-slate-400">Try removing a filter or searching for something broader.</p>
        <button type="button" data-reset class="mt-5 inline-flex items-center gap-2 rounded-full bg-volt-400 px-5 py-2.5 font-semibold text-ink-900"><i data-lucide="filter-x" class="h-4 w-4"></i> Reset filters</button>
      </div>`;
  refreshIcons();
}

function meter(label, value, max, color, display) {
  const pct = Math.round((value / max) * 100);
  return `<div>
    <div class="flex justify-between text-sm"><span class="font-semibold">${label}</span><span class="tabular-nums text-slate-600 dark:text-slate-400">${display}</span></div>
    <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}">
      <div class="h-full rounded-full transition-all duration-700" style="width:${pct}%;background:${color}"></div>
    </div>
  </div>`;
}

function renderActivePanel(state) {
  const panel = $('#active-panel');
  if (state.status === 'error') {
    panel.innerHTML = `<p class="text-slate-600 dark:text-slate-400">The 3D stage is waiting for data.</p>`;
    return;
  }
  const d = state.drinks.find((x) => x.id === state.activeId);
  if (!d) return;
  const glow = glowColor(d);
  const query = encodeURIComponent(d.searchQuery);
  panel.innerHTML = `
    <div class="animate-fade-up">
      <div class="flex flex-wrap items-center gap-2">
        <span class="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold uppercase tracking-wider dark:bg-white/5">${escapeHtml(d.series)}</span>
        ${d.sugarFree ? '<span class="rounded-full bg-volt-400 px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink-900">Zero sugar</span>' : '<span class="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">Real sugar</span>'}
        <span class="rounded-full bg-aqua-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-aqua-700 dark:text-aqua-400">${d.carbonation === 'still' ? 'Still' : 'Sparkling'}</span>
      </div>
      <h2 class="themed-text mt-4 font-display text-4xl uppercase leading-none tracking-wide sm:text-5xl" style="${textVars(glow)}">${escapeHtml(d.name)}</h2>
      <p class="mt-2 text-lg font-semibold">${escapeHtml(d.tagline)}</p>
      <p class="mt-2 text-slate-600 dark:text-slate-400">${escapeHtml(d.description)}</p>
      <div class="mt-4 flex flex-wrap gap-1.5">${d.profiles.map((p) => profileBadge(p, 'md')).join('')}</div>
      <p class="mt-3 text-sm text-slate-600 dark:text-slate-400"><span class="font-semibold text-slate-700 dark:text-slate-200">Notes:</span> ${d.notes.map(escapeHtml).join(' · ')}</p>
      <div class="mt-5 space-y-3">
        ${meter('Sweetness', d.sweetness, 10, glow, `${d.sweetness}/10`)}
        ${meter('Caffeine', d.caffeineMg, 200, '#00e5ff', `${d.caffeineMg} mg`)}
      </div>
      <div class="mt-4 flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">${stars(d.rating)}<span>${d.calories} kcal / 500 ml</span></div>
    </div>
    <div class="mt-6 border-t border-slate-200 pt-5 dark:border-white/5">
      <div class="flex items-baseline justify-between">
        <h3 class="flex items-center gap-2 font-bold"><i data-lucide="store" class="h-5 w-5"></i> Where to buy</h3>
        <p class="text-sm"><span class="text-slate-600 dark:text-slate-400">Est. price</span> <strong class="text-lg tabular-nums">${d.price.min}–${d.price.max} ₴</strong></p>
      </div>
      <div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
        ${state.retailers
          .map(
            (r) => `<a href="${escapeHtml(r.url.replace('{query}', query))}" target="_blank" rel="noopener noreferrer"
              class="themed-text inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-current px-4 py-3 text-sm font-bold transition hover:-translate-y-0.5"
              style="${textVars(r.color)}" data-retailer="${escapeHtml(r.id)}">
              <i data-lucide="shopping-cart" class="h-4 w-4"></i>${escapeHtml(r.name)}<i data-lucide="external-link" class="h-3.5 w-3.5 opacity-60"></i>
              <span class="sr-only">(opens in a new tab)</span></a>`
          )
          .join('')}
      </div>
      <p class="mt-2 text-xs text-slate-600 dark:text-slate-400">Opens a search for similar 0.5 L flavors. Prices are estimates and may vary by store.</p>
    </div>`;
  refreshIcons();
}

function renderProfileChips(state) {
  $('#profile-filters').innerHTML = Object.entries(PROFILES)
    .map(([key, p]) => {
      const on = state.filters.profiles.includes(key);
      return `<button type="button" data-profile="${key}" aria-pressed="${on}"
        class="flavor-chip inline-flex min-h-[36px] items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition"
        style="${chipVars(p.color)};border-color:${hexToRgba(p.color, on ? 1 : 0.4)}">
        <svg class="h-4 w-4" aria-hidden="true"><use href="#badge-${key}"></use></svg>${p.label}</button>`;
    })
    .join('');
}

function syncFilterControls(state) {
  const f = state.filters;
  $$('input[name="sugar"]').forEach((el) => (el.checked = el.value === f.sugar));
  $$('input[name="carbonation"]').forEach((el) => (el.checked = el.value === f.carbonation));
  $$('input[name="caffeine"]').forEach((el) => (el.checked = f.caffeine.includes(el.value)));
  if ($('#search-input').value !== f.search) $('#search-input').value = f.search;

  // The "Best match" sort option only exists while quiz results are applied
  const sort = $('#sort-select');
  let matchOpt = sort.querySelector('option[value="match"]');
  if (state.quiz && !matchOpt) {
    matchOpt = new Option('Best Vibe Match', 'match');
    sort.prepend(matchOpt);
  } else if (!state.quiz && matchOpt) {
    matchOpt.remove();
  }
  sort.value = f.sort;

  const count = f.profiles.length + (f.sugar !== 'all') + (f.carbonation !== 'all') + f.caffeine.length;
  $('#active-filter-count').textContent = count ? String(count) : '';

  const banner = $('#quiz-banner');
  if (state.quiz) {
    banner.classList.remove('hidden');
    banner.classList.add('flex');
    banner.innerHTML = `<p class="flex items-center gap-2 text-sm font-semibold"><i data-lucide="wand-sparkles" class="h-4 w-4 flex-none text-lime-700 dark:text-volt-400"></i>
      Vibe Match: your top ${state.quiz.ids.length} cans for ${escapeHtml(state.quiz.summary)}.</p>
      <button type="button" data-clear-quiz class="flex-none rounded-full bg-ink-900 px-4 py-1.5 text-xs font-bold text-white dark:bg-white dark:text-ink-900">Show all</button>`;
  } else {
    banner.classList.add('hidden');
    banner.classList.remove('flex');
  }
}

function updateFilters(patch) {
  store.set({ filters: { ...store.get().filters, ...patch } });
}

function initCatalogControls() {
  $('#profile-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-profile]');
    if (!btn) return;
    const key = btn.dataset.profile;
    const current = store.get().filters.profiles;
    updateFilters({ profiles: current.includes(key) ? current.filter((p) => p !== key) : [...current, key] });
  });

  $('#filters-panel').addEventListener('change', (e) => {
    const { name, value } = e.target;
    if (name === 'sugar' || name === 'carbonation') updateFilters({ [name]: value });
    if (name === 'caffeine') {
      updateFilters({ caffeine: $$('input[name="caffeine"]:checked').map((el) => el.value) });
    }
  });

  const onSearch = debounce((value) => updateFilters({ search: value }), 160);
  $('#search-input').addEventListener('input', (e) => onSearch(e.target.value));
  $('#sort-select').addEventListener('change', (e) => updateFilters({ sort: e.target.value }));

  const reset = () => store.set({ filters: { ...DEFAULT_FILTERS }, quiz: null });
  $('#reset-filters').addEventListener('click', reset);

  $('#filters-toggle').addEventListener('click', () => {
    const panel = $('#filters-panel');
    const open = panel.classList.toggle('hidden') === false;
    $('#filters-toggle').setAttribute('aria-expanded', String(open));
    $('#filters-chevron').classList.toggle('rotate-90', open);
  });

  // Delegated actions inside dynamic content
  document.addEventListener('click', (e) => {
    const select = e.target.closest('[data-select]');
    if (select) selectDrink(select.dataset.select, { scroll: true });
    if (e.target.closest('[data-reset]')) reset();
    if (e.target.closest('[data-retry]')) loadData();
    if (e.target.closest('[data-clear-quiz]')) {
      store.set({ quiz: null, filters: { ...store.get().filters, sort: 'rating' } });
    }
  });
}

/** Loads a drink onto the catalog stage and highlights it. */
function selectDrink(id, { scroll = false, updateUrl = true } = {}) {
  const state = store.get();
  const drink = state.drinks.find((d) => d.id === id);
  if (!drink) return;
  if (state.activeId !== id) store.set({ activeId: id });
  if (stages.catalog) stages.catalog.setDrink(drink, { glow: glowColor(drink) });
  else $('#catalog-glow').style.backgroundColor = glowColor(drink);
  if (updateUrl && state.view === 'catalog') history.replaceState(null, '', `#catalog/${id}`);
  if (scroll && window.innerWidth < 1024) {
    $('#stage-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/* ---------------- Home: featured carousel + hero can ---------------- */
let featuredSwiper = null;

function renderFeatured(state) {
  const wrapper = $('#featured-wrapper');
  if (state.status === 'error') {
    wrapper.innerHTML = `<div class="swiper-slide">${errorBlock(state.error)}</div>`;
    refreshIcons();
    return;
  }
  const featured = [...state.drinks].sort((a, b) => b.rating - a.rating).slice(0, 8);
  wrapper.innerHTML = featured
    .map(
      (d) => `<div class="swiper-slide !h-auto">
      <a href="./#catalog/${d.id}" class="group flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white transition hover:-translate-y-1 hover:shadow-card dark:border-white/5 dark:bg-ink-800" data-featured="${d.id}">
        <div class="grid h-52 place-items-center" style="background:linear-gradient(160deg, ${hexToRgba(d.colors.primary, 0.9)}, ${hexToRgba(d.colors.secondary, 0.8)})">
          ${canSvg(d, 'h-44 w-auto transition duration-500 group-hover:rotate-6 group-hover:scale-110')}
        </div>
        <div class="flex flex-1 flex-col p-5">
          <div class="flex items-start justify-between gap-2"><h3 class="text-lg font-bold">${escapeHtml(d.name)}</h3>${stars(d.rating)}</div>
          <p class="mt-1 flex-1 text-sm text-slate-600 dark:text-slate-400">${escapeHtml(d.tagline)}</p>
          <div class="mt-3 flex flex-wrap gap-1.5">${d.profiles.slice(0, 2).map((p) => profileBadge(p)).join('')}</div>
          <span class="mt-4 inline-flex items-center gap-1 text-sm font-bold text-lime-700 dark:text-volt-400">View in 3D <i data-lucide="arrow-right" class="h-4 w-4 transition group-hover:translate-x-1"></i></span>
        </div>
      </a>
    </div>`
    )
    .join('');
  refreshIcons();

  // Swiper.js is downloaded only when the carousel is about to scroll into view
  whenNear($('.featured-swiper'), () => {
    loadScript(SWIPER_SRC)
      .then(() => initFeaturedSwiper(featured))
      .catch((err) => {
        // Offline or blocked CDN: fall back to a native, swipeable scroll row
        console.warn('[CanVibe] Carousel library unavailable:', err.message);
        $('.featured-swiper').classList.add('swiper-fallback');
        $$('.featured-prev, .featured-next').forEach((btn) => btn.classList.add('hidden'));
      });
  });
}

function initFeaturedSwiper(featured) {
  if (featuredSwiper) featuredSwiper.destroy(true, true);
  featuredSwiper = new window.Swiper('.featured-swiper', {
    slidesPerView: 1.15,
    spaceBetween: 16,
    rewind: true,
    grabCursor: true,
    watchSlidesProgress: true,
    keyboard: { enabled: true, onlyInViewport: true },
    a11y: { enabled: true, prevSlideMessage: 'Previous drink', nextSlideMessage: 'Next drink' },
    autoplay: { delay: 5000, disableOnInteraction: false, pauseOnMouseEnter: true },
    pagination: { el: '.featured-swiper .swiper-pagination', clickable: true },
    navigation: { prevEl: '.featured-prev', nextEl: '.featured-next' },
    breakpoints: {
      640: { slidesPerView: 2.2, spaceBetween: 18 },
      1024: { slidesPerView: 3.2, spaceBetween: 20 },
      1280: { slidesPerView: 4, spaceBetween: 24 }
    },
    on: {
      // Keep the hero 3D can in sync with the carousel
      slideChange(swiper) {
        const d = featured[swiper.realIndex];
        if (d) setHeroDrink(d);
      }
    }
  });
}

let heroDrinkId = null;

function setHeroDrink(drink) {
  heroDrinkId = drink.id;
  $('#hero-name').textContent = drink.name;
  $('#hero-dot').style.background = glowColor(drink);
  if (stages.hero) stages.hero.setDrink(drink, { glow: glowColor(drink) });
  else $('#hero-glow').style.backgroundColor = glowColor(drink);
}

/* ---------------- About: flavor science grid ---------------- */
function renderScience(state) {
  $('#profile-science').innerHTML = Object.entries(PROFILES)
    .map(([key, p]) => {
      const count = state.drinks.filter((d) => d.profiles.includes(key)).length;
      return `<article class="rounded-3xl border border-slate-200 bg-white p-6 dark:border-white/5 dark:bg-ink-800">
        <div class="flex items-center justify-between">
          <span class="flavor-chip grid h-12 w-12 place-items-center rounded-2xl" style="${chipVars(p.color)}"><svg class="h-7 w-7" aria-hidden="true"><use href="#badge-${key}"></use></svg></span>
          <span class="text-xs font-semibold text-slate-600 dark:text-slate-400">${state.status === 'ready' ? `${count} drinks` : ''}</span>
        </div>
        <h3 class="themed-text mt-4 text-lg font-bold" style="${textVars(p.color)}">${p.label}</h3>
        <p class="mt-1 text-sm text-slate-600 dark:text-slate-400">${p.science}</p>
        <p class="mt-3 text-sm font-semibold">${p.tip}</p>
      </article>`;
    })
    .join('');
}

/* ===========================================================================
 * 7. Vibe Match quiz
 * ======================================================================== */
const QUIZ_STEPS = [
  {
    question: 'What is the vibe right now?',
    options: [
      { id: 'focus', icon: 'book-open', label: 'Deep focus', hint: 'Study, code, create', weights: { citrus: 2, tart: 1 }, caffeine: 'high', sweet: 'low' },
      { id: 'party', icon: 'party-popper', label: 'Party mode', hint: 'Loud, fun, social', weights: { tropical: 2, sweet: 2 }, fizz: 'sparkling' },
      { id: 'workout', icon: 'dumbbell', label: 'Workout', hint: 'Gym, run, ride', weights: { citrus: 1, tart: 2 }, sugar: 'free' },
      { id: 'chill', icon: 'headphones', label: 'Chill afternoon', hint: 'Slow and smooth', weights: { creamy: 2, berry: 1 }, caffeine: 'low', fizz: 'still' }
    ]
  },
  {
    question: 'Which flavor are you craving?',
    options: [
      { id: 'tropical', icon: 'palmtree', label: 'Tropical juice', hint: 'Mango, passion fruit', weights: { tropical: 4, sweet: 1 } },
      { id: 'citrus', icon: 'citrus', label: 'Citrus zing', hint: 'Lemon, orange, lime', weights: { citrus: 4, tart: 1 } },
      { id: 'berry', icon: 'cherry', label: 'Berry & sour', hint: 'Grape, cherry, candy', weights: { berry: 3, sour: 3 } },
      { id: 'creamy', icon: 'ice-cream-cone', label: 'Creamy dessert', hint: 'Vanilla, latte', weights: { creamy: 4, sweet: 1 } }
    ]
  },
  {
    question: 'How do you like your sugar & fizz?',
    options: [
      { id: 'zero', icon: 'leaf', label: 'Zero sugar, bubbly', hint: 'Light and crisp', weights: {}, sugar: 'free', fizz: 'sparkling' },
      { id: 'full', icon: 'candy', label: 'Full sugar, bubbly', hint: 'Classic and bold', weights: { sweet: 1 }, sugar: 'regular', fizz: 'sparkling' },
      { id: 'still', icon: 'coffee', label: 'Smooth & still', hint: 'No bubbles', weights: {}, fizz: 'still' },
      { id: 'any', icon: 'sparkles', label: 'Surprise me', hint: 'Anything goes', weights: {} }
    ]
  }
];

const quiz = { step: 0, answers: [], opener: null };

function scoreDrinks(answers, drinks) {
  const raw = drinks.map((d) => {
    let s = 0;
    answers.forEach((opt) => {
      Object.entries(opt.weights).forEach(([profile, w]) => {
        if (d.profiles.includes(profile)) s += w;
      });
      if (opt.sugar) s += (opt.sugar === 'free') === d.sugarFree ? 3 : -3;
      if (opt.fizz) s += opt.fizz === d.carbonation ? 3 : -2;
      if (opt.caffeine) s += caffeineBucket(d.caffeineMg) === opt.caffeine ? 2 : opt.caffeine === 'high' && d.caffeineMg >= 150 ? 1 : 0;
      if (opt.sweet === 'low') s += (10 - d.sweetness) / 3;
    });
    return { d, s: s + d.rating * 3 };
  });
  const max = Math.max(...raw.map((r) => r.s));
  const min = Math.min(...raw.map((r) => r.s));
  return raw
    .map((r) => ({ drink: r.d, percent: Math.round(62 + 37 * ((r.s - min) / (max - min || 1))) }))
    .sort((a, b) => b.percent - a.percent);
}

function renderQuiz() {
  const body = $('#quiz-body');
  const isResult = quiz.step >= QUIZ_STEPS.length;
  $('#quiz-progress').style.width = `${Math.min(((quiz.step + 1) / QUIZ_STEPS.length) * 100, 100)}%`;
  $('#quiz-step-label').textContent = isResult ? 'Your matches' : `Step ${quiz.step + 1} of ${QUIZ_STEPS.length}`;
  $('#quiz-back').disabled = quiz.step === 0;
  const next = $('#quiz-next');

  if (isResult) {
    const results = scoreDrinks(quiz.answers, store.get().drinks).slice(0, 3);
    body.innerHTML = `<p class="text-lg font-semibold">Your vibe: <span class="text-lime-700 dark:text-volt-400">${escapeHtml(quiz.answers.map((a) => a.label).join(' · '))}</span></p>
      <ol class="mt-4 space-y-3">${results
        .map(
          (r, i) => `<li class="flex items-center gap-4 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
          <span class="font-display text-2xl text-slate-600 dark:text-slate-400" aria-hidden="true">${i + 1}</span>
          ${canSvg(r.drink, 'h-16 w-auto')}
          <div class="flex-1"><p class="font-bold">${escapeHtml(r.drink.name)}</p><p class="text-sm text-slate-600 dark:text-slate-400">${escapeHtml(r.drink.tagline)}</p></div>
          <span class="rounded-full bg-volt-400 px-3 py-1 text-sm font-bold text-ink-900">${r.percent}%</span>
        </li>`
        )
        .join('')}</ol>`;
    next.disabled = false;
    next.innerHTML = 'Show my matches <i data-lucide="arrow-right" class="h-5 w-5"></i>';
    refreshIcons();
    return;
  }

  const step = QUIZ_STEPS[quiz.step];
  const chosen = quiz.answers[quiz.step];
  body.innerHTML = `<h3 class="text-xl font-bold" id="quiz-question">${step.question}</h3>
    <div class="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-labelledby="quiz-question">
      ${step.options
        .map((o) => {
          const on = chosen && chosen.id === o.id;
          return `<button type="button" role="radio" aria-checked="${on}" data-quiz-option="${o.id}"
            class="flex items-center gap-4 rounded-2xl border-2 p-4 text-left transition hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-aqua-500 ${on ? 'border-volt-400 bg-volt-400/10' : 'border-slate-200 dark:border-white/10'}">
            <span class="grid h-12 w-12 flex-none place-items-center rounded-xl ${on ? 'bg-volt-400 text-ink-900' : 'bg-slate-100 dark:bg-white/5'}"><i data-lucide="${o.icon}" class="h-6 w-6"></i></span>
            <span><span class="block font-bold">${o.label}</span><span class="block text-sm text-slate-600 dark:text-slate-400">${o.hint}</span></span>
          </button>`;
        })
        .join('')}
    </div>`;
  next.disabled = !chosen;
  next.innerHTML = `${quiz.step === QUIZ_STEPS.length - 1 ? 'See results' : 'Next'} <i data-lucide="arrow-right" class="h-5 w-5"></i>`;
  refreshIcons();
}

function openQuiz(opener) {
  if (store.get().status !== 'ready') {
    toast('Flavors are still loading, one sec…');
    return;
  }
  quiz.step = 0;
  quiz.answers = [];
  quiz.opener = opener || document.activeElement;
  const modal = $('#quiz-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  document.body.style.overflow = 'hidden';
  closeMobileMenu();
  renderQuiz();
  requestAnimationFrame(() => {
    const first = $('#quiz-body [data-quiz-option]');
    if (first) first.focus();
  });
}

function closeQuiz() {
  const modal = $('#quiz-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  document.body.style.overflow = '';
  if (quiz.opener && typeof quiz.opener.focus === 'function') quiz.opener.focus();
}

function finishQuiz() {
  const results = scoreDrinks(quiz.answers, store.get().drinks).slice(0, 4);
  const scores = Object.fromEntries(results.map((r) => [r.drink.id, r.percent]));
  store.set({
    quiz: { ids: results.map((r) => r.drink.id), scores, summary: quiz.answers.map((a) => a.label.toLowerCase()).join(', ') },
    filters: { ...DEFAULT_FILTERS, sort: 'match' }
  });
  closeQuiz();
  if (location.hash.startsWith('#catalog')) handleRoute();
  else location.hash = 'catalog';
  selectDrink(results[0].drink.id);
  toast(`Best match: ${results[0].drink.name}`);
}

function initQuiz() {
  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-open-quiz]');
    if (opener) openQuiz(opener);
    if (e.target.closest('[data-close-quiz]')) closeQuiz();
  });

  $('#quiz-body').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quiz-option]');
    if (!btn) return;
    const option = QUIZ_STEPS[quiz.step].options.find((o) => o.id === btn.dataset.quizOption);
    quiz.answers[quiz.step] = option;
    renderQuiz();
    const again = $(`#quiz-body [data-quiz-option="${option.id}"]`);
    if (again) again.focus();
  });

  $('#quiz-next').addEventListener('click', () => {
    if (quiz.step >= QUIZ_STEPS.length) return finishQuiz();
    if (!quiz.answers[quiz.step]) return;
    quiz.step += 1;
    renderQuiz();
  });

  $('#quiz-back').addEventListener('click', () => {
    if (quiz.step === 0) return;
    quiz.step -= 1;
    renderQuiz();
  });

  // Keyboard: Esc closes, Tab is trapped inside the dialog
  $('#quiz-modal').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closeQuiz();
    if (e.key !== 'Tab') return;
    const focusable = $$('#quiz-modal button:not([disabled]), #quiz-modal [href]').filter((el) => el.offsetParent !== null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}

/* ===========================================================================
 * 8. Suggest-a-flavor form: RegEx validation + phone mask
 * ======================================================================== */
const UA_MOBILE_CODES = '39|50|63|66|67|68|73|89|91|92|93|94|95|96|97|98|99';

const VALIDATORS = {
  // Two or more words of Unicode letters (Latin or Cyrillic), allowing hyphens/apostrophes inside words
  fullName: {
    required: true,
    pattern: /^(?=.{3,60}$)\p{L}+(?:['’-]\p{L}+)*(?:\s\p{L}+(?:['’-]\p{L}+)*)+$/u,
    error: 'Enter your first and last name using letters only (hyphens and apostrophes are fine).',
    success: 'Nice to meet you!'
  },
  // RFC-inspired email: no leading/trailing/double dots, valid domain labels, 2–24 letter TLD
  email: {
    required: true,
    pattern: /^(?=.{6,254}$)(?!\.)(?!.*\.\.)[A-Za-z0-9._%+-]{1,64}(?<!\.)@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/,
    error: 'Enter a valid email address, for example name@example.com.',
    success: 'Looks good.'
  },
  // Exact mask +380 (XX) XXX-XX-XX with a real Ukrainian mobile operator code
  phone: {
    required: true,
    pattern: new RegExp(`^\\+380 \\((?:${UA_MOBILE_CODES})\\) \\d{3}-\\d{2}-\\d{2}$`),
    error: 'Use the format +380 (XX) XXX-XX-XX with a Ukrainian mobile code such as 50, 67, 73 or 93.',
    success: 'Valid Ukrainian number.'
  },
  category: {
    required: true,
    pattern: /^(?:sweet|sour|tart|tropical|citrus|creamy|berry)$/,
    error: 'Choose your favorite flavor category.',
    success: 'Great pick.'
  },
  // Optional: 2–40 characters, starts with a letter or digit
  flavorName: {
    required: false,
    pattern: /^[\p{L}\d][\p{L}\d\s'’&-]{1,39}$/u,
    error: 'Use 2–40 letters, numbers, spaces, hyphens or "&".',
    success: 'Catchy name!'
  },
  // 20–500 characters, no script tags
  message: {
    required: true,
    pattern: /^(?![\s\S]*<\s*\/?\s*script)[\s\S]{20,500}$/i,
    error: 'Tell us a bit more: at least 20 characters (max 500), no HTML scripts.',
    success: 'Thanks for the detail!'
  }
};

const touched = new Set();

/** Validates one field, paints its state and returns whether it is valid. */
function validateField(name, { show = touched.has(name) } = {}) {
  const el = $(`#${name}`);
  const rule = VALIDATORS[name];
  const value = el.value.trim();
  const empty = value === '';
  const valid = empty ? !rule.required : rule.pattern.test(value);
  const wrap = $(`[data-field="${name}"]`);
  const msg = $(`#${name}-msg`);
  const icon = wrap.querySelector('.field-icon');

  el.classList.remove('field-valid', 'field-invalid');
  msg.className = 'field-msg mt-1.5 min-h-[1.25rem] text-sm';
  el.setAttribute('aria-invalid', String(show && !valid));

  if (!show || (empty && !rule.required)) {
    msg.textContent = '';
    if (icon) icon.innerHTML = '';
    return valid;
  }
  if (valid) {
    el.classList.add('field-valid');
    msg.classList.add('text-green-600', 'dark:text-green-400');
    msg.textContent = rule.success;
    if (icon) icon.innerHTML = '<i data-lucide="circle-check" class="h-5 w-5 text-green-500"></i>';
  } else {
    el.classList.add('field-invalid');
    msg.classList.add('text-red-600', 'dark:text-red-400');
    msg.textContent = empty ? 'This field is required.' : rule.error;
    if (icon) icon.innerHTML = '<i data-lucide="circle-alert" class="h-5 w-5 text-red-500"></i>';
  }
  refreshIcons();
  return valid;
}

function formIsValid() {
  return Object.keys(VALIDATORS).every((name) => {
    const el = $(`#${name}`);
    const rule = VALIDATORS[name];
    const value = el.value.trim();
    return value === '' ? !rule.required : rule.pattern.test(value);
  });
}

function updateSubmitState() {
  $('#submit-btn').disabled = !formIsValid();
}

/* ---- Phone mask: +380 (XX) XXX-XX-XX ---- */
const PHONE_PREFIX = '+380 (';

/** Extracts up to 9 national digits from any user input or paste. */
function extractNationalDigits(value) {
  let digits = value.replace(/\D/g, '');
  let consumed = 0;
  if (digits.startsWith('380')) {
    digits = digits.slice(3);
    consumed = 3;
  } else if (digits.startsWith('80') && digits.length > 10) {
    digits = digits.slice(2);
    consumed = 2;
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
    consumed += 1;
  }
  return { digits: digits.slice(0, 9), consumed };
}

function formatPhone(d) {
  if (!d) return PHONE_PREFIX;
  let out = PHONE_PREFIX + d.slice(0, 2);
  if (d.length > 2) out += ') ' + d.slice(2, 5);
  if (d.length > 5) out += '-' + d.slice(5, 7);
  if (d.length > 7) out += '-' + d.slice(7, 9);
  return out;
}

/** Caret index right after the n-th national digit of a formatted number. */
function caretAfterDigit(formatted, n) {
  if (n <= 0) return PHONE_PREFIX.length;
  let count = 0;
  for (let i = 4; i < formatted.length; i++) {
    if (/\d/.test(formatted[i])) count += 1;
    if (count === n) return i + 1;
  }
  return formatted.length;
}

function initPhoneMask() {
  const el = $('#phone');

  el.addEventListener('focus', () => {
    if (!el.value) el.value = PHONE_PREFIX;
    requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
  });

  el.addEventListener('blur', () => {
    if (!extractNationalDigits(el.value).digits) el.value = '';
  });

  // Backspace over a formatting character removes the digit before it
  el.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'deleteContentBackward') return;
    const pos = el.selectionStart;
    if (pos !== el.selectionEnd || pos === 0) return;
    if (/\d/.test(el.value[pos - 1]) && pos > 4) return;
    e.preventDefault();
    const digitsBefore = el.value.slice(0, pos).replace(/\D/g, '').length - 3;
    const { digits } = extractNationalDigits(el.value);
    if (digitsBefore <= 0) return;
    const next = digits.slice(0, digitsBefore - 1) + digits.slice(digitsBefore);
    el.value = formatPhone(next);
    const caret = caretAfterDigit(el.value, digitsBefore - 1);
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  el.addEventListener('input', () => {
    const pos = el.selectionStart ?? el.value.length;
    const { digits, consumed } = extractNationalDigits(el.value);
    const before = extractNationalDigits(el.value.slice(0, pos));
    const nBefore = Math.max(0, el.value.slice(0, pos).replace(/\D/g, '').length - Math.max(consumed, before.consumed));
    const formatted = formatPhone(digits);
    if (el.value !== formatted) {
      el.value = formatted;
      const caret = caretAfterDigit(formatted, Math.min(nBefore, digits.length));
      el.setSelectionRange(caret, caret);
    }
  });
}

function initContactForm() {
  const form = $('#contact-form');
  initPhoneMask();

  Object.keys(VALIDATORS).forEach((name) => {
    const el = $(`#${name}`);
    const evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      // Real-time feedback: start showing once the user has typed something meaningful
      if (name === 'phone' ? extractNationalDigits(el.value).digits.length >= 2 : el.value.trim().length >= 2 || el.tagName === 'SELECT') touched.add(name);
      validateField(name);
      updateSubmitState();
    });
    el.addEventListener('blur', () => {
      if (el.value.trim() || VALIDATORS[name].required) touched.add(name);
      validateField(name);
      updateSubmitState();
    });
  });

  $('#message').addEventListener('input', (e) => {
    $('#message-counter').textContent = `${e.target.value.length} / 500`;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    Object.keys(VALIDATORS).forEach((n) => touched.add(n));
    const results = Object.keys(VALIDATORS).map((n) => validateField(n, { show: true }));
    const status = $('#form-status');

    if (results.includes(false)) {
      status.textContent = 'Please fix the highlighted fields.';
      status.className = 'text-sm font-semibold text-red-600 dark:text-red-400';
      const firstInvalid = $('#contact-form [aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    if ($('#website').value) return; // honeypot caught a bot

    const btn = $('#submit-btn');
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Sending…';

    // No backend in this demo: simulate a network round-trip and keep a local copy
    await new Promise((resolve) => setTimeout(resolve, 900));
    const entry = Object.fromEntries(new FormData(form).entries());
    const firstName = entry.fullName.split(' ')[0];
    // Privacy by design: name, email and phone are validated but never stored or sent anywhere.
    // Only the anonymous flavor idea is kept locally so the demo can show a submission history.
    const idea = { category: entry.category, flavorName: entry.flavorName || null, submittedAt: new Date().toISOString() };
    try {
      const saved = JSON.parse(localStorage.getItem('canvibe:suggestions') || '[]');
      saved.push(idea);
      localStorage.setItem('canvibe:suggestions', JSON.stringify(saved.slice(-20)));
    } catch {
      /* storage full or disabled: the submission still succeeds for the user */
    }
    if (typeof window.va === 'function') window.va('event', { name: 'flavor_suggestion', category: idea.category });

    form.reset();
    touched.clear();
    Object.keys(VALIDATORS).forEach((n) => validateField(n, { show: false }));
    $('#message-counter').textContent = '0 / 500';
    btn.querySelector('span').textContent = 'Send suggestion';
    updateSubmitState();
    status.textContent = `Thanks, ${firstName}! Your flavor idea is in the queue.`;
    status.className = 'text-sm font-semibold text-green-600 dark:text-green-400';
    toast('Suggestion sent. Thank you!');
  });
}

/* ===========================================================================
 * 9. 3D stages (lazy)
 * ======================================================================== */
const STAGE_CONFIG = {
  hero: { container: '#hero-stage', glow: '#hero-glow', view: 'home', cameraZ: 8.6, droplets: 150 },
  catalog: { container: '#catalog-stage', glow: '#catalog-glow', view: 'catalog', cameraZ: 8.2, droplets: 190 }
};
const stageLoading = {};
let can3dModule = null;

/** Static SVG poster used while Three.js loads or when live 3D is unavailable. */
const posterHtml = (drink) => canSvg(drink, 'mx-auto h-52 w-auto sm:h-80');

function showPoster(name) {
  const cfg = STAGE_CONFIG[name];
  const state = store.get();
  const drink = name === 'hero' ? state.drinks.find((d) => d.id === heroDrinkId) : state.drinks.find((d) => d.id === state.activeId);
  const el = $(cfg.container);
  if (drink && !el.querySelector('canvas')) el.innerHTML = `<div class="poster-frame relative flex h-full w-full items-center justify-center px-6 pb-24 pt-6">${posterHtml(drink)}</div>`;
}

/**
 * Imports js/can3d.js (and Three.js from the CDN) only when a 3D stage is first needed.
 * The hero waits for the browser to be idle so the 3D engine never delays the first paint.
 */
function ensureStage(name) {
  if (!name || stages[name] || stageLoading[name]) return;
  const cfg = STAGE_CONFIG[name];
  const start = async () => {
    try {
      can3dModule = can3dModule || (await import('./can3d.js'));
      const stage = new can3dModule.CanStage($(cfg.container), {
        glowEl: $(cfg.glow),
        cameraZ: cfg.cameraZ,
        droplets: cfg.droplets,
        poster: posterHtml
      });
      stages[name] = stage;
      if (stage.failed && name === 'hero') $('#hero-drag-hint').classList.add('hidden');
      stage.setEnabled(store.get().view === cfg.view);
      const state = store.get();
      const drink = name === 'hero' ? state.drinks.find((d) => d.id === heroDrinkId) : state.drinks.find((d) => d.id === state.activeId);
      if (drink) stage.setDrink(drink, { animate: false, glow: glowColor(drink) });
    } catch (err) {
      // Three.js CDN unreachable: keep the static poster, the rest of the app keeps working
      console.warn('[CanVibe] 3D engine could not be loaded:', err.message);
      stageLoading[name] = 'failed';
      showPoster(name);
      $(cfg.container).insertAdjacentHTML('beforeend', '<p class="absolute inset-x-0 top-3 mx-auto w-fit rounded-xl bg-white/90 px-3 py-1 text-center text-xs text-slate-600 dark:bg-ink-900/85 dark:text-slate-300">3D preview could not load. Showing a static can.</p>');
      if (name === 'hero') $('#hero-drag-hint').classList.add('hidden');
    }
  };
  stageLoading[name] = true;
  if (name === 'hero' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(start, { timeout: 2500 });
  } else {
    start();
  }
}

/* ===========================================================================
 * Store subscriptions: one place that maps state to UI
 * ======================================================================== */
let prevStatus = null;
let prevActiveKey = null;

function onStateChange(changed) {
  let state = changed;
  if (state.status !== prevStatus) {
    prevStatus = state.status;
    if (state.status === 'ready') {
      $('#stat-count').textContent = String(state.drinks.length);
      renderFeatured(state);
      renderScience(state);
      const { param } = parseHash();
      const initial = state.drinks.find((d) => d.id === param) || [...state.drinks].sort((a, b) => b.rating - a.rating)[0];
      selectDrink(initial.id, { updateUrl: false });
      const heroDrink = [...state.drinks].sort((a, b) => b.rating - a.rating)[0];
      setHeroDrink(heroDrink);
      // Static posters fill the stages until the 3D engine is ready
      if (!stages.hero) showPoster('hero');
      if (!stages.catalog) showPoster('catalog');
    }
    if (state.status === 'error') renderFeatured(state);
  }
  // selectDrink() above may have updated the store re-entrantly: always render the latest state
  state = store.get();
  renderProfileChips(state);
  syncFilterControls(state);
  renderGrid(state);
  const activeKey = `${state.status}:${state.activeId}:${state.retailers.length}`;
  if (activeKey !== prevActiveKey) {
    prevActiveKey = activeKey;
    renderActivePanel(state);
  }
  refreshIcons();
}

/* ===========================================================================
 * Boot
 * ======================================================================== */
/** Clear feedback when the connection drops or a CDN library is missing. */
function initResilience() {
  window.addEventListener('offline', () => toast('You are offline. Cached content still works, links may not.'));
  window.addEventListener('online', () => {
    toast('Back online.');
    if (store.get().status === 'error') loadData();
  });
  window.addEventListener('load', () => {
    if (!window.lucide) console.warn('[CanVibe] Lucide icons failed to load; icons are hidden, all controls keep their text labels.');
  });
}

function init() {
  $('#year').textContent = String(new Date().getFullYear());
  initResilience();
  initTheme();
  initNav();
  initCatalogControls();
  initQuiz();
  initContactForm();
  renderProfileChips(store.get());
  renderScience(store.get());
  store.subscribe(onStateChange);
  handleRoute();
  refreshIcons();
  loadData();
}

init();
