// Draws every card twice (light and dark) into profile/cards/, writes README.md and preview.html.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as SI from 'simple-icons';

const PROFILE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(PROFILE, '..');
const CARDS_DIR = path.join(PROFILE, 'cards');
const DATA_FILE = path.join(PROFILE, 'data', 'github.json');
const cfg = JSON.parse(fs.readFileSync(path.join(PROFILE, 'config.json'), 'utf8'));

const FONT_DIR = path.join(ROOT, 'node_modules', '@fontsource', 'jetbrains-mono', 'files');
const FONT400 = fs.readFileSync(path.join(FONT_DIR, 'jetbrains-mono-latin-400-normal.woff'));
const FONT700 = fs.readFileSync(path.join(FONT_DIR, 'jetbrains-mono-latin-700-normal.woff'));

// ---------- palette: Toxic Pistachio retro-futuristic terminal ----------
const PAL = {
  // Light mode: pale terminal paper, same pistachio family.
  light: {
    bg: '#F5F8EE',
    border: '#C9D6B4',
    text: '#1B2413',
    sub: '#5C6B50',
    tile: '#ECF2E1',
    empty: '#E3EBD5',
    ramp: ['#E3EBD5', '#D0E0B4', '#A9C97C', '#728E49', '#3F5A1F'],
    face: ['#EAEFD9', '#D6E3BA', '#BED596', '#A3C473', '#88AC55', '#6C903D', '#4F7028'],
    accent: '#3F5A1F',
    secondary: '#5F7C36',
    icon: '#5C7A34',
    iconHover: '#3F5A1F',
    langShades: ['#3F5A1F', '#5F7C36', '#728E49', '#4E6A2A', '#84A85A', '#2E4517'],
    scan: '#000000',
    scanOpacity: 0.035,
    gridOpacity: 0.55,
  },
  // Dark mode: Toxic Pistachio terminal.
  dark: {
    bg: '#11150D',
    border: '#39452A',
    text: '#E8EEDB',
    sub: '#788A72',
    tile: '#171D11',
    empty: '#1A2114',
    ramp: ['#1A2114', '#2C3A1E', '#4C6A2E', '#728E49', '#C1F07C'],
    face: ['#26311A', '#35461F', '#485E2A', '#5F7C36', '#7F9F49', '#A3C86A', '#C1F07C'],
    accent: '#C1F07C',
    secondary: '#728E49',
    icon: '#9FBF72',
    iconHover: '#C1F07C',
    langShades: ['#C1F07C', '#A6D46C', '#8DB65A', '#728E49', '#B7E185', '#98C565'],
    scan: '#000000',
    scanOpacity: 0.2,
    gridOpacity: 0.42,
  },
};

// ---------- small helpers ----------
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const r = (n) => Math.round(n * 100) / 100;

