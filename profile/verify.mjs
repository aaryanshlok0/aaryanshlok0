// Production check: verifies generated SVGs, README paths, and that every number
// in the cards matches the real JSON data fetched from GitHub and Codeforces.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROFILE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(PROFILE, '..');
const CARDS = path.join(PROFILE, 'cards');
const cfg = JSON.parse(fs.readFileSync(path.join(PROFILE, 'config.json'), 'utf8'));
const problems = [];
const ok = (cond, msg) => {
  if (!cond) problems.push(msg);
};
const read = (p) => fs.readFileSync(p, 'utf8');
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- source data must be real ----
const ghFile = path.join(PROFILE, 'data', 'github.json');
const cpFile = path.join(PROFILE, 'data', 'cp.json');
ok(fs.existsSync(ghFile), 'profile/data/github.json missing (run node profile/fetch.mjs with GITHUB_TOKEN)');
ok(fs.existsSync(cpFile), 'profile/data/cp.json missing (run node profile/fetch.mjs)');
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
const gh = JSON.parse(read(ghFile));
const cp = JSON.parse(read(cpFile));
ok(gh.isSample === false, 'github.json is marked as sample data');
ok(cp.isSample === false, 'cp.json is marked as sample data');
ok(/^\d{4}-\d{2}-\d{2}T/.test(gh.fetchedAt || ''), 'github.json fetchedAt invalid');
ok(/^\d{4}-\d{2}-\d{2}T/.test(cp.fetchedAt || ''), 'cp.json fetchedAt invalid');

// ---- required cards exist in both modes ----
const expected = [
  'header',
  'about',
  'cp',
  'stats',
  'languages',
  'streak',
  'stack',
  'projects-heading',
  ...gh.projects.slice(0, 4).map((_, i) => `project-${i + 1}`),
  'link-github',
  'link-linkedin',
  'footer',
];
for (const name of expected) {
  for (const mode of ['light', 'dark']) {
    const file = path.join(CARDS, `${name}-${mode}.svg`);
    ok(fs.existsSync(file), `missing card file: profile/cards/${name}-${mode}.svg`);
  }
}
const actualSvgs = fs.existsSync(CARDS) ? fs.readdirSync(CARDS).filter((f) => f.endsWith('.svg')) : [];
ok(actualSvgs.length === expected.length * 2, `expected ${expected.length * 2} SVG files, found ${actualSvgs.length}`);

const card = (name, mode = 'dark') => {
  const file = path.join(CARDS, `${name}-${mode}.svg`);
  return fs.existsSync(file) ? read(file) : '';
};
const hasText = (svg, value) => svg.includes(`>${esc(value)}<`);

