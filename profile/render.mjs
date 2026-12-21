// Draws every card twice (light and dark) into profile/cards/, writes README.md and preview.html.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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

// ---------- palette: Arctic Terminal (GitHub-native dark + light) ----------
const PAL = {
  // Light mode: GitHub light canvas, borders and muted text, with tuned blue accents.
  light: {
    bg: '#FFFFFF',
    card: '#F6F8FA',
    border: '#D0D7DE',
    text: '#1F2328',
    sub: '#656D76',
    tile: '#F6F8FA',
    empty: '#EAEEF2',
    ramp: ['#F1ECE8', '#F5D5C5', '#E8A98C', '#D97757', '#C2410C'],
    face: ['#EEF2F6', '#D7DEE8', '#B9C5D4', '#93A3B8', '#6E8097', '#4A5C73', '#27364A'],
    accent: '#C2410C',
    secondary: '#0F766E',
    cyan: '#7E22CE',
    glow: '#C2410C',
    icon: '#57606A',
    iconHover: '#C2410C',
    langShades: ['#C2410C', '#0F766E', '#7E22CE', '#EA580C', '#0D9488', '#9333EA'],
    pac: '#F0D95C',
    scan: '#000000',
    scanOpacity: 0.025,
    gridOpacity: 0.4,
    vigOpacity: 0.02,
    noiseOpacity: 0.02,
  },
  // Dark mode: GitHub dark canvas (#0D1117). The card base is transparent so the
  // canvas shows through; tiles use GitHub's #161B22 card color.
  dark: {
    bg: '#0D1117',
    card: '#161B22',
    border: '#30363D',
    text: '#E6EDF3',
    sub: '#8B949E',
    tile: '#161B22',
    empty: '#161B22',
    ramp: ['#161B22', '#4A2E24', '#8A4A32', '#D97A52', '#FF9F7A'],
    face: ['#1C2430', '#2A3644', '#3B4A5E', '#4E6077', '#687C94', '#8BA0B8', '#B6C6D8'],
    accent: '#FF9F7A',
    secondary: '#7FD1C1',
    cyan: '#C084FC',
    glow: '#FF9F7A',
    icon: '#8B949E',
    iconHover: '#FF9F7A',
    langShades: ['#FF9F7A', '#7FD1C1', '#C084FC', '#FFB88F', '#A8E6DB', '#D8B4FE'],
    pac: '#F0D95C',
    scan: '#000000',
    scanOpacity: 0.12,
    gridOpacity: 0.22,
    vigOpacity: 0.1,
    noiseOpacity: 0.03,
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
  NumPy: 'siNumpy',
  Pandas: 'siPandas',
  Matplotlib: 'matplotlib',
  Seaborn: 'seaborn',
  React: 'siReact',
  'Next.js': 'siNextdotjs',
  'Node.js': 'siNodedotjs',
  Git: 'siGit',
  GitHub: 'siGithub',
  HTML5: 'siHtml5',
  CSS: 'siCss',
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
// Simple filled 24x24 glyphs for tools without a Simple Icons entry.
const CUSTOM_ICONS = {
  matplotlib:
    '<path d="M3 3v18h18v-2H5V3zM7 13h3v5H7zm5-6h3v11h-3zm5 3h3v8h-3z" fill="currentColor"/>',
  seaborn:
    '<path d="M3 3v18h18v-2H5V3zm2.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm5-4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm5 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm4-8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" fill="currentColor"/>',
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
@keyframes drop{0%{opacity:0;transform:translateY(-16px)}5%{opacity:1;transform:translateY(3px)}7%{transform:scale(1) translateY(0)}86%{opacity:1;transform:translateY(0)}92%{opacity:0;transform:translateY(8px)}100%{opacity:0;transform:translateY(8px)}}
@keyframes flip{0%{opacity:0;transform:perspective(320px) rotateY(90deg)}5%{opacity:1;transform:perspective(320px) rotateY(0deg)}86%{opacity:1;transform:perspective(320px) rotateY(0deg)}92%{opacity:0;transform:perspective(320px) rotateY(-90deg)}100%{opacity:0;transform:perspective(320px) rotateY(-90deg)}}
@keyframes blink{0%,45%{opacity:1}50%,95%{opacity:0}100%{opacity:1}}
@keyframes pulseNode{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.22);opacity:.82}}
@keyframes edgeGlow{0%,100%{opacity:.14}50%{opacity:.34}}
@keyframes waveShimmer{0%,100%{opacity:0}45%{opacity:.24}55%{opacity:.24}}
@keyframes sheen{0%{transform:translateX(-220px);opacity:0}8%{opacity:.6}42%{transform:translateX(860px);opacity:.6}50%,100%{transform:translateX(860px);opacity:0}}
@keyframes nudge{0%,100%{transform:translateX(0);opacity:.45}50%{transform:translateX(6px);opacity:1}}
`;

class Card {
  constructor(w, h, mode, dur, label, { sample = false } = {}) {
    this.w = w;
    this.h = h;
    this.mode = mode;
    this.p = PAL[mode];
    this.dur = Math.round(dur * 0.8);
    this.label = label;
    this.sample = sample;
    this.parts = [];
    this.chars = new Set();
    this.defs = [];
    this.extraCss = '';
    // Transparent card base: the GitHub canvas (#0D1117 dark / #FFFFFF light) shows through.
    this.rect(0.75, 0.75, w - 1.5, h - 1.5, { rx: 24, fill: 'none', stroke: this.p.border, sw: 1.5 });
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
          if (s.cls) ta.push(`class="${s.cls}"`);
          return `<tspan${ta.length ? ' ' + ta.join(' ') : ''}>${esc(s.t)}</tspan>`;
        })
        .join('');
    }
    this.parts.push(`<text ${a.join(' ')}>${body}</text>`);
  }
  sampleBadge(xRight = this.w - 40, y = 56) {
    if (!this.sample) return;
    const t = 'DEMO / SAMPLE';
    const bw = t.length * 7.2 + 24;
    this.rect(xRight - bw, y - 17, bw, 24, { rx: 12, fill: 'none', stroke: this.p.border });
    this.text(xRight - bw / 2, y, t, { size: 12, fill: this.p.sub, anchor: 'middle' });
  }
  title(label) {
    this.sq(40, 43, 12, this.p.accent, { rx: 3, cls: 'pulseNode', d: 0 });
    this.text(62, 56, label, { size: 15, weight: 700, fill: this.p.sub });
  }
  icon(key, label, x, y, size, color) {
    // Monochrome icon: the colour comes from `color` on the group, so a hover
    // rule can switch it to the Arctic blue accent.
    this.raw(`<g class="ic" style="color:${color}">`);
    const icon = key ? SI[key] : null;
    if (key && CUSTOM_ICONS[key]) {
      this.raw(
        `<g transform="translate(${r(x)} ${r(y)}) scale(${r(size / 24)})">${CUSTOM_ICONS[key]}</g>`
      );
    } else if (icon && icon.path) {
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
    // Faint pixel grid, CRT scanlines, fine monochromatic noise, and subtle vignette.
    this.defs.push(
      `<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="${p.scan}" opacity="${p.scanOpacity}"/></pattern>`,
      `<pattern id="pgrid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="${p.border}" stroke-width="1" opacity="${p.gridOpacity}"/></pattern>`,
      `<pattern id="noise" width="24" height="24" patternUnits="userSpaceOnUse"><rect x="2" y="3" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/><rect x="13" y="7" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/><rect x="7" y="15" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/><rect x="19" y="12" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/><rect x="11" y="21" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/><rect x="22" y="2" width="1" height="1" fill="${p.text}" opacity="${p.noiseOpacity}"/></pattern>`,
      `<radialGradient id="vig" cx="50%" cy="50%" r="72%"><stop offset="55%" stop-color="#000000" stop-opacity="0"/><stop offset="100%" stop-color="#000000" stop-opacity="${p.vigOpacity}"/></radialGradient>`
    );
    const overlays =
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#pgrid)"/>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#noise)"/>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#scan)"/>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="23" fill="url(#vig)"/>` +
      `<rect class="cardGlow" x="2" y="2" width="${this.w - 4}" height="${this.h - 4}" rx="22" fill="none" stroke="${p.glow}" stroke-width="1" opacity="0.22"/>`;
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
    `.sq,.fade,.drop,.flip{transform-box:fill-box;transform-origin:center;animation-duration:${dur}ms;animation-timing-function:linear;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-delay:calc(var(--d,0ms)*0.8)}` +
    `.sq{animation-name:pop}.fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}` +
    `.cur{animation:blink 720ms steps(1,end) infinite}` +
    `.pulseNode{transform-box:fill-box;transform-origin:center;animation:pulseNode 1440ms ease-in-out infinite;animation-delay:calc(var(--d,0ms)*0.8)}` +
    `.cardGlow{animation:edgeGlow 4160ms ease-in-out infinite}` +
    KEYFRAMES +
    extra +
    `@media (prefers-reduced-motion:reduce){.cardGlow{animation:none!important}}`
  );
}