function hexRgb(h) {
  const s = h.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function rgbHex(a) {
  return (
    '#' +
    a
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}
function mix(a, b, t) {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return rgbHex(A.map((v, i) => v + (B[i] - v) * t));
}
function relLum(h) {
  const [rr, gg, bb] = hexRgb(h).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
}
function brandColor(hex, mode) {
  return PAL[mode].icon;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shortHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 7);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtShort(isoDate) {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}
const isoDay = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

// ---------- icons ----------
const STACK_ICONS = {
  Python: 'siPython',
  JavaScript: 'siJavascript',
  TypeScript: 'siTypescript',
  'C++': 'siCplusplus',
  C: 'siC',
  React: 'siReact',
  'Next.js': 'siNextdotjs',
  'Node.js': 'siNodedotjs',
  Git: 'siGit',
  GitHub: 'siGithub',
  HTML5: 'siHtml5',
  CSS: 'siCss3',
  Linux: 'siLinux',
  MongoDB: 'siMongodb',
  Express: 'siExpress',
  'Tailwind CSS': 'siTailwindcss',
  Vite: 'siVite',
  Figma: 'siFigma',
  Docker: 'siDocker',
  MySQL: 'siMysql',
  PostgreSQL: 'siPostgresql',
  Firebase: 'siFirebase',
  Vercel: 'siVercel',
  Redis: 'siRedis',
  Java: 'siOpenjdk',
  Bash: 'siGnubash',
  Astro: 'siAstro',
  Svelte: 'siSvelte',
  Vue: 'siVuedotjs',
  Instagram: 'siInstagram',
  LinkedIn: 'siLinkedin',
  GitHubLink: 'siGithub',
};
const LINK_ICONS = {
  github: 'siGithub',
  instagram: 'siInstagram',
  linkedin: 'siLinkedin',
  email: null, // envelope line icon
};

// ---------- pixel font (5x7) ----------
const GLYPH_ROWS = {
  A: '01110,10001,10001,11111,10001,10001,10001',
  B: '11110,10001,10001,11110,10001,10001,11110',
  C: '01111,10000,10000,10000,10000,10000,01111',
  D: '11110,10001,10001,10001,10001,10001,11110',
  E: '11111,10000,10000,11110,10000,10000,11111',
  F: '11111,10000,10000,11110,10000,10000,10000',
  G: '01111,10000,10000,10011,10001,10001,01111',
  H: '10001,10001,10001,11111,10001,10001,10001',
  I: '11111,00100,00100,00100,00100,00100,11111',
  J: '00111,00010,00010,00010,00010,10010,01100',
  K: '10001,10010,10100,11000,10100,10010,10001',
  L: '10000,10000,10000,10000,10000,10000,11111',
  M: '10001,11011,10101,10101,10001,10001,10001',
  N: '10001,11001,10101,10011,10001,10001,10001',
  O: '01110,10001,10001,10001,10001,10001,01110',
  P: '11110,10001,10001,11110,10000,10000,10000',
  Q: '01110,10001,10001,10001,10101,10010,01101',
  R: '11110,10001,10001,11110,10100,10010,10001',
  S: '01111,10000,10000,01110,00001,00001,11110',
  T: '11111,00100,00100,00100,00100,00100,00100',
  U: '10001,10001,10001,10001,10001,10001,01110',
  V: '10001,10001,10001,10001,10001,01010,00100',
  W: '10001,10001,10001,10101,10101,11011,10001',
  X: '10001,10001,01010,00100,01010,10001,10001',
  Y: '10001,10001,01010,00100,00100,00100,00100',
  Z: '11111,00001,00010,00100,01000,10000,11111',
  '0': '01110,10001,10011,10101,11001,10001,01110',
  '1': '00100,01100,00100,00100,00100,00100,01110',
  '2': '01110,10001,00001,00010,00100,01000,11111',
  '3': '11110,00001,00001,01110,00001,00001,11110',
  '4': '00010,00110,01010,10010,11111,00010,00010',
  '5': '11111,10000,11110,00001,00001,10001,01110',
  '6': '00110,01000,10000,11110,10001,10001,01110',
  '7': '11111,00001,00010,00100,01000,01000,01000',
  '8': '01110,10001,10001,01110,10001,10001,01110',
  '9': '01110,10001,10001,01111,00001,00010,01100',
  ' ': '00000,00000,00000,00000,00000,00000,00000',
};
const GLYPHS = Object.fromEntries(
  Object.entries(GLYPH_ROWS).map(([ch, rows]) => [ch, rows.split(',').map((row) => row.split('').map((b) => b === '1'))])
);

// ---------- font subsetting ----------
const fontCache = new Map();
async function fontFaces(chars) {
  const key = [...chars].sort().join('');
  if (fontCache.has(key)) return fontCache.get(key);
  const text = key || 'A';
  const sub = async (buf) => (await subsetFont(buf, text, { targetFormat: 'woff' })).toString('base64');
  const [b4, b7] = [await sub(FONT400), await sub(FONT700)];
  const css =
    `@font-face{font-family:'JBMono';font-weight:400;font-style:normal;src:url(data:font/woff;base64,${b4}) format('woff')}` +
    `@font-face{font-family:'JBMono';font-weight:700;font-style:normal;src:url(data:font/woff;base64,${b7}) format('woff')}`;
  fontCache.set(key, css);
  return css;
}

const KEYFRAMES = `
@keyframes pop{0%{opacity:0;transform:scale(.15)}5%{opacity:1;transform:scale(1.12)}8%{transform:scale(1)}86%{opacity:1;transform:scale(1)}92%{opacity:0;transform:scale(.15)}100%{opacity:0;transform:scale(.15)}}
@keyframes fade{0%{opacity:0}5%{opacity:1}86%{opacity:1}92%{opacity:0}100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-16px)}5%{opacity:1;transform:translateY(3px)}7%{transform:translateY(0)}86%{opacity:1;transform:translateY(0)}92%{opacity:0;transform:translateY(8px)}100%{opacity:0;transform:translateY(8px)}}
@keyframes flip{0%{opacity:0;transform:perspective(320px) rotateY(90deg)}5%{opacity:1;transform:perspective(320px) rotateY(0deg)}86%{opacity:1;transform:perspective(320px) rotateY(0deg)}92%{opacity:0;transform:perspective(320px) rotateY(-90deg)}100%{opacity:0;transform:perspective(320px) rotateY(-90deg)}}
`;

class Card {
  constructor(w, h, mode, dur, label, { sample = false } = {}) {
    this.w = w;
    this.h = h;
    this.mode = mode;
    this.p = PAL[mode];
    this.dur = dur;
    this.label = label;
    this.sample = sample;
    this.parts = [];
    this.chars = new Set();
    this.defs = [];
    this.extraCss = '';
    this.rect(0.75, 0.75, w - 1.5, h - 1.5, { rx: 24, fill: this.p.bg, stroke: this.p.border, sw: 1.5 });
  }
  register(str) {
    for (const ch of String(str)) if (ch >= ' ' && ch <= '~') this.chars.add(ch);
  }
  raw(s) {
    this.parts.push(s);
  }
  open(attrs) {
    this.parts.push(`<g ${attrs}>`);
  }
  close() {
    this.parts.push('</g>');
  }
  rect(x, y, w, h, o = {}) {
    const a = [`x="${r(x)}"`, `y="${r(y)}"`, `width="${r(w)}"`, `height="${r(h)}"`];
    if (o.rx) a.push(`rx="${o.rx}"`);
    a.push(`fill="${o.fill || 'none'}"`);
    if (o.stroke) {
      a.push(`stroke="${o.stroke}"`);
      a.push(`stroke-width="${o.sw || 1}"`);
    }
    if (o.cls) {
      a.push(`class="${o.cls}"`);
      a.push(`style="--d:${Math.round(o.d || 0)}ms"`);
    }
    this.parts.push(`<rect ${a.join(' ')}/>`);
  }
  sq(x, y, s, fill, o = {}) {
    this.rect(x, y, s, s, {
      rx: o.rx ?? Math.min(3, s * 0.25),
      fill,
      cls: o.cls === undefined ? 'sq' : o.cls,
      d: o.d,
      stroke: o.stroke,
      sw: o.sw,
    });
  }
  text(x, y, str, o = {}) {
    const segs = Array.isArray(str) ? str : [{ t: str }];
    const a = [`x="${r(x)}"`, `y="${r(y)}"`];
    if (o.size) a.push(`font-size="${o.size}"`);
    if (o.weight) a.push(`font-weight="${o.weight}"`);
    a.push(`fill="${o.fill || this.p.text}"`);
    if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
    if (segs.length > 1) a.push('xml:space="preserve"');
    if (o.cls) {
      a.push(`class="${o.cls}"`);
      a.push(`style="--d:${Math.round(o.d || 0)}ms"`);
    }
    let body;
    if (segs.length === 1) {
      this.register(segs[0].t);
      body = esc(segs[0].t);
    } else {
      body = segs
        .map((s) => {
          this.register(s.t);
          const ta = [];
          if (s.fill) ta.push(`fill="${s.fill}"`);
          if (s.weight) ta.push(`font-weight="${s.weight}"`);
          return `<tspan${ta.length ? ' ' + ta.join(' ') : ''}>${esc(s.t)}</tspan>`;
        })
        .join('');
    }
    this.parts.push(`<text ${a.join(' ')}>${body}</text>`);
  }
  sampleBadge(xRight = this.w - 40, y = 56) {
    if (!this.sample) return;
    const t = 'Sample data';
    const bw = t.length * 7.2 + 24;
    this.rect(xRight - bw, y - 17, bw, 24, { rx: 12, fill: 'none', stroke: this.p.border });
    this.text(xRight - bw / 2, y, t, { size: 12, fill: this.p.sub, anchor: 'middle' });
  }
  title(label) {
    this.sq(40, 43, 12, this.p.ramp[4], { rx: 3, cls: '' });
    this.text(62, 56, label, { size: 15, weight: 700, fill: this.p.sub });
  }
  icon(key, label, x, y, size, color) {
    // Monochrome icon: the colour comes from `color` on the group, so a hover
    // rule can switch it to the pistachio accent.
    this.raw(`<g class="ic" style="color:${color}">`);
    const icon = key ? SI[key] : null;
    if (icon && icon.path) {
      this.raw(
        `<g transform="translate(${r(x)} ${r(y)}) scale(${r(size / 24)})"><path d="${icon.path}" fill="currentColor"/></g>`
      );
    } else {
      const sw = Math.max(1.5, size * 0.08);
      this.raw(
        `<rect x="${r(x + sw / 2)}" y="${r(y + sw / 2)}" width="${r(size - sw)}" height="${r(size - sw)}" rx="${r(size * 0.22)}" fill="none" stroke="currentColor" stroke-width="${r(sw)}"/>`
      );
      this.text(x + size / 2, y + size * 0.68, (label || '?')[0].toUpperCase(), {
        size: Math.round(size * 0.5),
        weight: 700,
        fill: color,
        anchor: 'middle',
      });
    }
    this.raw('</g>');
  }
  async build() {
    const p = this.p;
    // CRT scanlines and a faint pixel grid, drawn over everything.
    this.defs.push(
      `<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="${p.scan}" opacity="${p.scanOpacity}"/></pattern>`,
      `<pattern id="pgrid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="${p.border}" stroke-width="1" opacity="${p.gridOpacity}"/></pattern>`
    );
    const overlays =
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#pgrid)"/>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#scan)"/>`;
    const css = await cardCss(this.chars, this.dur, this.extraCss);
    const label = esc(this.label);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${label}">` +
      `<title>${label}</title>` +
      `<defs>${this.defs.join('')}<style>${css}</style></defs>` +
      this.parts.join('') +
      overlays +
      `</svg>`
    );
  }
}

async function cardCss(chars, dur, extra) {
  const faces = await fontFaces(chars);
  return (
    faces +
    `text{font-family:'JBMono','JetBrains Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace}` +
    `.sq,.fade,.drop,.flip{transform-box:fill-box;transform-origin:center;animation-duration:${dur}ms;animation-timing-function:linear;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-delay:var(--d,0ms)}` +
    `.sq{animation-name:pop}.fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}` +
    KEYFRAMES +
    extra +
    `@media (prefers-reduced-motion:reduce){.sq,.fade,.drop,.flip,.snakeHead,.snakeSeg{animation:none!important}.sweep,.snakeHead,.snakeSeg{opacity:0!important}}`
  );
}

// ---------- data ----------
function sampleData() {
  const rand = mulberry32(20261219);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = addDays(today, -(52 * 7 + today.getDay()));
  const allDays = [];
  for (let i = 0; i < 53 * 7; i++) allDays.push(addDays(start, i));
  const todayIdx = allDays.findIndex((d) => isoDay(d) === isoDay(today));
  const streakStart = 130;
  const streakLen = 21;
  const currentLen = 5;
  const days = allDays.map((d, i) => {
    const date = isoDay(d);
    if (i > todayIdx) return { date, count: 0, level: 0 };
    const inLongest = i >= streakStart && i < streakStart + streakLen;
    const inCurrent = i > todayIdx - currentLen && i <= todayIdx;
    let count;
    if (inLongest || inCurrent) count = 1 + Math.floor(rand() * 7);
    else {
      const wd = d.getDay();
      const weekend = wd === 0 || wd === 6 ? 0.55 : 1;
      count = rand() < 0.42 * weekend ? 0 : 1 + Math.floor(rand() * rand() * 12);
    }
    const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4;
    return { date, count, level };
  });
  const weeks = [];
  for (let w = 0; w < 53; w++) weeks.push(days.slice(w * 7, w * 7 + 7));
  return {
    isSample: true,
    stats: { commits: 420, prs: 38, issues: 12, stars: 14, repos: 6, followers: 9 },
    languages: { Python: 42000, TypeScript: 24000, JavaScript: 18000, 'C++': 10000, HTML: 3000, CSS: 3000 },
    calendar: { total: days.reduce((s, d) => s + d.count, 0), weeks },
  };
}

function loadData() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (d && d.stats && d.calendar && d.languages) return { ...d, isSample: false };
    } catch (e) {
      console.warn('Could not read github.json, using sample data.');
    }
  }
  return sampleData();
}