// ---- every SVG is a well-formed document and has no sample markers ----
for (const mode of ['light', 'dark']) {
  for (const name of expected) {
    const svg = card(name, mode);
    if (!svg) continue;
    ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${name}-${mode}.svg is not a complete SVG`);
    ok(!/Sample data|DEMO/i.test(svg), `${name}-${mode}.svg contains a sample/demo marker in production`);
    ok(/aria-label="[^"]+"/.test(svg) && /<title>[^<]+<\/title>/.test(svg), `${name}-${mode}.svg is missing title/aria-label`);
  }
}

// ---- header: full name (never truncated), Pac-Man parts, light + dark ----
const fullName = cfg.fullName.toUpperCase();
for (const mode of ['light', 'dark']) {
  const svg = card('header', mode);
  const m = svg.match(/Full name: ([^.]+)\. (\d+) letter squares\./);
  ok(!!m, `header-${mode}.svg: missing name description`);
  if (m) {
    ok(m[1] === fullName, `header-${mode}.svg: name is "${m[1]}", expected "${fullName}"`);
    const letterRects = (svg.match(/class="nm e/g) || []).length;
    ok(letterRects === Number(m[2]) && letterRects > 0, `header-${mode}.svg: ${letterRects} letter squares, expected ${m[2]}`);
  }
  ok(svg.includes('class="pacMove"'), `header-${mode}.svg: Pac-Man missing`);
  ok(svg.includes('jawTop') && svg.includes('jawBot'), `header-${mode}.svg: Pac-Man jaws missing`);
  ok(svg.includes('@keyframes pacMove'), `header-${mode}.svg: Pac-Man motion missing`);
  ok(svg.includes('@keyframes e'), `header-${mode}.svg: letter eating animation missing`);
  ok(svg.includes('class="pl '), `header-${mode}.svg: pellets missing`);
  ok(svg.includes('prefers-reduced-motion'), `header-${mode}.svg: reduced motion rule missing`);
  ok(svg.includes('filter="url(#nameGlow)"'), `header-${mode}.svg: name glow missing`);
}

// ---- stats card values match github.json ----
for (const mode of ['light', 'dark']) {
  const svg = card('stats', mode);
  for (const key of ['commits', 'prs', 'issues', 'stars', 'repos', 'followers']) {
    ok(hasText(svg, String(gh.stats[key])), `stats-${mode}.svg: ${key} value ${gh.stats[key]} not found`);
  }
  ok(svg.includes('past 12 months'), `stats-${mode}.svg: period label missing`);
  ok(svg.includes('all time'), `stats-${mode}.svg: lifetime label missing`);
}

// ---- languages card: 100 squares and real byte shares ----
const langEntries = Object.entries(gh.languages)
  .filter(([, v]) => v > 0)
  .sort((a, b) => b[1] - a[1]);
const langTotal = langEntries.reduce((s, [, v]) => s + v, 0);
const shares = langEntries.map(([name, v]) => {
  const exact = (v / langTotal) * 100;
  return { name, pct: Math.floor(exact), frac: exact - Math.floor(exact) };
});
let left = 100 - shares.reduce((s, p) => s + p.pct, 0);
for (const p of [...shares].sort((a, b) => b.frac - a.frac)) {
  if (left <= 0) break;
  p.pct++;
  left--;
}
ok(shares.reduce((s, p) => s + p.pct, 0) === 100, 'language percentages do not sum to 100');
for (const mode of ['light', 'dark']) {
  const svg = card('languages', mode);
  const legend = shares.slice(0, 7);
  for (const s of legend) ok(hasText(svg, `${s.pct}%`), `languages-${mode}.svg: ${s.name} ${s.pct}% not found`);
  const squares = (svg.match(/class="sq"/g) || []).length;
  ok(squares >= 100, `languages-${mode}.svg: expected at least 100 squares, found ${squares}`);
  ok(svg.includes('language bytes'), `languages-${mode}.svg: source label missing`);
}

// ---- streak card: real total and 53-week calendar ----
for (const mode of ['light', 'dark']) {
  const svg = card('streak', mode);
  ok(hasText(svg, String(gh.calendar.total)), `streak-${mode}.svg: total contributions ${gh.calendar.total} not found`);
  ok(svg.includes('past 12 months'), `streak-${mode}.svg: period label missing`);
  ok(gh.calendar.weeks.length >= 52, 'github.json calendar has fewer than 52 weeks');
}

// ---- about card: real commit SHAs and HEAD marker ----
for (const mode of ['light', 'dark']) {
  const svg = card('about', mode);
  for (const c of gh.commits.slice(0, 5)) {
    ok(hasText(svg, c.sha), `about-${mode}.svg: commit SHA ${c.sha} not found`);
  }
  ok(svg.includes('(HEAD -&gt; main)') || svg.includes('(HEAD -> main)'), `about-${mode}.svg: HEAD marker missing`);
}

// ---- CP card: values match cp.json, no CSES claim ----
for (const mode of ['light', 'dark']) {
  const svg = card('cp', mode);
  for (const key of ['rating', 'maxRating', 'solved', 'contests']) {
    ok(hasText(svg, String(cp[key])), `cp-${mode}.svg: ${key} value ${cp[key]} not found`);
  }
  ok(svg.includes(cp.handle), `cp-${mode}.svg: handle ${cp.handle} not found`);
  ok(!/CSES/i.test(svg), `cp-${mode}.svg: must not claim CSES statistics`);
  ok(/Updated \d{4}-\d{2}-\d{2}/.test(svg), `cp-${mode}.svg: updated timestamp missing`);
}

// ---- project and link cards ----
gh.projects.slice(0, 4).forEach((p, i) => {
  for (const mode of ['light', 'dark']) {
    const svg = card(`project-${i + 1}`, mode);
    ok(hasText(svg, p.name), `project-${i + 1}-${mode}.svg: name ${p.name} not found`);
    ok(svg.includes(`${p.stars} stars`), `project-${i + 1}-${mode}.svg: star count ${p.stars} not found`);
  }
});
for (const mode of ['light', 'dark']) {
  ok(card('stack', mode).includes('used in projects') || card('stack', mode).includes('USED IN PROJECTS'), `stack-${mode}.svg: used section missing`);
}

// ---- README: valid image paths, alt text, Markdown content and links ----
const readme = read(path.join(ROOT, 'README.md'));
const srcs = [...readme.matchAll(/(?:src|srcset)="([^"]+)"/g)].map((m) => m[1]);
ok(srcs.length > 0, 'README.md: no images found');
for (const src of srcs) {
  ok(fs.existsSync(path.join(ROOT, src)), `README.md: broken image path ${src}`);
}
const imgs = readme.match(/<img\b[^>]*>/g) || [];
ok(imgs.length === expected.length, `README.md: expected ${expected.length} images, found ${imgs.length}`);
for (const img of imgs) ok(/\balt="[^"]+"/.test(img), `README.md: image without alt text: ${img.slice(0, 60)}`);
ok(/^## /m.test(readme), 'README.md: missing Markdown introduction heading');
for (const heading of ['### Stack', '### Recent commits', '### Competitive programming', '### GitHub activity', '### Featured projects', '### Connect']) {
  ok(readme.includes(heading), `README.md: missing heading "${heading}"`);
}
ok(cfg.intro?.who && readme.includes(cfg.intro.who), 'README.md: intro text missing');
for (const p of gh.projects.slice(0, 4)) {
  ok(readme.includes(p.url), `README.md: project link missing: ${p.url}`);
  if (p.demoUrl) ok(readme.includes(p.demoUrl), `README.md: verified demo link missing: ${p.demoUrl}`);
}
for (const link of Object.values(cfg.links || {})) {
  if (!link) continue;
  const href = link.includes('@') && !link.startsWith('http') ? `mailto:${link}` : link;
  ok(readme.includes(href), `README.md: link missing: ${href}`);
}
for (const bad of ['placeholder', 'example.com', 'your-username', 'TODO']) {
  ok(!new RegExp(bad, 'i').test(readme), `README.md: contains placeholder text "${bad}"`);
}
ok(!/Sample data|DEMO/i.test(readme), 'README.md: contains a sample/demo marker in production');

if (problems.length) {
  console.error(`verify failed with ${problems.length} problem(s):`);
  for (const p of problems) console.error(` - ${p}`);
  process.exit(1);
}
console.log(`verify ok: ${actualSvgs.length} SVG cards, README paths, alt text, and all displayed statistics match source JSON.`);