// ---------- data (real only; demo is opt-in with PROFILE_DEMO=1) ----------
const DEMO = process.env.PROFILE_DEMO === '1';
const fail = (msg) => {
  throw new Error(msg);
};
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CP_DATA_FILE = path.join(PROFILE, 'data', 'cp.json');
function fmtStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}
function validateGithubData(d) {
  if (!d || typeof d !== 'object') fail('github.json is not an object');
  if (d.isSample !== false) fail('github.json holds sample data; run node profile/fetch.mjs with GITHUB_TOKEN');
  if (!ISO_TS.test(String(d.fetchedAt))) fail('github.json: fetchedAt is invalid');
  if (!d.stats) fail('github.json: stats missing');
  for (const k of ['commits', 'prs', 'issues', 'stars', 'repos', 'followers']) {
    if (!isNum(d.stats[k])) fail(`github.json: stats.${k} is invalid`);
  }
  if (!d.calendar || !Array.isArray(d.calendar.weeks) || !d.calendar.weeks.length) fail('github.json: calendar.weeks missing');
  if (!isNum(d.calendar.total)) fail('github.json: calendar.total is invalid');
  for (const week of d.calendar.weeks) {
    for (const day of week) {
      if (!DAY_RE.test(String(day.date)) || !isNum(day.count) || day.level < 0 || day.level > 4) fail('github.json: invalid calendar day');
    }
  }
  if (!d.languages || typeof d.languages !== 'object') fail('github.json: languages missing');
  let totalBytes = 0;
  for (const [name, bytes] of Object.entries(d.languages)) {
    if (!isNum(bytes)) fail(`github.json: language ${name} is invalid`);
    totalBytes += bytes;
  }
  if (!(totalBytes > 0)) fail('github.json: no language bytes');
  if (!Array.isArray(d.commits) || !d.commits.length) fail('github.json: commits missing');
  for (const c of d.commits) {
    if (!/^[0-9a-f]{7}$/.test(String(c.sha)) || !String(c.message || '').trim() || !ISO_TS.test(String(c.date))) {
      fail('github.json: invalid commit entry');
    }
  }
  if (!Array.isArray(d.projects) || !d.projects.length) fail('github.json: projects missing');
  for (const p of d.projects) {
    if (!String(p.name || '') || !/^https:\/\/github\.com\//.test(String(p.url || '')) || !isNum(p.stars)) {
      fail('github.json: invalid project entry');
    }
  }
  return d;
}
function validateCpData(d) {
  if (!d || typeof d !== 'object') fail('cp.json is not an object');
  if (d.isSample !== false) fail('cp.json holds sample data; run node profile/fetch.mjs');
  if (!ISO_TS.test(String(d.fetchedAt))) fail('cp.json: fetchedAt is invalid');
  for (const k of ['rating', 'maxRating', 'contests', 'solved']) {
    if (!isNum(d[k])) fail(`cp.json: ${k} is invalid`);
  }
  if (!String(d.handle || '')) fail('cp.json: handle missing');
  if (!Array.isArray(d.ratingHistory) || !Array.isArray(d.submissions)) fail('cp.json: history or submissions missing');
  for (const h of d.ratingHistory) {
    if (!isNum(h.rating) || typeof h.contest !== 'string') fail('cp.json: invalid rating history entry');
  }
  for (const s of d.submissions) {
    if (!isNum(s.date) || typeof s.verdict !== 'string') fail('cp.json: invalid submission entry');
  }
  return d;
}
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
  const now = new Date().toISOString();
  return {
    isSample: true,
    fetchedAt: now,
    stats: { commits: 420, prs: 38, issues: 12, stars: 14, repos: 6, followers: 9 },
    languages: { Python: 42000, TypeScript: 24000, JavaScript: 18000, 'C++': 10000, HTML: 3000, CSS: 3000 },
    calendar: { total: days.reduce((s, d) => s + d.count, 0), weeks },
    commits: [
      { sha: '0000004', message: 'DEMO: sample commit, not a real commit', date: now },
      { sha: '0000003', message: 'DEMO: sample commit, not a real commit', date: now },
      { sha: '0000002', message: 'DEMO: sample commit, not a real commit', date: now },
    ],
    projects: (cfg.featuredRepos || []).map((name) => ({
      name,
      url: `https://github.com/${cfg.username}/${name}`,
      description: 'DEMO: project description is loaded from GitHub by the workflow.',
      language: 'Demo',
      tags: ['demo'],
      stars: 0,
      demoUrl: '',
      isSample: true,
    })),
  };
}
function sampleCpData() {
  return {
    isSample: true,
    handle: cfg.codeforcesHandle || 'demo',
    rating: 0,
    maxRating: 0,
    rank: 'demo',
    maxRank: 'demo',
    contests: 0,
    solved: 0,
    ratingHistory: [],
    submissions: [],
    fetchedAt: new Date().toISOString(),
  };
}
function loadData() {
  if (DEMO) return sampleData();
  if (!fs.existsSync(DATA_FILE)) fail(`Missing ${path.relative(ROOT, DATA_FILE)}. Run "npm run fetch" with GITHUB_TOKEN, or set PROFILE_DEMO=1 for a local demo.`);
  let d;
  try {
    d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    fail(`Could not parse github.json: ${e.message}`);
  }
  return validateGithubData(d);
}
function loadCpData() {
  if (DEMO) return sampleCpData();
  if (!fs.existsSync(CP_DATA_FILE)) fail(`Missing ${path.relative(ROOT, CP_DATA_FILE)}. Run "npm run fetch" first, or set PROFILE_DEMO=1 for a local demo.`);
  let d;
  try {
    d = JSON.parse(fs.readFileSync(CP_DATA_FILE, 'utf8'));
  } catch (e) {
    fail(`Could not parse cp.json: ${e.message}`);
  }
  return validateCpData(d);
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
// Language colours stay in the Arctic blue and cyan family so every card matches.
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
async function cardHeader(mode, av) {
  const W = 1280;
  const H = 520;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 12000, `Header: ${cfg.fullName} in pixel squares, eaten by Pac-Man`, { sample: DEMO });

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
      // Static squares: 1,600 looping pop animations made the header heavy on desktop.
      c.rect(ax + gx * step, ay + gy * step, cell, cell, { rx: 1.5, fill });
    }
  }

  // One light sweep across the portrait keeps it alive without 1,600 per-square loops.
  const portraitW = 40 * step - 1;
  c.defs.push(
    `<clipPath id="portraitClip"><rect x="${ax}" y="${ay}" width="${portraitW}" height="${portraitW}" rx="4"/></clipPath>` +
      `<linearGradient id="portraitSweepGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${p.glow}" stop-opacity=".42"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></linearGradient>`
  );
  c.extraCss +=
    `@keyframes portraitSweep{0%{transform:translateX(-120px);opacity:0}8%{opacity:.85}74%{transform:translateX(${portraitW + 40}px);opacity:.85}82%,100%{transform:translateX(${portraitW + 40}px);opacity:0}}` +
    `.portraitSweep{animation:portraitSweep 4960ms linear infinite}`;
  c.raw(
    `<g clip-path="url(#portraitClip)"><rect class="portraitSweep" x="${ax}" y="${ay}" width="110" height="${portraitW}" fill="url(#portraitSweepGrad)" opacity="0"/></g>`
  );

  // Delicate corner brackets around the 40x40 portrait.
  const bx0 = ax - 10;
  const by0 = ay - 10;
  const bx1 = ax + 40 * step - 1 + 10;
  const by1 = ay + 40 * step - 1 + 10;
  const bl = 14;
  c.raw(
    `<path d="M${r(bx0)} ${r(by0 + bl)}V${r(by0)}H${r(bx0 + bl)} M${r(bx1 - bl)} ${r(by0)}H${r(bx1)}V${r(by0 + bl)} M${r(bx0)} ${r(by1 - bl)}V${r(by1)}H${r(bx0 + bl)} M${r(bx1 - bl)} ${r(by1)}H${r(bx1)}V${r(by1 - bl)}" fill="none" stroke="${p.secondary}" stroke-width="1.5" stroke-linecap="square" opacity="0.85"/>`
  );

  // Full name, split into balanced lines. Never truncate: every character must have a glyph.
  const lines = String(cfg.fullName || '').toUpperCase().split(/\s+/).filter(Boolean);
  if (!lines.length) fail('config.json: fullName is empty');
  for (const line of lines) {
    for (const ch of line) if (!GLYPHS[ch]) fail(`config.json: fullName has an unsupported character "${ch}"`);
  }
  const LINE_GAP = 2;
  const padCols = 3;
  const padRows = 2;
  const maxCols = Math.max(...lines.map((line) => line.length * 6 - 1));
  const cols = maxCols + padCols * 2;
  const rows = padRows * 2 + lines.length * 7 + (lines.length - 1) * LINE_GAP;
  const areaX = 400;
  const areaW = W - areaX - 40;
  const gap = 4;
  let cellSize = 12;
  while (cellSize > 6 && (cols * (cellSize + gap) - gap > areaW || rows * (cellSize + gap) - gap > 400)) cellSize--;
  if (cols * (cellSize + gap) - gap > areaW) fail('Full name is too wide for the header');
  const gstep = cellSize + gap;
  const gridW = cols * gstep - gap;
  const gx0 = areaX + Math.round((areaW - gridW) / 2);
  const gy0 = 58;

  // Mark the letter cells of every line; lines are centered under each other.
  const isLetter = Array.from({ length: rows }, () => new Array(cols).fill(false));
  const letterCells = [];
  const lineRows = new Set();
  lines.forEach((line, li) => {
    const lineCols = line.length * 6 - 1;
    const startCol = padCols + Math.floor((maxCols - lineCols) / 2);
    const startRow = padRows + li * (7 + LINE_GAP);
    for (let ry = 0; ry < 7; ry++) lineRows.add(startRow + ry);
    for (let ci = 0; ci < line.length; ci++) {
      const glyph = GLYPHS[line[ci]];
      for (let ry = 0; ry < 7; ry++) {
        for (let cx = 0; cx < 5; cx++) {
          if (!glyph[ry][cx]) continue;
          const row = startRow + ry;
          const col = startCol + ci * 6 + cx;
          isLetter[row][col] = true;
          letterCells.push({ row, col });
        }
      }
    }
  });
  if (!letterCells.length) fail('Header has no letter cells');
  c.raw(`<desc>Full name: ${esc(lines.join(' '))}. ${letterCells.length} letter squares.</desc>`);

  // Contribution field: a quiet square grid under everything; random squares only in the padding rows.
  const rand = mulberry32(7);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let fill = p.empty;
      if (!lineRows.has(row)) {
        const v = rand();
        fill = v < 0.62 ? p.ramp[0] : p.ramp[1];
      }
      c.sq(gx0 + col * gstep, gy0 + row * gstep, cellSize, fill, { rx: 2.5, cls: '' });
    }
  }

  // Pac-Man path: snake across both name lines. Line 1 ends on the right;
  // line 2 starts on the right, so it reverses with no jump across the grid.
  const pacStart = 720;
  const colStepMs = 12;
  const rowDropMs = 56;
  const rowGapMs = 22;
  const sweepStartCol = padCols - 2;
  const sweepEndCol = padCols + maxCols + 2;
  const segs = [];
  const segByRow = new Map();
  let cursorT = pacStart;
  let ltr = true;
  for (let li = 0; li < lines.length; li++) {
    const startRow = padRows + li * (7 + LINE_GAP);
    for (let nr = 0; nr < 7; nr++) {
      const row = startRow + nr;
      const cStart = ltr ? sweepStartCol : sweepEndCol;
      const cEnd = ltr ? sweepEndCol : sweepStartCol;
      const t0 = cursorT;
      const t1 = t0 + (sweepEndCol - sweepStartCol) * colStepMs;
      const seg = { row, ltr, cStart, cEnd, t0, t1 };
      segs.push(seg);
      segByRow.set(row, seg);
      cursorT = t1 + (nr < 6 ? rowDropMs : li < lines.length - 1 ? (LINE_GAP + 1) * rowGapMs : 0);
      ltr = !ltr;
    }
  }
  const eatEndT = segs[segs.length - 1].t1;
  const respawnStartT = eatEndT + 144;
  const pct = (ms) => Math.max(0, Math.min(100, (ms / c.dur) * 100)).toFixed(3) + '%';
  const pacX = (col) => col * gstep + cellSize / 2;
  const pacY = (row) => row * gstep + cellSize / 2;
  const maxStagger = (rows - 1 - padRows) * 6 + (cols - 1 - padCols) * 8;
  if (respawnStartT + maxStagger + 260 > c.dur - 120) fail('Header animation timing overflows the loop');

  // Pac-Man position and facing: moves row by row, drops to the next row, exits after the last row.
  const pmStops = [];
  const first = segs[0];
  const firstSx = first.ltr ? 1 : -1;
  pmStops.push(`0%{transform:translate(${r(pacX(first.cStart))}px,${r(pacY(first.row))}px) scaleX(${firstSx});opacity:0}`);
  pmStops.push(`${pct(pacStart - 112)}{transform:translate(${r(pacX(first.cStart))}px,${r(pacY(first.row))}px) scaleX(${firstSx});opacity:0}`);
  pmStops.push(`${pct(pacStart - 8)}{transform:translate(${r(pacX(first.cStart))}px,${r(pacY(first.row))}px) scaleX(${firstSx});opacity:1}`);
  segs.forEach((seg) => {
    const sx = seg.ltr ? 1 : -1;
    pmStops.push(`${pct(seg.t0)}{transform:translate(${r(pacX(seg.cStart))}px,${r(pacY(seg.row))}px) scaleX(${sx});opacity:1}`);
    pmStops.push(`${pct(seg.t1)}{transform:translate(${r(pacX(seg.cEnd))}px,${r(pacY(seg.row))}px) scaleX(${sx});opacity:1}`);
  });
  const last = segs[segs.length - 1];
  const lsx = last.ltr ? 1 : -1;
  const exitCol = last.ltr ? sweepEndCol + 3 : sweepStartCol - 3;
  pmStops.push(`${pct(eatEndT + 88)}{transform:translate(${r(pacX(exitCol))}px,${r(pacY(last.row))}px) scaleX(${lsx});opacity:1}`);
  pmStops.push(`${pct(eatEndT + 176)}{transform:translate(${r(pacX(exitCol))}px,${r(pacY(last.row))}px) scaleX(${lsx});opacity:0}`);
  pmStops.push(`100%{transform:translate(${r(pacX(exitCol))}px,${r(pacY(last.row))}px) scaleX(${lsx});opacity:0}`);
  c.extraCss +=
    `@keyframes pacMove{${pmStops.join('')}}` +
    `@keyframes jawTop{0%,100%{transform:rotate(0deg)}50%{transform:rotate(-34deg)}}` +
    `@keyframes jawBot{0%,100%{transform:rotate(0deg)}50%{transform:rotate(34deg)}}` +
    `.pacMove{animation:pacMove ${c.dur}ms linear infinite;opacity:0}` +
    `.jawTop{transform-origin:0 0;animation:jawTop 140ms ease-in-out infinite}` +
    `.jawBot{transform-origin:0 0;animation:jawBot 140ms ease-in-out infinite}`;

  // Letter squares: visible, disappear exactly when Pac-Man reaches them, then respawn.
  let keyCss = '';
  for (const { row, col } of letterCells) {
    const seg = segByRow.get(row);
    if (!seg) fail('Header: letter row missing from the Pac-Man path');
    const eatMs = seg.t0 + Math.abs(col - seg.cStart) * colStepMs;
    const respMs = respawnStartT + (row - padRows) * 6 + Math.max(0, col - padCols) * 8;
    const id = `e${row}c${col}`;
    keyCss +=
      `@keyframes ${id}{` +
      `0%{opacity:1;transform:scale(1)}` +
      `${pct(Math.max(1, eatMs - 19))}{opacity:1;transform:scale(1)}` +
      `${pct(eatMs)}{opacity:0;transform:scale(.15)}` +
      `${pct(respMs)}{opacity:0;transform:scale(.15)}` +
      `${pct(respMs + 104)}{opacity:1;transform:scale(1.12)}` +
      `${pct(respMs + 230)}{opacity:1;transform:scale(1)}` +
      `100%{opacity:1;transform:scale(1)}}` +
      `.${id}{transform-box:fill-box;transform-origin:center;animation:${id} ${c.dur}ms linear infinite}`;
  }

  // Pellets: small collectible dots on every empty cell of the path. They vanish when Pac-Man passes.
  let pelletSvg = '';
  for (const seg of segs) {
    for (let col = sweepStartCol; col <= sweepEndCol; col++) {
      if (col < 0 || col >= cols || isLetter[seg.row][col]) continue;
      const eatMs = seg.t0 + Math.abs(col - seg.cStart) * colStepMs;
      const respMs = respawnStartT + (seg.row - padRows) * 8 + Math.max(0, col - padCols) * 10;
      const id = `p${seg.row}c${col}`;
      keyCss +=
        `@keyframes ${id}{0%{opacity:.55}${pct(Math.max(1, eatMs - 10))}{opacity:.55}${pct(eatMs)}{opacity:0}${pct(respMs)}{opacity:0}${pct(respMs + 140)}{opacity:.55}100%{opacity:.55}}` +
        `.${id}{animation:${id} ${c.dur}ms linear infinite}`;
      pelletSvg += `<circle class="pl ${id}" cx="${r(gx0 + col * gstep + cellSize / 2)}" cy="${r(gy0 + seg.row * gstep + cellSize / 2)}" r="${r(cellSize * 0.18)}" fill="${p.cyan}" opacity="0.55"/>`;
    }
  }
  c.extraCss += keyCss;

  // Subtle blue phosphor glow behind the name, pellets and Pac-Man.
  c.defs.push(
    `<filter id="nameGlow" x="-15%" y="-40%" width="130%" height="180%"><feGaussianBlur stdDeviation="2.4" result="b"/><feComponentTransfer in="b" result="bb"><feFuncA type="linear" slope="0.8"/></feComponentTransfer><feMerge><feMergeNode in="bb"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  );
  c.open('filter="url(#nameGlow)"');
  // Lit name squares.
  const nameColor = p.accent;
  for (const { row, col } of letterCells) {
    c.raw(
      `<rect class="nm e${row}c${col}" x="${r(gx0 + col * gstep)}" y="${r(gy0 + row * gstep)}" width="${cellSize}" height="${cellSize}" rx="2.5" fill="${nameColor}"/>`
    );
  }
  c.raw(pelletSvg);

  // Pac-Man inside the grid coordinate space: two animated jaws and a visible eye.
  const pr = r(cellSize * 0.92);
  const pacFill = p.pac;
  const eyeFill = '#0D1117';
  c.open(`transform="translate(${gx0},${gy0})"`);
  c.open('class="pacMove" transform="translate(-999,-999)"');
  c.raw(`<g class="jawTop"><path d="M-${pr} 0 A${pr} ${pr} 0 0 1 ${pr} 0 L0 0 Z" fill="${pacFill}"/><circle cx="${r(pr * 0.28)}" cy="${r(-pr * 0.44)}" r="${r(pr * 0.22)}" fill="${eyeFill}"/></g>`);
  c.raw(`<g class="jawBot"><path d="M${pr} 0 A${pr} ${pr} 0 0 1 -${pr} 0 L0 0 Z" fill="${pacFill}"/></g>`);
  c.close();
  c.close();
  c.close();

  // Role and location centered under the name grid.
  const centerX = areaX + areaW / 2;
  c.text(centerX, 444, [
    { t: cfg.role },
    { t: ' _', fill: p.cyan, cls: 'cur' },
  ], { size: 21, fill: p.sub, anchor: 'middle', cls: 'fade', d: 700 });
  c.text(centerX, 482, cfg.location, { size: 16, fill: p.sub, anchor: 'middle', cls: 'fade', d: 800 });

  return c.build();
}

async function cardAbout(data, mode) {
  const W = 1280;
  const H = 320;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 10500, 'About me as my real recent git commits', { sample: data.isSample });
  c.title('about');
  c.sampleBadge();
  const commits = (data.commits || []).slice(0, 5);
  if (!commits.length) {
    // Manual fallback when a genuine commit feed is not available.
    c.text(44, 100, 'CURRENTLY WORKING ON (manually maintained)', { size: 15, weight: 700, fill: p.sub, cls: 'fade', d: 100 });
    (cfg.currentlyWorkingOn || []).slice(0, 4).forEach((item, i) => {
      const y = 146 + i * 42;
      c.sq(48, y - 12, 9, p.accent, { rx: 2, cls: 'sq', d: 180 + i * 140 });
      c.text(76, y, item, { size: 17, fill: p.text, cls: 'fade', d: 200 + i * 140 });
    });
    return c.build();
  }
  c.text(44, 100, [
    { t: '$ git log --graph --oneline -5' },
    { t: ' _', fill: p.cyan, cls: 'cur' },
  ], { size: 17, fill: p.sub, cls: 'fade', d: 100 });

  const startY = 144;
  const rowH = 42;
  const lastY = startY + (commits.length - 1) * rowH;
  const nodeX = 54;
  // Branch line: a column of small squares drawing down.
  let bi = 0;
  for (let y = startY - 14; y <= lastY + 14; y += 10, bi++) {
    c.sq(nodeX, y, 6, p.secondary, { rx: 1.5, d: 160 + bi * 55 });
  }
  // A small blue packet travels down the branch line, like a git fetch in progress.
  const packetTravel = (commits.length - 1) * rowH + 28;
  c.extraCss +=
    `@keyframes branchTravel{0%{transform:translateY(0);opacity:0}8%{opacity:1}88%{opacity:1}100%{transform:translateY(${packetTravel}px);opacity:0}}` +
    `.branchPacket{animation:branchTravel 3360ms linear infinite}`;
  c.raw(`<rect class="branchPacket" x="${nodeX + 9}" y="${startY - 14}" width="6" height="6" rx="1.5" fill="${p.cyan}" opacity="0"/>`);
  commits.forEach((commit, i) => {
    const y = startY + i * rowH;
    const d = 240 + i * 150;
    const isHead = i === 0;
    c.sq(nodeX - 6, y - 7, 12, p.accent, { rx: 3, cls: isHead ? 'sq pulseNode' : 'sq', d });
    c.text(84, y + 1, String(commit.sha).slice(0, 7), { size: 17, weight: 700, fill: p.accent, cls: 'fade', d });
    const fullMsg = String(commit.message || '');
    const msg = [{ t: fullMsg.length > 80 ? fullMsg.slice(0, 78) + '..' : fullMsg }];
    if (isHead) msg.push({ t: ' (HEAD -> main)', fill: p.cyan });
    c.text(196, y + 1, msg, { size: 17, fill: p.text, cls: 'fade', d: d + 30 });
    const date = String(commit.date || '');
    c.text(1240, y + 1, date.slice(0, 10), { size: 15, fill: p.sub, anchor: 'end', cls: 'fade', d: d + 30 });
  });
  return c.build();
}

async function cardCp(cp, mode) {
  const W = 1280;
  const H = 370;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11500, 'Competitive programming stats from the Codeforces API and cpp-journey', { sample: cp.isSample });
  c.title('cp stats');
  c.sampleBadge();
  c.text(146, 56, `codeforces @${cp.handle || cfg.codeforcesHandle} · source: ${cp.source || 'Codeforces API'} · ${cp.pipeline || 'cpp-journey'}`, { size: 14, fill: p.sub });
  if (!cp.isSample) {
    const ut = `Updated ${fmtStamp(cp.fetchedAt)}`;
    const bw = ut.length * 8.2 + 28;
    c.rect(W - 40 - bw, 38, bw, 27, { rx: 13.5, fill: 'none', stroke: p.border });
    c.text(W - 40 - bw / 2, 56.5, ut, { size: 13, fill: p.sub, anchor: 'middle' });
  }

  // 4 KPI tiles across the top.
  const hist = Array.isArray(cp.ratingHistory) ? cp.ratingHistory : [];
  const lastDelta = hist.length ? hist[hist.length - 1].change : 0;
  const lastDeltaStr = `${lastDelta >= 0 ? '+' : ''}${lastDelta} last contest`;
  const kpis = [
    { label: 'rating', value: String(cp.rating ?? 0), sub: cp.rank || 'unrated', hi: true },
    { label: 'max rating', value: String(cp.maxRating ?? 0), sub: `max: ${cp.maxRank || 'unrated'}` },
    { label: 'solved', value: String(cp.solved ?? 0), sub: 'Codeforces only' },
    { label: 'contests', value: String(cp.contests ?? 0), sub: lastDeltaStr },
  ];
  const kw = 286;
  const kh = 84;
  const kgap = 18;
  kpis.forEach((k, i) => {
    const x = 40 + i * (kw + kgap);
    const y = 78;
    c.open(`class="flip" style="--d:${100 + i * 110}ms"`);
    c.rect(x, y, kw, kh, { rx: 14, fill: p.tile, stroke: p.border });
    c.text(x + 20, y + 26, k.label, { size: 14, fill: p.sub });
    c.text(x + 20, y + 58, k.value, { size: 32, weight: 700, fill: k.hi ? p.accent : p.text });
    c.text(x + kw - 18, y + 56, k.sub, { size: 13, fill: p.sub, anchor: 'end' });
    c.close();
  });

  // Bottom-left: Rating progression chart.
  const gx = 40;
  const gy = 180;
  const gw = 720;
  const gh = 152;
  c.rect(gx, gy, gw, gh, { rx: 14, fill: p.tile, stroke: p.border });
  c.text(gx + 22, gy + 27, [
    { t: '$ rating --history' },
    { t: ' _', fill: p.cyan, cls: 'cur' },
  ], { size: 15, fill: p.sub, cls: 'fade', d: 350 });

  if (hist.length >= 2) {
    const px0 = gx + 62;
    const px1 = gx + gw - 40;
    const plotX0 = px0 + 34;
    const plotX1 = px1 - 12;
    const py0 = gy + 52;
    const py1 = gy + gh - 34;
    const minR = Math.floor(Math.min(...hist.map((h) => h.rating)) / 100) * 100 - 100;
    const maxR = Math.ceil(Math.max(...hist.map((h) => h.rating)) / 100) * 100 + 100;
    const span = Math.max(100, maxR - minR);
    // Horizontal guide lines.
    [0, 0.5, 1].forEach((t) => {
      const ly = py1 - t * (py1 - py0);
      const val = Math.round(minR + t * span);
      c.raw(`<line x1="${px0}" y1="${r(ly)}" x2="${px1}" y2="${r(ly)}" stroke="${p.border}" stroke-dasharray="3 4"/>`);
      c.text(px0 - 12, ly + 4, String(val), { size: 11, fill: p.sub, anchor: 'end' });
    });
    const pts = hist.map((h, i) => ({
      x: plotX0 + (i / (hist.length - 1)) * (plotX1 - plotX0),
      y: py1 - ((h.rating - minR) / span) * (py1 - py0),
      ...h,
    }));
    const dPath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${r(pt.x)} ${r(pt.y)}`).join(' ');
    const areaPath = `${dPath} L${r(pts[pts.length - 1].x)} ${py1} L${r(pts[0].x)} ${py1} Z`;
    const drawStart = 0.06 * c.dur;
    const drawEnd = 0.15 * c.dur;
    c.raw(`<path class="fade" style="--d:${Math.round(drawStart)}ms" d="${areaPath}" fill="${p.accent}" opacity="0.1"/>`);
    c.raw(`<path class="cpLine" pathLength="1" d="${dPath}" fill="none" stroke="${p.accent}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`);
    c.extraCss +=
      `@keyframes cpLine{0%{stroke-dashoffset:1;opacity:0}6%{opacity:1;stroke-dashoffset:1}15%{stroke-dashoffset:0;opacity:1}86%{opacity:1;stroke-dashoffset:0}92%{opacity:0;stroke-dashoffset:0}100%{opacity:0;stroke-dashoffset:1}}` +
      `.cpLine{stroke-dasharray:1;animation:cpLine ${c.dur}ms linear infinite}`;
    pts.forEach((pt, i) => {
      const isLast = i === pts.length - 1;
      const d = Math.round(drawStart + (i / Math.max(1, hist.length - 1)) * (drawEnd - drawStart)) - 40;
      c.sq(pt.x - 5, pt.y - 5, 10, isLast ? p.cyan : p.secondary, {
        rx: 2.5,
        cls: isLast ? 'sq pulseNode' : 'sq',
        d,
      });
      c.text(pt.x, pt.y - 12, String(pt.rating), { size: 13, weight: 700, fill: p.text, anchor: 'middle', cls: 'fade', d: d + 40 });
      const shortName = String(pt.contest || '')
        .replace(/Educational Codeforces Round /i, 'Edu ')
        .replace(/Codeforces Round /i, 'R')
        .replace(/\s*\(.*?\)/g, '')
        .trim();
      c.text(pt.x, py1 + 19, shortName, { size: 12, fill: p.sub, anchor: 'middle', cls: 'fade', d: d + 40 });
    });
  } else {
    c.text(gx + gw / 2, gy + gh / 2 + 6, 'No rated contests yet', {
      size: 13,
      fill: p.sub,
      anchor: 'middle',
    });
  }

  // Bottom-right: Submission verdicts bar breakdown as rows of squares.
  const vx = 778;
  const vy = 180;
  const vw = 462;
  const vh = 152;
  c.rect(vx, vy, vw, vh, { rx: 14, fill: p.tile, stroke: p.border });
  const subs = Array.isArray(cp.submissions) ? cp.submissions : [];
  const totalSubs = subs.length;
  const ac = subs.filter((s) => s.verdict === 'OK').length;
  const wa = subs.filter((s) => s.verdict === 'WRONG_ANSWER').length;
  const other = Math.max(0, totalSubs - ac - wa);
  c.raw(`<circle class="pulseNode" style="--d:400ms" cx="${vx + 16}" cy="${vy + 22}" r="3.2" fill="${p.cyan}" opacity="0.9"/>`);
  c.text(vx + 28, vy + 27, `verdicts (${totalSubs} recent)`, { size: 15, fill: p.sub, cls: 'fade', d: 400 });

  const bars = [
    { label: 'AC', count: ac, color: p.ramp[4] },
    { label: 'WA', count: wa, color: p.ramp[3] },
    { label: 'TLE/CE', count: other, color: p.ramp[2] },
  ];
  const maxCells = 24;
  const cellS = 10;
  const cellG = 3;
  bars.forEach((b, bi) => {
    const rowY = vy + 56 + bi * 32;
    const pctVal = totalSubs ? Math.round((b.count / totalSubs) * 100) : 0;
    const filled = totalSubs ? Math.max(b.count ? 1 : 0, Math.round((b.count / totalSubs) * maxCells)) : 0;
    c.text(vx + 22, rowY + 9, b.label, { size: 14, weight: 700, fill: p.text });
    for (let k = 0; k < maxCells; k++) {
      c.sq(vx + 86 + k * (cellS + cellG), rowY - 1, cellS, k < filled ? b.color : p.empty, {
        rx: 2,
        d: 500 + bi * 120 + k * 28,
      });
    }
    c.text(vx + vw - 22, rowY + 9, `${b.count} (${pctVal}%)`, { size: 13, fill: p.sub, anchor: 'end' });
  });

  return c.build();
}