function calendarStats(cal) {
  const days = cal.weeks.flat();
  let best = { len: 0, start: null, end: null };
  let cur = { len: 0, start: null };
  for (const d of days) {
    if (d.count > 0) {
      if (cur.len === 0) cur.start = d.date;
      cur.len++;
      if (cur.len > best.len) best = { len: cur.len, start: cur.start, end: d.date };
    } else cur = { len: 0, start: null };
  }
  const todayStr = isoDay(new Date());
  let idx = -1;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].date <= todayStr) {
      idx = i;
      break;
    }
  }
  if (idx >= 0 && days[idx].count === 0) idx--;
  let current = { len: 0, start: null, end: null };
  for (let i = idx; i >= 0 && days[i].count > 0; i--) {
    current.len++;
    current.start = days[i].date;
    if (!current.end) current.end = days[i].date;
  }
  const total = cal.total ?? days.reduce((s, d) => s + d.count, 0);
  return { total, longest: best, current };
}

const LANG_COLORS = {};
// Language colours are monochrome pistachio shades so the whole card stays on-theme.
function langColor(name, mode, idx = 0) {
  const p = PAL[mode];
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return p.langShades[(h + idx) % p.langShades.length];
}
function styleColor(name, mode) {
  const p = PAL[mode];
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return p.langShades[h % p.langShades.length];
}
function languageShares(languages) {
  const entries = Object.entries(languages)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const parts = entries.map(([name, v], i) => {
    const exact = (v / total) * 100;
    return { name, i, pct: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let left = 100 - parts.reduce((s, p) => s + p.pct, 0);
  const order = [...parts].sort((a, b) => b.frac - a.frac);
  for (let k = 0; left > 0; k++, left--) order[k % order.length].pct++;
  return parts.filter((p) => p.pct > 0);
}

// ---------- avatar (40x40 face grid) ----------
async function readAvatar(file) {
  const size = 40;
  let data, info;
  try {
    const buf = await fs.promises.readFile(file);
    ({ data, info } = await sharp(buf)
      .rotate()
      .resize(size, size, { fit: 'cover', position: 'attention' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }));
  } catch (e) {
    // No photo: fall back to a soft ring pattern so the card still renders.
    console.warn(`Could not read avatar "${file}". Using a placeholder pattern.`);
    const out = { bg: new Uint8Array(size * size), t: new Float32Array(size * size) };
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const dx = (x - 19.5) / 14;
        const dy = (y - 21) / 16;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < 1) {
          out.bg[y * size + x] = 1;
          out.t[y * size + x] = Math.max(0, 1 - d * 0.8);
        }
      }
    return out;
  }
  const ch = info.channels;
  const px = (x, y) => [data[(y * size + x) * ch], data[(y * size + x) * ch + 1], data[(y * size + x) * ch + 2]];
  let br = [0, 0, 0];
  let bn = 0;
  for (let i = 0; i < size; i++) {
    for (const [x, y] of [
      [i, 0],
      [i, size - 1],
      [0, i],
      [size - 1, i],
    ]) {
      const p = px(x, y);
      br[0] += p[0];
      br[1] += p[1];
      br[2] += p[2];
      bn++;
    }
  }
  br = br.map((v) => v / bn);
  const dist = (p) => Math.hypot(p[0] - br[0], p[1] - br[1], p[2] - br[2]);
  const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  let maxD = 1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = dist(px(x, y));
      if (d > maxD) maxD = d;
    }
  const bgT = Math.max(26, maxD * 0.3);
  const out = { bg: new Uint8Array(size * size), t: new Float32Array(size * size) };
  let minL = 255;
  let maxL = 0;
  const fg = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = px(x, y);
      if (dist(p) >= bgT) {
        const l = lum(p);
        fg.push({ i: y * size + x, l });
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
      }
    }
  const range = Math.max(1, maxL - minL);
  for (const f of fg) {
    out.bg[f.i] = 1;
    out.t[f.i] = (f.l - minL) / range;
  }
  return out;
}
function avatarCells(av, mode) {
  const cells = new Uint8Array(1600);
  for (let i = 0; i < 1600; i++) {
    if (!av.bg[i]) continue;
    const t = av.t[i];
    const v = mode === 'dark' ? t : 1 - t;
    cells[i] = 1 + Math.round(v * 6);
  }
  return cells;
}

// ---------- cards ----------
const nameLetters = [...cfg.headerName.toUpperCase()].slice(0, 8).filter((ch) => GLYPHS[ch]);

async function cardHeader(mode, av) {
  const W = 1280;
  const H = 420;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 13000, 'Header: my name and face drawn as contribution squares');

  // Face grid: 40x40 rounded squares.
  const cells = avatarCells(av, mode);
  const cell = 7;
  const step = 8;
  const ax = 44;
  const ay = (H - (40 * step - 1)) / 2;
  for (let gy = 0; gy < 40; gy++) {
    for (let gx = 0; gx < 40; gx++) {
      const shade = cells[gy * 40 + gx];
      const fill = shade === 0 ? p.empty : p.face[shade - 1];
      c.sq(ax + gx * step, ay + gy * step, cell, fill, {
        rx: 1.5,
        d: 120 + (gx + gy) * 16,
      });
    }
  }

  // Name grid: small 5x7 pixel letters on squares. A snake moves over the grid
  // and lights up each letter square it visits, so the name is written by the snake.
  const cols = Math.max(1, nameLetters.length * 6 - 1);
  const rows = 7;
  const areaX = 400;
  const areaW = W - areaX - 40;
  const gap = 4;
  const cellSize = 14;
  const gstep = cellSize + gap;
  const gridW = cols * gstep - gap;
  const gridH = rows * gstep - gap;
  const gx0 = areaX + Math.round((areaW - gridW) / 2);
  const gy0 = 120;

  // Which grid cells belong to the name.
  const isLetter = Array.from({ length: rows }, () => new Array(cols).fill(false));
  for (let li = 0; li < nameLetters.length; li++) {
    const glyph = GLYPHS[nameLetters[li]];
    for (let row = 0; row < rows; row++) {
      for (let gc = 0; gc < 5; gc++) {
        if (glyph[row][gc]) isLetter[row][li * 6 + gc] = true;
      }
    }
  }

  // Random contribution graph underneath.
  const rand = mulberry32(7);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const v = rand();
      // Keep the graph dim so the lit name squares stand out clearly.
      // Light mode gets only the two palest shades; dark mode gets three.
      const shade = v < 0.5 ? 0 : v < 0.76 ? 1 : mode === 'dark' ? 2 : 1;
      c.sq(gx0 + col * gstep, gy0 + row * gstep, cellSize, p.ramp[shade], {
        rx: 3,
        d: 80 + col * 16 + row * 7,
      });
    }
  }

  // Snake path: column by column, alternating top to bottom and bottom to top,
  // like a snake game sweep over the whole grid.
  const path = [];
  for (let col = 0; col < cols; col++) {
    const down = col % 2 === 0;
    for (let k = 0; k < rows; k++) path.push({ col, row: down ? k : rows - 1 - k });
  }
  const snakeStart = 800; // ms
  const stepMs = 20;
  const travel = (path.length - 1) * stepMs;
  const pct = (ms) => Math.max(0, Math.min(100, (ms / c.dur) * 100)).toFixed(2) + '%';
  const pos = (i) => `translate(${path[i].col * gstep}px,${path[i].row * gstep}px)`;

  // The snake: one head and three body segments, each a few steps behind.
  const snakeColors =
    mode === 'dark'
      ? ['#F4FFE2', '#DDF7B8', '#C1F07C', '#9BC964']
      : ['#2E4517', '#3F5A1F', '#5F7C36', '#87AC5A'];
  const segLag = [0, 1, 2, 3];
  let snakeCss = '';
  segLag.forEach((lag, k) => {
    const name = k === 0 ? 'snakeHead' : `snakeSeg${k}`;
    const lastHead = path.length - 1;
    const stops = [];
    const t0 = snakeStart + lag * stepMs;
    const firstPos = pos(0);
    const lastPos = pos(lastHead - lag);
    stops.push(`0%{transform:${firstPos};opacity:0}`);
    stops.push(`${pct(snakeStart)}%{transform:${firstPos};opacity:0}`);
    stops.push(`${pct(t0)}%{transform:${firstPos};opacity:1}`);
    for (let i = 1; i + lag < path.length; i++) {
      stops.push(`${pct(snakeStart + i * stepMs + lag * stepMs)}%{transform:${pos(i)};opacity:1}`);
    }
    const endT = snakeStart + travel + lag * stepMs + 140;
    stops.push(`${pct(endT)}%{transform:${lastPos};opacity:0}`);
    stops.push(`100%{transform:${lastPos};opacity:0}`);
    snakeCss += `@keyframes ${name}{${stops.join('')}}.${name}{animation:${name} ${c.dur}ms linear infinite;opacity:0}`;
  });
  c.extraCss += snakeCss;

  // Soft phosphor glow behind the lit name and the snake.
  c.defs.push(
    `<filter id="nameGlow" x="-15%" y="-40%" width="130%" height="180%"><feGaussianBlur stdDeviation="2.4" result="b"/><feComponentTransfer in="b" result="bb"><feFuncA type="linear" slope="0.85"/></feComponentTransfer><feMerge><feMergeNode in="bb"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  );
  c.open('filter="url(#nameGlow)"');

  // Name squares light up when the snake head reaches them.
  const nameColor = p.ramp[4];
  path.forEach((cell, i) => {
    if (!isLetter[cell.row][cell.col]) return;
    c.sq(gx0 + cell.col * gstep, gy0 + cell.row * gstep, cellSize, nameColor, {
      rx: 3,
      d: snakeStart + i * stepMs,
    });
  });

  // Draw the snake head and body on top of the grid.
  segLag.forEach((lag, k) => {
    const gcls = k === 0 ? 'snakeHead' : 'snakeSeg';
    c.open(`class="${gcls}"`);
    const pad = k === 0 ? 1 : 2;
    c.rect(pad, pad, cellSize - pad * 2, cellSize - pad * 2, { rx: k === 0 ? 4 : 3, fill: snakeColors[k] });
    if (k === 0) {
      c.rect(cellSize - 6, 4, 2.6, 2.6, { rx: 1, fill: p.bg });
      c.rect(cellSize - 6, cellSize - 7, 2.6, 2.6, { rx: 1, fill: p.bg });
    }
    c.close();
  });
  c.close();

  // Role and location.
  const textX = gx0;
  c.text(textX, 305, cfg.role, { size: 20, fill: p.sub, cls: 'fade', d: 900 });
  c.sq(textX + 1, 325, 10, p.accent, { rx: 2, cls: 'fade', d: 900 });
  c.text(textX + 20, 336, cfg.location, { size: 16, fill: p.sub, cls: 'fade', d: 900 });

  return c.build();
}

async function cardAbout(mode) {
  const W = 1280;
  const H = 320;
  const p = PAL[mode];
  const commits = cfg.about.slice(0, 5);
  const c = new Card(W, H, mode, 12000, 'About me as a git log with a branch line');
  c.title('about');
  c.text(44, 98, '$ git log --graph --oneline --decorate', { size: 17, fill: p.sub, cls: 'fade', d: 100 });

  const startY = 138;
  const rowH = 44;
  const lastY = startY + (commits.length - 1) * rowH;
  const nodeX = 54;
  // Branch line: a column of small squares drawing down.
  let bi = 0;
  for (let y = startY - 14; y <= lastY + 14; y += 10, bi++) {
    c.sq(nodeX, y, 6, p.secondary, { rx: 1.5, d: 160 + bi * 55 });
  }
  commits.forEach((commit, i) => {
    const y = startY + i * rowH;
    const d = 240 + i * 150;
    c.sq(nodeX - 6, y - 7, 12, p.accent, { rx: 3, d });
    const date = String(commit.date || '');
    c.text(84, y + 1, shortHash(commit.message + date), { size: 17, weight: 700, fill: p.accent, cls: 'fade', d });
    const msg = [{ t: commit.message }];
    if (commit.head) msg.push({ t: ' (HEAD -> main)', fill: p.sub });
    c.text(196, y + 1, msg, { size: 17, fill: p.text, cls: 'fade', d: d + 30 });
    c.text(1240, y + 1, date, { size: 15, fill: p.sub, anchor: 'end', cls: 'fade', d: d + 30 });
  });
  return c.build();
}

async function cardStack(mode) {
  const tools = cfg.stack.slice(0, 16);
  const p = PAL[mode];
  const rows = Math.max(1, Math.ceil(tools.length / 8));
  const tileW = 136;
  const tileH = 112;
  const gapX = 16;
  const gapY = 16;
  const y0 = 76;
  const W = 1280;
  const H = y0 + rows * tileH + (rows - 1) * gapY + 34;
  const c = new Card(W, H, mode, 12000, 'Tech stack tiles flipping in one by one');
  c.title('stack');
  // Icons are monochrome olive-green. The hover rule switches them to the
  // pistachio accent when the SVG runs as a live document.
  c.extraCss += `.tile:hover .ic{color:${p.iconHover}}`;
  tools.forEach((tool, i) => {
    const col = i % 8;
    const row = Math.floor(i / 8);
    const x = 40 + col * (tileW + gapX);
    const y = y0 + row * (tileH + gapY);
    c.open(`class="flip tile" style="--d:${120 + i * 170}ms"`);
    c.rect(x, y, tileW, tileH, { rx: 16, fill: p.tile, stroke: p.border });
    const iconKey = STACK_ICONS[tool];
    const size = 38;
    c.icon(iconKey, tool, x + (tileW - size) / 2, y + 16, size, p.icon);
    c.text(x + tileW / 2, y + 88, tool, { size: 13, fill: p.text, anchor: 'middle' });
    c.close();
  });
  return c.build();
}

async function cardStats(data, mode) {
  const W = 630;
  const H = 360;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11000, 'GitHub stats: commits, pull requests, issues, stars and repos as towers of blocks', {
    sample: data.isSample,
  });
  c.title('stats');
  c.sampleBadge();
  const items = [
    { label: 'commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.prs },
    { label: 'issues', value: data.stats.issues },
    { label: 'stars', value: data.stats.stars },
    { label: 'repos', value: data.stats.repos },
  ];
  const baselineY = 296;
  const innerX = 40;
  const innerW = W - 80;
  const stepX = innerW / 5;
  const towerW = 64;
  const blockH = 11;
  const blockStep = 14;
  const hMax = 168;
  const maxV = Math.max(1, ...items.map((it) => it.value || 0));
  c.rect(innerX, baselineY, innerW, 2, { rx: 1, fill: p.border });
  items.forEach((it, i) => {
    const cx = innerX + stepX * (i + 0.5);
    const v = Math.max(0, it.value || 0);
    const h = v <= 0 ? 0 : Math.max(14, (hMax * Math.log1p(v)) / Math.log1p(maxV));
    const n = v <= 0 ? 0 : Math.max(1, Math.round(h / blockStep));
    const bx = cx - towerW / 2;
    for (let k = 0; k < n; k++) {
      const y = baselineY - blockH - k * blockStep;
      const shade = 1 + Math.round((3 * k) / Math.max(1, n - 1));
      c.rect(bx, y, towerW, blockH, {
        rx: 2.5,
        fill: p.ramp[Math.min(4, shade)],
        cls: 'drop',
        d: 260 + i * 70 + k * 36,
      });
    }
    const numY = baselineY - (n > 0 ? n * blockStep : 0) - 12;
    c.text(cx, numY, String(v), { size: 22, weight: 700, fill: p.text, anchor: 'middle', cls: 'fade', d: 260 + i * 70 + n * 36 });
    c.text(cx, 326, it.label, { size: 13, fill: p.sub, anchor: 'middle', cls: 'fade', d: 180 + i * 50 });
  });
  return c.build();
}

async function cardLanguages(data, mode) {
  const W = 630;
  const H = 360;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 12000, 'Languages: 100 squares, each one is 1 percent of my code', {
    sample: data.isSample,
  });
  c.title('languages');
  c.sampleBadge();
  const shares = languageShares(data.languages);
  const colors = new Map(shares.map((s) => [s.name, langColor(s.name, mode, s.i)]));
  const squares = [];
  for (const s of shares) for (let k = 0; k < s.pct && squares.length < 100; k++) squares.push(colors.get(s.name));
  while (squares.length < 100) squares.push(p.ramp[1]);
  const cell = 22;
  const gap = 4;
  const gstep = cell + gap;
  const x0 = 40;
  const y0 = 84;
  squares.slice(0, 100).forEach((fill, k) => {
    const col = k % 10;
    const row = Math.floor(k / 10);
    c.sq(x0 + col * gstep, y0 + row * gstep, cell, fill, { rx: 4, d: 220 + k * 40 });
  });
  const legendX = 336;
  shares.slice(0, 7).forEach((s, i) => {
    const y = 108 + i * 32;
    const d = 500 + i * 90;
    c.sq(legendX, y - 12, 12, colors.get(s.name), { rx: 3, d: 220 + 40 });
    const name = s.name.length > 17 ? s.name.slice(0, 15) + '..' : s.name;
    c.text(legendX + 22, y, name, { size: 14, fill: p.text, cls: 'fade', d });
    c.text(594, y, s.pct + '%', { size: 14, weight: 700, fill: p.sub, anchor: 'end', cls: 'fade', d });
  });
  return c.build();
}

async function cardStreak(data, mode) {
  const W = 1280;
  const H = 360;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 14000, 'Contributions for the year, with my longest streak lighting up day by day', {
    sample: data.isSample,
  });
  c.title('streak');
  c.sampleBadge();
  const weeks = data.calendar.weeks;
  const st = calendarStats(data.calendar);
  const longestDates = new Set();
  if (st.longest.start && st.longest.end) {
    let inStreak = false;
    for (const week of weeks)
      for (const day of week) {
        if (day.date === st.longest.start) inStreak = true;
        if (inStreak && day.count > 0) longestDates.add(day.date);
        if (day.date === st.longest.end) inStreak = false;
      }
  }
  const cell = 12;
  const gap = 4;
  const gstep = cell + gap;
  const x0 = 40;
  const y0 = 88;
  weeks.forEach((week, wi) => {
    week.forEach((day, di) => {
      c.sq(x0 + wi * gstep, y0 + di * gstep, cell, p.ramp[Math.min(4, day.level || 0)], {
        rx: 2.5,
        d: 120 + wi * 10 + di * 4,
      });
    });
  });
  // Longest streak lights up one day at a time.
  const streakColor = p.ramp[4];
  let si = 0;
  weeks.forEach((week, wi) => {
    week.forEach((day, di) => {
      if (!longestDates.has(day.date)) return;
      c.sq(x0 + wi * gstep, y0 + di * gstep, cell, streakColor, {
        rx: 2.5,
        d: 1000 + si * 65,
      });
      si++;
    });
  });

  // Right panel: totals and streaks.
  const px = 920;
  const streakDelay = 1000 + si * 65;
  const fadeIn = (x, y, str, o) => c.text(x, y, str, { cls: 'fade', ...o });
  fadeIn(px, 100, 'total contributions', { size: 13, fill: p.sub, d: 400 });
  fadeIn(px, 136, String(st.total), { size: 32, weight: 700, fill: p.text, d: 400 });
  c.rect(px, 152, 320, 1, { fill: p.border });

  fadeIn(px, 176, 'current streak', { size: 13, fill: p.sub, d: 600 });
  fadeIn(px, 210, `${st.current.len} day${st.current.len === 1 ? '' : 's'}`, {
    size: 26,
    weight: 700,
    fill: p.ramp[4],
    d: 600,
  });
  fadeIn(
    px,
    230,
    st.current.start && st.current.end ? `${fmtShort(st.current.start)} - ${fmtShort(st.current.end)}` : 'No active streak',
    { size: 12, fill: p.sub, d: 600 }
  );
  c.rect(px, 248, 320, 1, { fill: p.border });

  fadeIn(px, 272, 'longest streak', { size: 13, fill: p.sub, d: streakDelay });
  fadeIn(px, 306, `${st.longest.len} day${st.longest.len === 1 ? '' : 's'}`, {
    size: 26,
    weight: 700,
    fill: p.ramp[4],
    d: streakDelay,
  });
  fadeIn(
    px,
    326,
    st.longest.start && st.longest.end ? `${fmtShort(st.longest.start)} - ${fmtShort(st.longest.end)}` : '-',
    { size: 12, fill: p.sub, d: streakDelay }
  );
  return c.build();
}

async function cardProjectsHeading(mode) {
  const W = 1280;
  const H = 96;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11000, 'Projects heading');
  c.sq(40, 41, 14, p.ramp[4], { rx: 3, cls: '' });
  c.sq(60, 41, 14, p.ramp[3], { rx: 3, cls: '' });
  c.sq(80, 41, 14, p.ramp[2], { rx: 3, cls: '' });
  c.text(112, 58, 'projects', { size: 26, weight: 700, fill: p.text, cls: 'fade', d: 100 });
  const n = cfg.projects.length;
  c.text(1240, 56, `${n} repositor${n === 1 ? 'y' : 'ies'}`, { size: 14, fill: p.sub, anchor: 'end', cls: 'fade', d: 200 });
  return c.build();
}

function wrapText(text, maxChars, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length <= maxChars) line = (line + ' ' + w).trim();
    else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  let truncated = lines.join(' ').length < String(text).replace(/\s+/g, ' ').trim().length;
  if (truncated) {
    const last = lines[maxLines - 1] || '';
    lines[maxLines - 1] = last.length >= maxChars - 2 ? last.slice(0, maxChars - 2) + '..' : last + '..';
  }
  return lines;
}

async function cardProject(proj, index, mode) {
  const W = 630;
  const H = 176;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11000, `Project: ${proj.name}, ${proj.language}`);
  const base = 160 + index * 120;
  c.text(36, 58, proj.name, { size: 24, weight: 700, fill: p.text, cls: 'fade', d: base });
  const lang = proj.language || '';
  if (lang) {
    const lw = lang.length * 8.4;
    c.text(594, 56, lang, { size: 14, fill: p.sub, anchor: 'end', cls: 'fade', d: base + 40 });
    c.sq(594 - lw - 20, 45, 11, styleColor(lang, mode), { rx: 3, cls: 'fade', d: base + 40 });
  }
  const lines = wrapText(proj.description || '', 64, 2);
  lines.forEach((line, i) => {
    c.text(36, 96 + i * 23, line, { size: 14, fill: p.sub, cls: 'fade', d: base + 70 });
  });
  let x = 36;
  const tags = (proj.tags || []).slice(0, 4);
  tags.forEach((tag, i) => {
    const tw = tag.length * 7.3 + 22;
    if (x + tw > 594) return;
    c.open(`class="fade" style="--d:${base + 130 + i * 50}ms"`);
    c.rect(x, 138, tw, 24, { rx: 12, fill: p.tile, stroke: p.border });
    c.text(x + 11, 155, tag, { size: 12, fill: p.sub });
    c.close();
    x += tw + 8;
  });
  return c.build();
}

function linkList() {
  const L = cfg.links || {};
  const out = [];
  if (L.github) out.push({ key: 'github', label: 'GitHub', url: L.github });
  if (L.linkedin) out.push({ key: 'linkedin', label: 'LinkedIn', url: L.linkedin });
  if (L.instagram) out.push({ key: 'instagram', label: 'Instagram', url: L.instagram });
  if (L.email) out.push({ key: 'email', label: 'Email', url: 'mailto:' + L.email });
  return out;
}

async function cardLink(link, index, mode) {
  const W = 300;
  const H = 84;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 10000, `Link: ${link.label}`);
  c.open(`class="fade btn" style="--d:${100 + index * 160}ms"`);
  const color = p.icon;
  if (link.key === 'email') {
    c.raw(
      `<g class="ic" style="color:${color}"><g transform="translate(26 28)" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="22" height="17" rx="3"/><path d="M2 6l10 8 10-8"/></g></g>`
    );
  } else {
    c.icon(LINK_ICONS[link.key], link.label, 26, 29, 26, color);
  }
  c.extraCss += `.btn:hover .ic{color:${p.iconHover}}`;
  c.text(66, 49, link.label, { size: 17, weight: 700, fill: p.text });
  c.close();
  return c.build();
}

async function cardFooter(mode) {
  const W = 1280;
  const H = 160;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 12000, 'git push origin main, a progress bar of squares, then Everything up-to-date');
  c.text(
    640,
    48,
    [
      { t: '$ ', fill: p.secondary },
      { t: 'git push origin main', fill: p.text },
    ],
    { size: 22, weight: 700, anchor: 'middle', cls: 'fade', d: 100 }
  );
  const n = 40;
  const size = 14;
  const gap = 4;
  const total = n * (size + gap) - gap;
  const x0 = (W - total) / 2;
  const y0 = 74;
  for (let k = 0; k < n; k++) {
    c.sq(x0 + k * (size + gap), y0, size, p.ramp[4], { rx: 3, d: 350 + k * 60 });
  }
  c.text(640, 132, 'Everything up-to-date', { size: 16, fill: p.sub, anchor: 'middle', cls: 'fade', d: 2900 });
  return c.build();
}

// ---------- README and preview ----------
const SLUG = {
  header: 'Header: my name and face in squares',
  about: 'About me as a git log',
  stack: 'My tech stack',
  stats: 'GitHub stats as towers of blocks',
  languages: 'Languages: 100 squares',
  streak: 'My contributions and streaks',
  'projects-heading': 'Projects',
  footer: 'git push origin main',
};

function picture(name, alt, width) {
  const d = `profile/cards/${name}-dark.svg`;
  const l = `profile/cards/${name}-light.svg`;
  return (
    `<picture>` +
    `<source media="(prefers-color-scheme: dark)" srcset="${d}" />` +
    `<source media="(prefers-color-scheme: light)" srcset="${l}" />` +
    `<img src="${l}" alt="${esc(alt)}" width="${width}" />` +
    `</picture>`
  );
}

function buildReadme(fileCards) {
  const full = (name) => `<p align="center">${picture(name, SLUG[name] || name, '100%')}</p>`;
  const pair = (name, alt) => picture(name, alt, '49%');
  const lines = [];
  lines.push(full('header'), '', full('about'), '', full('stack'), '');
  lines.push(
    `<p align="center">${pair('stats', SLUG.stats)}${pair('languages', SLUG.languages)}</p>`,
    ''
  );
  lines.push(full('streak'), '', full('projects-heading'), '');
  const projHtml = [];
  cfg.projects.slice(0, 4).forEach((proj, i) => {
    const alt = `${proj.name}: ${proj.description}`;
    projHtml.push(`<a href="${esc(proj.url)}">${picture(`project-${i + 1}`, alt, '49%')}</a>`);
  });
  for (let i = 0; i < projHtml.length; i += 2) {
    lines.push(`<p align="center">${projHtml.slice(i, i + 2).join('')}</p>`, '');
  }
  const links = linkList();
  if (links.length) {
    const html = links
      .map((l, i) => `<a href="${esc(l.url)}">${picture(`link-${l.key}`, `Connect on ${l.label}`, '23%')}</a>`)
      .join('');
    lines.push(`<p align="center">${html}</p>`, '');
  }
  lines.push(full('footer'), '');
  return lines.join('\n');
}

function buildPreview(files) {
  const dark = files.map((f) => `<img src="profile/cards/${f}-dark.svg" alt="${esc(f)}" class="img-${f.split('-')[0]}">`).join('\n');
  const light = files.map((f) => `<img src="profile/cards/${f}-light.svg" alt="${esc(f)}" class="img-${f.split('-')[0]}">`).join('\n');
  const css = `
body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#0A0D07;color:#B8C4A8}
.top{position:sticky;top:0;z-index:2;background:#11150D;border-bottom:1px solid #39452A;padding:10px 16px;display:flex;gap:16px;align-items:center;font-size:14px;font-family:ui-monospace,'Cascadia Mono',Consolas,monospace;color:#E8EEDB}
.top strong{color:#C1F07C;font-weight:700}
.top a{color:#C1F07C}
.wrap{padding:24px 0 48px}
.section{padding:24px 0}
.section.dark{background:#0A0D07}
.section.light{background:#FFFFFF}
.label{width:880px;margin:0 auto 10px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
.section.light .label{color:#5C6B50}
.section.dark .label{color:#788A72}
.md{width:880px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:10px}
.md img{display:block;height:auto;max-width:100%}
.row{display:flex;width:100%;gap:1%;justify-content:center;flex-wrap:wrap}
.row img,.row a{width:49%}
.row a img{width:100%}
.links{display:flex;width:100%;gap:1.6%;justify-content:center}
.links a{width:23%}
.links img{width:100%}
`;
  const rowDate = new Date().toISOString().slice(0, 10);
  // Build the rows in the same layout as README, with explicit mode images.
  const img = (name, mode) => `<img src="profile/cards/${name}-${mode}.svg" alt="${esc(SLUG[name] || name)}">`;
  const projImg = (i, mode) =>
    `<a href="${esc(cfg.projects[i].url)}">${img(`project-${i + 1}`, mode)}</a>`;
  const links = linkList();
  const previewRow = (mode) => {
    const parts = [];
    parts.push(img('header', mode));
    parts.push(img('about', mode));
    parts.push(img('stack', mode));
    parts.push(`<div class="row">${img('stats', mode)}${img('languages', mode)}</div>`);
    parts.push(img('streak', mode));
    parts.push(img('projects-heading', mode));
    const projs = cfg.projects.slice(0, 4);
    for (let i = 0; i < projs.length; i += 2) {
      parts.push(`<div class="row">${projImg(i, mode)}${i + 1 < projs.length ? projImg(i + 1, mode) : ''}</div>`);
    }
    if (links.length) {
      parts.push(`<div class="links">${links.map((l) => `<a href="${esc(l.url)}">${img(`link-${l.key}`, mode)}</a>`).join('')}</div>`);
    }
    parts.push(img('footer', mode));
    return parts.join('\n');
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Profile cards preview - ${esc(cfg.fullName)}</title>
<style>${css}</style>
</head>
<body>
<div class="top"><strong>Preview</strong><span>GitHub README width: 880px</span><span>${esc(cfg.fullName)} / ${esc(cfg.username)}</span><span>${rowDate}</span></div>
<div class="wrap">
  <div class="section dark"><div class="label">Dark mode</div><div class="md">
${previewRow('dark')}
  </div></div>
  <div class="section light"><div class="label">Light mode</div><div class="md">
${previewRow('light')}
  </div></div>
</div>
</body>
</html>
`;
}

// ---------- SVG sanity check ----------
function checkSvg(name, svg) {
  const errs = [];
  if (!svg.startsWith('<svg')) errs.push('does not start with <svg');
  if (!svg.endsWith('</svg>')) errs.push('does not end with </svg>');
  const body = svg.replace(/<style>[\s\S]*?<\/style>/g, '<style></style>');
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let m;
  let count = 0;
  while ((m = re.exec(body))) {
    count++;
    const [, closing, tag, , selfClose] = m;
    if (closing) {
      const top = stack.pop();
      if (top !== tag) errs.push(`mismatched </${tag}>, expected </${top}>`);
    } else if (!selfClose) stack.push(tag);
  }
  if (stack.length) errs.push(`unclosed tags: ${stack.join(', ')}`);
  // leftover stray angle brackets outside of tags
  const stripped = body.replace(re, '');
  if (/</.test(stripped)) errs.push('stray "<" found in text');
  if (count < 3) errs.push('too few tags');
  if (errs.length) throw new Error(`Invalid SVG ${name}: ${errs.join('; ')}`);
  return count;
}

// ---------- main ----------
async function main() {
  fs.mkdirSync(CARDS_DIR, { recursive: true });
  const data = loadData();
  const av = await readAvatar(path.join(ROOT, cfg.avatar || 'profile/avatar.jpg'));
  const modes = ['light', 'dark'];
  const files = [];

  const defs = [
    { name: 'header', make: (mode) => cardHeader(mode, av) },
    { name: 'about', make: (mode) => cardAbout(mode) },
    { name: 'stack', make: (mode) => cardStack(mode) },
    { name: 'stats', make: (mode) => cardStats(data, mode) },
    { name: 'languages', make: (mode) => cardLanguages(data, mode) },
    { name: 'streak', make: (mode) => cardStreak(data, mode) },
    { name: 'projects-heading', make: (mode) => cardProjectsHeading(mode) },
    ...cfg.projects.slice(0, 4).map((proj, i) => ({ name: `project-${i + 1}`, make: (mode) => cardProject(proj, i, mode) })),
    ...linkList().map((link, i) => ({ name: `link-${link.key}`, make: (mode) => cardLink(link, i, mode) })),
    { name: 'footer', make: (mode) => cardFooter(mode) },
  ];

  for (const { name, make } of defs) {
    files.push(name);
    for (const mode of modes) {
      const svg = await make(mode);
      const tags = checkSvg(`${name}-${mode}.svg`, svg);
      const out = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      fs.writeFileSync(out, svg);
      console.log(`${name}-${mode}.svg  ${(svg.length / 1024).toFixed(0)} KB  ${tags} tags  ok`);
    }
  }

  // Remove stale card files.
  const valid = new Set(files.flatMap((f) => [`${f}-light.svg`, `${f}-dark.svg`]));
  for (const existing of fs.readdirSync(CARDS_DIR)) {
    if (existing.endsWith('.svg') && !valid.has(existing)) fs.unlinkSync(path.join(CARDS_DIR, existing));
  }

  const readme = buildReadme(files);
  fs.writeFileSync(path.join(ROOT, 'README.md'), readme);
  fs.writeFileSync(path.join(ROOT, 'preview.html'), buildPreview(files));
  console.log('');
  console.log(`Wrote README.md (${files.length} card types, light + dark)`);
  console.log(`Wrote preview.html`);
  console.log(data.isSample ? 'Cards use SAMPLE data. Run with GITHUB_TOKEN to use your real numbers.' : 'Cards use real GitHub data.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