async function cardStats(data, mode) {
  const W = 630;
  const H = 380;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11000, 'GitHub stats as towers of blocks: commits, pull requests, issues, stars, repos and followers', {
    sample: data.isSample,
  });
  c.title('stats');
  c.sampleBadge();
  const items = [
    { label: 'commits', value: data.stats.commits, period: 'past 12 months' },
    { label: 'PRs', value: data.stats.prs, period: 'past 12 months' },
    { label: 'issues', value: data.stats.issues, period: 'past 12 months' },
    { label: 'stars', value: data.stats.stars, period: 'all time' },
    { label: 'repos', value: data.stats.repos, period: 'all time' },
    { label: 'followers', value: data.stats.followers, period: 'all time' },
  ];
  const baselineY = 282;
  const innerX = 40;
  const innerW = W - 80;
  const stepX = innerW / items.length;
  const towerW = 58;
  const blockH = 11;
  const blockStep = 14;
  const hMax = 156;
  const maxV = Math.max(1, ...items.map((it) => it.value || 0));
  c.rect(innerX, baselineY, innerW, 2, { rx: 1, fill: p.border });
  const towers = [];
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
    towers.push({ x: cx, y: n > 0 ? baselineY - blockH - (n - 1) * blockStep - 5 + 1.75 : baselineY - 4 });
    if (n > 0) {
      const topY = baselineY - blockH - (n - 1) * blockStep - 5;
      c.raw(`<rect class="pulseNode" style="--d:${i * 240}ms" x="${r(bx)}" y="${r(topY)}" width="${towerW}" height="3.5" rx="1.75" fill="${p.cyan}" opacity="0.9"/>`);
    }
    const numY = baselineY - (n > 0 ? n * blockStep : 0) - 12;
    c.text(cx, numY, String(v), { size: 26, weight: 700, fill: p.text, anchor: 'middle', cls: 'fade', d: 260 + i * 70 + n * 36 });
    c.text(cx, 318, it.label, { size: 16, weight: 700, fill: p.text, anchor: 'middle', cls: 'fade', d: 180 + i * 50 });
    c.text(cx, 339, it.period, { size: 10.5, fill: p.sub, anchor: 'middle', cls: 'fade', d: 180 + i * 50 });
  });
  // A small comet with a short trail hops across the tower caps, like the streak card.
  if (towers.length >= 2) {
    const n = towers.length;
    const dur = 5760;
    const seg = 100 / n;
    const tf = (t) => `translate(${r(t.x)}px,${r(t.y)}px)`;
    let stops = `0%{transform:${tf(towers[0])};opacity:0}`;
    stops += `1.5%{transform:${tf(towers[0])};opacity:1}`;
    towers.forEach((t, i) => {
      const t0 = i * seg;
      const hold = t0 + seg * 0.55;
      if (i > 0) stops += `${t0.toFixed(2)}%{transform:${tf(t)};opacity:1}`;
      stops += `${hold.toFixed(2)}%{transform:${tf(t)};opacity:1}`;
    });
    const fadeAt = Math.min(99.2, (n - 1) * seg + seg * 0.55 + 0.6);
    stops += `${fadeAt.toFixed(2)}%{transform:${tf(towers[n - 1])};opacity:1}`;
    stops += `100%{transform:${tf(towers[n - 1])};opacity:0}`;
    c.defs.push(
      `<filter id="sparkGlow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
    );
    c.extraCss +=
      `@keyframes statsSpark{${stops}}` +
      `.statsSpark{animation:statsSpark ${dur}ms linear infinite;opacity:0}` +
      `.statsSparkCore{transform-box:fill-box;transform-origin:center;animation:pulseNode 720ms ease-in-out infinite}`;
    c.raw(
      `<g class="statsSpark"><circle r="7" fill="${p.cyan}" opacity="0.2" filter="url(#sparkGlow)"/><circle class="statsSparkCore" r="2.6" fill="${p.text}"/></g>` +
        `<g class="statsSpark" style="animation-delay:-110ms"><circle r="1.8" fill="${p.cyan}" opacity="0.5"/></g>` +
        `<g class="statsSpark" style="animation-delay:-220ms"><circle r="1.4" fill="${p.cyan}" opacity="0.28"/></g>`
    );
  }
  c.text(40, 366, `Source: GitHub GraphQL · Updated ${fmtStamp(data.fetchedAt)}`, { size: 11, fill: p.sub, cls: 'fade', d: 500 });
  return c.build();
}

async function cardLanguages(data, mode) {
  const W = 630;
  const H = 380;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 12000, 'Languages: 100 squares, each one is 1 percent of my GitHub language bytes', {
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
  // A slow diagonal cyan shimmer keeps the language grid alive.
  squares.slice(0, 100).forEach((_, k) => {
    const col = k % 10;
    const row = Math.floor(k / 10);
    c.raw(
      `<rect class="langWave" x="${r(x0 + col * gstep + 2)}" y="${r(y0 + row * gstep + 2)}" width="${cell - 4}" height="${cell - 4}" rx="3" fill="${p.cyan}" opacity="0" style="--d:${(col + row) * 70}ms"/>`
    );
  });
  c.extraCss += `.langWave{animation:waveShimmer 3680ms ease-in-out infinite;animation-delay:calc(var(--d,0ms)*0.8)}`;
  const legendX = 336;
  shares.slice(0, 7).forEach((s, i) => {
    const y = 108 + i * 32;
    const d = 500 + i * 90;
    c.sq(legendX, y - 12, 12, colors.get(s.name), { rx: 3, d: 220 + 40 });
    const name = s.name.length > 17 ? s.name.slice(0, 15) + '..' : s.name;
    c.text(legendX + 22, y, name, { size: 17, weight: 700, fill: p.text, cls: 'fade', d });
    c.text(594, y, s.pct + '%', { size: 17, weight: 700, fill: p.sub, anchor: 'end', cls: 'fade', d });
  });
  c.text(40, 366, `Share of GitHub language bytes (public non-fork repos) · Updated ${fmtStamp(data.fetchedAt)}`, { size: 11, fill: p.sub, cls: 'fade', d: 500 });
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
  const longestCells = [];
  if (st.longest.start && st.longest.end) {
    let inStreak = false;
    weeks.forEach((week, wi) =>
      week.forEach((day, di) => {
        if (day.date === st.longest.start) inStreak = true;
        if (inStreak && day.count > 0) {
          longestDates.add(day.date);
          longestCells.push({ wi, di });
        }
        if (day.date === st.longest.end) inStreak = false;
      })
    );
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

  // Slow cyan scan line sweeps across the calendar; the latest active day pulses.
  const gridW = weeks.length * gstep - gap;
  const gridH = 7 * gstep - gap;
  c.defs.push(
    `<linearGradient id="streakSweep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.cyan}" stop-opacity="0"/><stop offset="0.5" stop-color="${p.cyan}" stop-opacity="0.5"/><stop offset="1" stop-color="${p.cyan}" stop-opacity="0"/></linearGradient>`
  );
  c.extraCss +=
    `@keyframes streakScan{0%{transform:translateX(0);opacity:0}6%{opacity:.5}68%{transform:translateX(${gridW - 34}px);opacity:.5}78%,100%{transform:translateX(${gridW - 34}px);opacity:0}}` +
    `.streakScan{animation:streakScan 5600ms linear infinite}`;
  c.raw(`<rect class="streakScan" x="${x0}" y="${y0 - 4}" width="34" height="${gridH + 8}" fill="url(#streakSweep)" opacity="0"/>`);

  // A glowing comet hops from day to day along the longest streak, with a short trail.
  if (longestCells.length >= 2) {
    const n = longestCells.length;
    const dur = Math.min(8800, Math.max(4000, Math.round(n * 260 * 0.8)));
    const seg = 100 / n;
    const pos = (cel) => [r(x0 + cel.wi * gstep + cell / 2), r(y0 + cel.di * gstep + cell / 2)];
    const tf = (cel) => {
      const [x, y] = pos(cel);
      return `translate(${x}px,${y}px)`;
    };
    let stops = `0%{transform:${tf(longestCells[0])};opacity:0}`;
    stops += `1.5%{transform:${tf(longestCells[0])};opacity:1}`;
    longestCells.forEach((cel, i) => {
      const t0 = i * seg;
      const hold = t0 + seg * 0.55;
      if (i > 0) stops += `${t0.toFixed(2)}%{transform:${tf(cel)};opacity:1}`;
      stops += `${hold.toFixed(2)}%{transform:${tf(cel)};opacity:1}`;
    });
    const fadeAt = Math.min(99.2, (n - 1) * seg + seg * 0.55 + 0.6);
    stops += `${fadeAt.toFixed(2)}%{transform:${tf(longestCells[n - 1])};opacity:1}`;
    stops += `100%{transform:${tf(longestCells[n - 1])};opacity:0}`;
    c.defs.push(
      `<filter id="sparkGlow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
    );
    c.extraCss +=
      `@keyframes streakSpark{${stops}}` +
      `.streakSpark{animation:streakSpark ${dur}ms linear infinite;opacity:0}` +
      `.streakSparkCore{transform-box:fill-box;transform-origin:center;animation:pulseNode 720ms ease-in-out infinite}`;
    c.raw(
      `<g class="streakSpark"><circle r="8" fill="${p.cyan}" opacity="0.22" filter="url(#sparkGlow)"/><circle class="streakSparkCore" r="3" fill="${p.text}"/></g>` +
        `<g class="streakSpark" style="animation-delay:-110ms"><circle r="2" fill="${p.cyan}" opacity="0.55"/></g>` +
        `<g class="streakSpark" style="animation-delay:-220ms"><circle r="1.5" fill="${p.cyan}" opacity="0.3"/></g>`
    );
  }
  let liveDay = null;
  for (let wi = weeks.length - 1; wi >= 0 && !liveDay; wi--) {
    for (let di = weeks[wi].length - 1; di >= 0; di--) {
      if (weeks[wi][di].count > 0) {
        liveDay = { wi, di };
        break;
      }
    }
  }
  if (liveDay) {
    c.raw(
      `<rect class="pulseNode" style="--d:200ms" x="${r(x0 + liveDay.wi * gstep - 2.5)}" y="${r(y0 + liveDay.di * gstep - 2.5)}" width="${cell + 5}" height="${cell + 5}" rx="4" fill="none" stroke="${p.cyan}" stroke-width="1.6" opacity="0.9"/>`
    );
  }

  // Right panel: totals and streaks.
  const px = 920;
  const streakDelay = 1000 + si * 65;
  const fadeIn = (x, y, str, o) => c.text(x, y, str, { cls: 'fade', ...o });
  fadeIn(px, 100, 'total contributions (12 mo)', { size: 13, fill: p.sub, d: 400 });
  fadeIn(px, 136, String(st.total), { size: 32, weight: 700, fill: p.text, d: 400 });
  c.rect(px, 152, 320, 1, { fill: p.border });

  fadeIn(px, 176, 'current streak', { size: 13, fill: p.sub, d: 600 });
  fadeIn(px, 210, `${st.current.len} day${st.current.len === 1 ? '' : 's'}`, {
    size: 26,
    weight: 700,
    fill: p.cyan,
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
  c.text(40, 346, `Source: GitHub contribution calendar (past 12 months) · Updated ${fmtStamp(data.fetchedAt)}`, { size: 11, fill: p.sub, cls: 'fade', d: 500 });
  return c.build();
}

async function cardProjectsHeading(mode) {
  const W = 1280;
  const H = 96;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 11000, 'Projects heading');
  c.sq(40, 41, 14, p.accent, { rx: 3, cls: 'pulseNode', d: 0 });
  c.sq(60, 41, 14, p.secondary, { rx: 3, cls: 'pulseNode', d: 260 });
  c.sq(80, 41, 14, p.cyan, { rx: 3, cls: 'pulseNode', d: 520 });
  c.text(112, 58, 'projects', { size: 26, weight: 700, fill: p.text, cls: 'fade', d: 100 });
  const n = (cfg.featuredRepos || []).length;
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
  const c = new Card(W, H, mode, 11000, `Project: ${proj.name}`, { sample: Boolean(proj.isSample) });
  const base = 160 + index * 120;
  // Slow light sheen that sweeps across the card once per cycle.
  c.defs.push(
    `<linearGradient id="sheenGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.text}" stop-opacity="0"/><stop offset=".5" stop-color="${p.text}" stop-opacity=".14"/><stop offset="1" stop-color="${p.text}" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="cardClip"><rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="24"/></clipPath>`
  );
  c.extraCss += `.sheen{animation:sheen 7200ms linear infinite;animation-delay:${Math.round(index * 700 * 0.8)}ms}`;
  c.raw(
    `<g clip-path="url(#cardClip)"><g transform="skewX(-18)"><rect class="sheen" x="0" y="-40" width="150" height="${H + 80}" fill="url(#sheenGrad)" opacity="0"/></g></g>`
  );
  c.sampleBadge(594, 32);
  c.raw(`<circle class="pulseNode" style="--d:${index * 260}ms" cx="23" cy="52" r="3" fill="${p.accent}" opacity="0.9"/>`);
  c.text(36, 60, proj.name, { size: 26, weight: 700, fill: p.text, cls: 'fade', d: base });
  const meta = [proj.language, `${proj.stars} stars`].filter(Boolean).join(' · ');
  const mw = meta.length * 8.2;
  c.text(594, 58, meta, { size: 14, fill: p.sub, anchor: 'end', cls: 'fade', d: base + 40 });
  if (proj.language) {
    c.sq(594 - mw - 16, 48, 10, styleColor(proj.language, mode), { rx: 3, cls: 'fade', d: base + 40 });
  }
  const description = proj.description || 'No description on GitHub yet.';
  const lines = wrapText(description, 62, 2);
  lines.forEach((line, i) => {
    c.text(36, 96 + i * 23, line, { size: 15, fill: p.sub, cls: 'fade', d: base + 70 });
  });
  let x = 36;
  const tags = (proj.tags || []).slice(0, 3);
  tags.forEach((tag, i) => {
    const tw = tag.length * 7.3 + 22;
    if (x + tw > 510) return;
    c.open(`class="fade" style="--d:${base + 130 + i * 50}ms"`);
    c.rect(x, 138, tw, 24, { rx: 12, fill: p.tile, stroke: p.border });
    c.text(x + 11, 155, tag, { size: 13, fill: p.sub });
    c.close();
    x += tw + 8;
  });
  if (proj.demoUrl && x + 62 <= 594) {
    c.open(`class="fade" style="--d:${base + 290}ms"`);
    c.rect(x, 138, 58, 24, { rx: 12, fill: 'none', stroke: p.accent });
    c.text(x + 11, 155, 'demo', { size: 12, weight: 700, fill: p.accent });
    c.raw(`<circle class="pulseNode" style="--d:${base + 300}ms" cx="${r(x + 52)}" cy="${r(142)}" r="2.2" fill="${p.accent}" opacity="0.9"/>`);
    c.close();
  }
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
  const W = 640;
  const H = 132;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 10000, `Link: ${link.label}`);
  c.open(`class="fade btn" style="--d:${100 + index * 160}ms"`);
  const color = p.icon;
  if (link.key === 'email') {
    c.raw(
      `<g class="ic" style="color:${color}"><g transform="translate(42 42) scale(1.5)" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="22" height="17" rx="3"/><path d="M2 6l10 8 10-8"/></g></g>`
    );
  } else {
    c.icon(LINK_ICONS[link.key], link.label, 40, 44, 38, color);
  }
  c.extraCss +=
    `.btn:hover .ic{color:${p.iconHover};filter:drop-shadow(0 0 6px ${p.glow})}` +
    `.arrow{animation:nudge 1520ms ease-in-out infinite;animation-delay:calc(var(--d,0ms)*0.8)}`;
  c.text(104, 77, link.label, { size: 26, weight: 700, fill: p.text });
  c.raw(
    `<g class="arrow" style="--d:${index * 180}ms"><path d="M562 66h30m-11-10l11 10-11 10" fill="none" stroke="${p.secondary}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/></g>`
  );
  c.raw(`<circle class="pulseNode" style="--d:${index * 260}ms" cx="608" cy="34" r="3.4" fill="${p.accent}" opacity="0.85"/>`);
  c.close();
  return c.build();
}

async function cardFooter(mode) {
  const W = 1280;
  const H = 160;
  const p = PAL[mode];
  const c = new Card(W, H, mode, 10500, 'git push origin main, a progress bar of squares, then Everything up-to-date');
  c.text(
    640,
    48,
    [
      { t: '$ ', fill: p.secondary },
      { t: 'git push origin main', fill: p.text },
      { t: ' _', fill: p.cyan, cls: 'cur' },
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
  c.raw(`<circle class="pulseNode" style="--d:900ms" cx="${r(x0 + total + 16)}" cy="${y0 + size / 2}" r="3.2" fill="${p.cyan}" opacity="0.85"/>`);
  c.text(640, 132, [
    { t: 'Everything up-to-date' },
    { t: ' _', fill: p.cyan, cls: 'cur' },
  ], { size: 16, fill: p.sub, anchor: 'middle', cls: 'fade', d: 2900 });
  return c.build();
}

async function cardStack(mode) {
  const W = 1280;
  const p = PAL[mode];
  const cols = 8;
  const tileW = 136;
  const tileH = 118;
  const gapX = 16;
  const gapY = 16;
  const sections = [
    { label: 'used in projects', items: (cfg.stack?.used || []).slice(0, 16) },
    { label: 'currently learning', items: (cfg.stack?.learning || []).slice(0, 16) },
  ].filter((s) => s.items.length);
  let H = 88;
  for (const sec of sections) H += 32 + Math.ceil(sec.items.length / cols) * (tileH + gapY) + 10;
  H += 6;
  const c = new Card(W, H, mode, 12000, 'Tech stack: technologies used in projects and currently learning', { sample: DEMO });
  c.title('stack');
  c.sampleBadge();
  c.extraCss += `.tile:hover .ic{color:${p.iconHover}}`;
  let y = 84;
  let ti = 0;
  for (const sec of sections) {
    c.text(40, y + 16, sec.label, { size: 18, weight: 700, fill: p.secondary, cls: 'fade', d: 100 + ti * 30 });
    y += 32;
    sec.items.forEach((tool, i) => {
      const x = 40 + (i % cols) * (tileW + gapX);
      const ty = y + Math.floor(i / cols) * (tileH + gapY);
      c.open(`class="flip tile" style="--d:${120 + ti * 130}ms"`);
      c.rect(x, ty, tileW, tileH, { rx: 16, fill: p.tile, stroke: p.border });
      const iconKey = STACK_ICONS[tool];
      const size = 42;
      c.icon(iconKey, tool, x + (tileW - size) / 2, ty + 16, size, p.icon);
      c.text(x + tileW / 2, ty + 100, tool, { size: 16, weight: 700, fill: p.text, anchor: 'middle' });
      c.raw(
        `<circle class="pulseNode" style="--d:${(ti * 170) % 1700}ms" cx="${r(x + tileW - 14)}" cy="${r(ty + 14)}" r="2.4" fill="${sec.label === 'currently learning' ? p.cyan : p.accent}" opacity="0.85"/>`
      );
      c.close();
      ti++;
    });
    y += Math.ceil(sec.items.length / cols) * (tileH + gapY) + 10;
  }
  return c.build();
}

// ---------- README and preview ----------
const SLUG = {
  header: 'Header: my name and face in squares',
  about: 'About me as a git log',
  cp: 'Competitive programming stats from cpp-journey',
  stats: 'GitHub stats as towers of blocks',
  languages: 'Languages: 100 squares',
  streak: 'My contributions and streaks',
  'projects-heading': 'Projects',
  footer: 'git push origin main',
};

const CARD_V = {};
function picture(name, alt, width) {
  const d = CARD_V[`${name}-dark`] || `profile/cards/${name}-dark.svg`;
  const l = CARD_V[`${name}-light`] || `profile/cards/${name}-light.svg`;
  return (
    `<picture>` +
    `<source media="(prefers-color-scheme: dark)" srcset="${d}" />` +
    `<source media="(prefers-color-scheme: light)" srcset="${l}" />` +
    `<img src="${l}" alt="${esc(alt)}" width="${width}" />` +
    `</picture>`
  );
}

function buildReadme(data) {
  const cpRepo = cfg.cpRepo || `${cfg.username}/cpp-journey`;
  const used = cfg.stack?.used || [];
  const learning = cfg.stack?.learning || [];
  const lines = [];
  const p = (html) => lines.push(`<p align="center">${html}</p>`, '');
  const h = (text) => lines.push(`### ${text}`, '');
  lines.push(`## ${cfg.fullName}`, '');
  p(
    picture(
      'header',
      `${cfg.fullName}: my full name ${String(cfg.fullName).toUpperCase()} in pixel squares, eaten by Pac-Man, next to my face in a 40x40 square grid`,
      '100%'
    )
  );
  h('About me');
  lines.push(`${cfg.intro.who} ${cfg.intro.builds}`, '');
  lines.push(`**Currently exploring:** ${cfg.intro.exploring}`, '');
  h('Stack');
  lines.push(`- **Used in projects:** ${used.join(', ')}`);
  if (learning.length) lines.push(`- **Currently learning:** ${learning.join(', ')}`);
  lines.push('');
  const stackAlt = `Tech stack tiles: ${used.join(', ')}` + (learning.length ? `; currently learning: ${learning.join(', ')}` : '');
  p(picture('stack', stackAlt, '100%'));
  h('Recent commits');
  p(picture('about', 'Recent real git commits from my profile repository with short SHA, message, date and HEAD marker', '100%'));
  h('Competitive programming');
  p(
    `<a href="https://github.com/${esc(cpRepo)}">${picture('cp', 'Codeforces stats from cpp-journey: rating, maximum rating, solved count, contests and recent verdicts', '100%')}</a>`
  );
  h('GitHub activity');
  p(
    `${picture('stats', 'GitHub stats as towers of blocks: commits, pull requests and issues for the past 12 months, plus all-time stars, repos and followers', '49%')}${picture('languages', 'Languages: 100 squares, each square is 1% of the language bytes in my public repositories', '49%')}`
  );
  p(picture('streak', 'My GitHub contributions for the past 12 months with the longest and current streak', '100%'));
  h('Featured projects');
  p(picture('projects-heading', `Featured projects (${data.projects.length} repositories)`, '100%'));
  const projHtml = data.projects.slice(0, 4).map((proj, i) => {
    const alt = `${proj.name}: ${proj.description || 'project on GitHub'} (${proj.language || 'code'}, ${proj.stars} stars)`;
    return `<a href="${esc(proj.url)}">${picture(`project-${i + 1}`, alt, '49%')}</a>`;
  });
  for (let i = 0; i < projHtml.length; i += 2) p(projHtml.slice(i, i + 2).join(''));
  for (const proj of data.projects.slice(0, 4)) {
    const desc = proj.description || 'No description on GitHub yet.';
    const meta = [proj.language, `${proj.stars} stars`].filter(Boolean).join(' · ');
    const demo = proj.demoUrl ? ` · [live demo](${proj.demoUrl})` : '';
    lines.push(`- **[${proj.name}](${proj.url})** — ${desc} (${meta})${demo}`);
  }
  lines.push('');
  h('Connect');
  const links = linkList();
  if (links.length) {
    p(links.map((l) => `<a href="${esc(l.url)}">${picture(`link-${l.key}`, `Connect on ${l.label}`, '45%')}</a>`).join(''));
    lines.push(links.map((l) => `[${l.label}](${l.url})`).join(' · '), '');
  }
  p(picture('footer', 'git push origin main, a progress bar of squares, then Everything up-to-date', '100%'));
  return lines.join('\n');
}

function buildPreview(files, data) {
  const dark = files.map((f) => `<img src="profile/cards/${f}-dark.svg" alt="${esc(f)}" class="img-${f.split('-')[0]}">`).join('\n');
  const light = files.map((f) => `<img src="profile/cards/${f}-light.svg" alt="${esc(f)}" class="img-${f.split('-')[0]}">`).join('\n');
  const css = `
body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#010409;color:#8B949E}
.top{position:sticky;top:0;z-index:2;background:#161B22;border-bottom:1px solid #30363D;padding:10px 16px;display:flex;gap:16px;align-items:center;font-size:14px;font-family:ui-monospace,'Cascadia Mono',Consolas,monospace;color:#E6EDF3}
.top strong{color:#FF9F7A;font-weight:700}
.top a{color:#FF9F7A}
.wrap{padding:24px 0 48px}
.section{padding:24px 0}
.section.dark{background:#0D1117}
.section.light{background:#FFFFFF}
.label{width:880px;margin:0 auto 10px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
.section.light .label{color:#656D76}
.section.dark .label{color:#8B949E}
.md{width:880px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:10px}
.md img{display:block;height:auto;max-width:100%}
.row{display:flex;width:100%;gap:1%;justify-content:center;flex-wrap:wrap}
.row img,.row a{width:49%}
.row a img{width:100%}
.links{display:flex;width:100%;gap:2%;justify-content:center}
.links a{width:45%}
.links img{width:100%}
`;
  const rowDate = new Date().toISOString().slice(0, 10);
  // Build the rows in the same layout as README, with explicit mode images.
  const img = (name, mode) => `<img src="profile/cards/${name}-${mode}.svg" alt="${esc(SLUG[name] || name)}">`;
  const projImg = (i, mode) =>
    `<a href="${esc(data.projects[i].url)}">${img(`project-${i + 1}`, mode)}</a>`;
  const links = linkList();
  const previewRow = (mode) => {
    const parts = [];
    parts.push(img('header', mode));
    parts.push(img('about', mode));
    const cpRepo = cfg.cpRepo || `${cfg.username}/cpp-journey`;
    parts.push(`<a href="https://github.com/${esc(cpRepo)}" style="width:100%">${img('cp', mode)}</a>`);
    parts.push(`<div class="row">${img('stats', mode)}${img('languages', mode)}</div>`);
    parts.push(img('streak', mode));
    parts.push(img('stack', mode));
    parts.push(img('projects-heading', mode));
    const projs = data.projects.slice(0, 4);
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
  const cp = loadCpData();
  const av = await readAvatar(path.join(ROOT, cfg.avatar || 'profile/avatar.jpg'));
  const modes = ['light', 'dark'];
  const files = [];

  const defs = [
    { name: 'header', make: (mode) => cardHeader(mode, av) },
    { name: 'about', make: (mode) => cardAbout(data, mode) },
    { name: 'cp', make: (mode) => cardCp(cp, mode) },
    { name: 'stats', make: (mode) => cardStats(data, mode) },
    { name: 'languages', make: (mode) => cardLanguages(data, mode) },
    { name: 'streak', make: (mode) => cardStreak(data, mode) },
    { name: 'stack', make: (mode) => cardStack(mode) },
    { name: 'projects-heading', make: (mode) => cardProjectsHeading(mode) },
    ...data.projects.slice(0, 4).map((proj, i) => ({ name: `project-${i + 1}`, make: (mode) => cardProject(proj, i, mode) })),
    ...linkList().map((link, i) => ({ name: `link-${link.key}`, make: (mode) => cardLink(link, i, mode) })),
    { name: 'footer', make: (mode) => cardFooter(mode) },
  ];

  const VDIR = path.join(CARDS_DIR, 'v');
  fs.mkdirSync(VDIR, { recursive: true });
  const validV = new Set();
  for (const { name, make } of defs) {
    files.push(name);
    for (const mode of modes) {
      const svg = await make(mode);
      const tags = checkSvg(`${name}-${mode}.svg`, svg);
      const out = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      fs.writeFileSync(out, svg);
      // Content-hashed copy for README: URL changes whenever the card changes,
      // so GitHub's raw image cache cannot show an old card.
      const hash = crypto.createHash('sha256').update(svg).digest('hex').slice(0, 8);
      const vname = `${name}-${mode}.${hash}.svg`;
      fs.writeFileSync(path.join(VDIR, vname), svg);
      validV.add(vname);
      CARD_V[`${name}-${mode}`] = `profile/cards/v/${vname}`;
      console.log(`${name}-${mode}.svg  ${(svg.length / 1024).toFixed(0)} KB  ${tags} tags  ok`);
    }
  }

  // Remove stale card files.
  const valid = new Set(files.flatMap((f) => [`${f}-light.svg`, `${f}-dark.svg`]));
  for (const existing of fs.readdirSync(CARDS_DIR)) {
    if (existing.endsWith('.svg') && !valid.has(existing)) fs.unlinkSync(path.join(CARDS_DIR, existing));
  }
  for (const existing of fs.readdirSync(VDIR)) {
    if (existing.endsWith('.svg') && !validV.has(existing)) fs.unlinkSync(path.join(VDIR, existing));
  }

  const readme = buildReadme(data);
  fs.writeFileSync(path.join(ROOT, 'README.md'), readme);
  fs.writeFileSync(path.join(ROOT, 'preview.html'), buildPreview(files, data));
  console.log('');
  console.log(`Wrote README.md (${files.length} card types, light + dark)`);
  console.log(`Wrote preview.html`);
  console.log(
    data.isSample
      ? 'Cards use DEMO data (PROFILE_DEMO=1). Do not commit this output as real statistics.'
      : `Cards use real GitHub + Codeforces data (GitHub fetched ${data.fetchedAt}, CP fetched ${cp.fetchedAt}).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
