// Fetches real GitHub and Codeforces data for the profile cards.
// Production (default): needs GITHUB_TOKEN, validates every value, fails on any error.
// Local demo: set PROFILE_DEMO=1. No network calls are made; the renderer shows DEMO badges.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROFILE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(PROFILE, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(PROFILE, 'config.json'), 'utf8'));
const OUT_DIR = path.join(PROFILE, 'data');
const GH_FILE = path.join(OUT_DIR, 'github.json');
const CP_FILE = path.join(OUT_DIR, 'cp.json');
const GH_API = 'https://api.github.com';

class ValidationError extends Error {}
const fail = (msg) => {
  throw new ValidationError(msg);
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isInt = (v) => Number.isInteger(v) && v >= 0;
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

async function request(url, opts = {}, label = url) {
  let res;
  try {
    res = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeout ?? 30000) });
  } catch (err) {
    fail(`${label}: request failed (${err.message})`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    fail(`${label}: HTTP ${res.status} ${res.statusText}${text ? ` - ${text.slice(0, 300)}` : ''}`);
  }
  try {
    return await res.json();
  } catch {
    fail(`${label}: response is not JSON`);
  }
}

// ---------- GitHub ----------
const GH_QUERY = `
query($login: String!, $after: String) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
    }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        description
        url
        homepageUrl
        stargazerCount
        primaryLanguage { name }
        languages(first: 10) { edges { size node { name } } }
      }
    }
  }
}`;

export async function fetchGithub(token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'profile-cards',
  };
  const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const repos = [];
  let after = null;
  let user = null;
  let pages = 0;

  for (;;) {
    const body = await request(
      `${GH_API}/graphql`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: GH_QUERY, variables: { login: cfg.username, after } }),
      },
      'GitHub GraphQL'
    );
    if (Array.isArray(body.errors) && body.errors.length) fail(`GitHub GraphQL errors: ${JSON.stringify(body.errors)}`);
    if (!body.data || !body.data.user) fail(`GitHub user not found: ${cfg.username}`);
    user = body.data.user;
    const conn = user.repositories;
    if (!isObj(conn) || !Array.isArray(conn.nodes)) fail('GitHub GraphQL: repositories connection missing');
    repos.push(...conn.nodes);
    pages++;
    if (!conn.pageInfo || !conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    if (!after || pages >= 20) fail('GitHub GraphQL: repository pagination failed');
  }

  if (!isInt(user.repositories.totalCount)) fail('GitHub GraphQL: repository total is invalid');
  if (repos.length !== user.repositories.totalCount) {
    fail(`GitHub GraphQL: got ${repos.length} repositories, expected ${user.repositories.totalCount}`);
  }
  if (!isInt(user.followers?.totalCount)) fail('GitHub GraphQL: followers missing');

  const cc = user.contributionsCollection;
  if (!isObj(cc) || !isObj(cc.contributionCalendar)) fail('GitHub GraphQL: contributions collection missing');
  for (const key of ['totalCommitContributions', 'totalPullRequestContributions', 'totalIssueContributions']) {
    if (!isInt(cc[key])) fail(`GitHub GraphQL: ${key} is invalid`);
  }
  if (!isInt(cc.contributionCalendar.totalContributions)) fail('GitHub GraphQL: totalContributions is invalid');
  const rawWeeks = cc.contributionCalendar.weeks;
  if (!Array.isArray(rawWeeks) || !rawWeeks.length) fail('GitHub GraphQL: contribution calendar is empty');
  const weeks = rawWeeks.map((week) => {
    if (!Array.isArray(week.contributionDays)) fail('GitHub GraphQL: contribution week is invalid');
    return week.contributionDays.map((day) => {
      if (!DAY_RE.test(String(day.date)) || Number.isNaN(Date.parse(day.date))) fail('GitHub GraphQL: invalid contribution date');
      if (!isInt(day.contributionCount)) fail('GitHub GraphQL: invalid contribution count');
      return { date: day.date, count: day.contributionCount, level: LEVELS[day.contributionLevel] ?? 0 };
    });
  });

  let stars = 0;
  const languages = {};
  for (const repo of repos) {
    if (!isStr(repo.name) || !isStr(repo.url) || !isNum(repo.stargazerCount)) fail('GitHub GraphQL: invalid repository node');
    if (!repo.url.startsWith('https://github.com/')) fail(`GitHub GraphQL: unexpected repo URL ${repo.url}`);
    stars += repo.stargazerCount;
    const edges = repo.languages?.edges;
    if (!Array.isArray(edges)) fail(`GitHub GraphQL: languages missing for ${repo.name}`);
    for (const edge of edges) {
      if (!isStr(edge?.node?.name) || !isNum(edge?.size)) fail(`GitHub GraphQL: invalid language edge in ${repo.name}`);
      languages[edge.node.name] = (languages[edge.node.name] || 0) + edge.size;
    }
  }
  if (!Object.keys(languages).length) fail('GitHub GraphQL: no language byte counts returned');

  // Real recent commits of the profile repository for the About card.
  const repoSlug = cfg.repo || `${cfg.username}/${cfg.username}`;
  const rawCommits = await request(`${GH_API}/repos/${repoSlug}/commits?per_page=5`, { headers }, `GitHub commits (${repoSlug})`);
  if (!Array.isArray(rawCommits) || !rawCommits.length) fail(`No commits found for ${repoSlug}`);
  const commits = rawCommits.slice(0, 5).map((item) => {
    const sha = String(item.sha || '').slice(0, 7);
    const msg = String(item.commit?.message || '').split('\n')[0].trim();
    const date = item.commit?.committer?.date || item.commit?.author?.date || '';
    if (!/^[0-9a-f]{7}$/.test(sha)) fail('GitHub commits: invalid commit SHA');
    if (!msg) fail('GitHub commits: empty commit message');
    if (!ISO_TS.test(String(date))) fail('GitHub commits: invalid commit date');
    return { sha, message: msg, date };
  });

  // Featured projects: metadata comes from GitHub, never from config.
  const featured = Array.isArray(cfg.featuredRepos) ? cfg.featuredRepos : [];
  if (!featured.length) fail('config.json: featuredRepos is empty');
  const projects = [];
  for (const name of featured) {
    const repo = repos.find((r) => r.name === name);
    if (!repo) fail(`featured repository is not one of your public non-fork repos: ${name}`);
    const langEdges = (repo.languages?.edges || []).slice().sort((a, b) => b.size - a.size);
    const project = {
      name: repo.name,
      url: repo.url,
      description: String(repo.description || '').trim(),
      language: repo.primaryLanguage?.name || langEdges[0]?.node?.name || '',
      tags: langEdges.map((e) => e.node.name).slice(0, 4),
      stars: repo.stargazerCount,
      demoUrl: '',
    };
    // Only keep a live demo link when the URL responds right now.
    const home = String(repo.homepageUrl || '').trim();
    if (home) {
      let u = null;
      try {
        u = new URL(home);
      } catch {
        console.warn(`project ${name}: homepageUrl is not a valid URL, skipped`);
      }
      const isRepoLink = /^https?:\/\/(www\.)?github\.com\//i.test(home);
      if (u && /^https?:$/.test(u.protocol) && !isRepoLink) {
        try {
          const res = await fetch(u.href, {
            redirect: 'follow',
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; profile-cards)' },
            signal: AbortSignal.timeout(10000),
          });
          res.body?.cancel().catch(() => {});
          if (res.status >= 200 && res.status < 400) project.demoUrl = u.href;
          else console.warn(`project ${name}: demo URL returned HTTP ${res.status}, not linked`);
        } catch (err) {
          console.warn(`project ${name}: demo URL not reachable (${err.message}), not linked`);
        }
      }
    }
    projects.push(project);
  }

  const data = {
    isSample: false,
    fetchedAt: new Date().toISOString(),
    login: user.login,
    name: user.name || cfg.fullName,
    periods: {
      contributions: 'past 12 months',
      stars: 'all time',
      repos: 'all time (public, non-fork)',
      followers: 'all time',
    },
    stats: {
      commits: cc.totalCommitContributions,
      prs: cc.totalPullRequestContributions,
      issues: cc.totalIssueContributions,
      stars,
      repos: user.repositories.totalCount,
      followers: user.followers.totalCount,
    },
    languages,
    calendar: { total: cc.contributionCalendar.totalContributions, weeks },
    commits,
    projects,
  };
  validateGithubData(data);
  return data;
}

function validateGithubData(d) {
  if (!isObj(d) || d.isSample !== false) fail('github data: invalid object or sample flag');
  if (!ISO_TS.test(String(d.fetchedAt)) || Number.isNaN(Date.parse(d.fetchedAt))) fail('github data: fetchedAt invalid');
  if (!isStr(d.login)) fail('github data: login missing');
  for (const k of ['commits', 'prs', 'issues', 'stars', 'repos', 'followers']) {
    if (!isNum(d.stats?.[k])) fail(`github data: stats.${k} invalid`);
  }
  if (!isObj(d.languages) || !Object.values(d.languages).some((v) => isNum(v) && v > 0)) fail('github data: languages invalid');
  if (!Array.isArray(d.calendar?.weeks) || !d.calendar.weeks.length || !isNum(d.calendar.total)) fail('github data: calendar invalid');
  if (!Array.isArray(d.commits) || !d.commits.length) fail('github data: commits missing');
  for (const c of d.commits) {
    if (!/^[0-9a-f]{7}$/.test(c.sha) || !isStr(c.message) || !ISO_TS.test(String(c.date))) fail('github data: invalid commit');
  }
  if (!Array.isArray(d.projects) || !d.projects.length) fail('github data: projects missing');
  for (const p of d.projects) {
    if (!isStr(p.name) || !/^https:\/\/github\.com\//.test(String(p.url)) || !isNum(p.stars)) fail('github data: invalid project');
    if (p.demoUrl && !/^https?:\/\//.test(p.demoUrl)) fail('github data: invalid demo URL');
  }
}

function validatePipelineStats(p) {
  if (!isObj(p)) fail('cpp-journey stats.json: not an object');
  if (!isStr(p.handle)) fail('cpp-journey stats.json: handle missing');
  for (const k of ['rating', 'maxRating', 'contests', 'solved']) {
    if (!isNum(p[k])) fail(`cpp-journey stats.json: ${k} invalid`);
  }
  if (!isStr(p.rank) || !isStr(p.maxRank)) fail('cpp-journey stats.json: rank missing');
  if (!Array.isArray(p.ratingHistory) || !Array.isArray(p.submissions)) fail('cpp-journey stats.json: history/submissions missing');
  if (!isStr(p.updated)) fail('cpp-journey stats.json: updated missing');
}

// ---------- Codeforces ----------
export async function fetchCodeforces() {
  const handle = cfg.codeforcesHandle || 'aaryanshlok';
  const cf = async (method, params = {}) => {
    const url = new URL(`https://codeforces.com/api/${method}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const body = await request(url.href, { headers: { 'User-Agent': 'profile-cards' } }, `Codeforces ${method}`);
    if (!isObj(body) || body.status !== 'OK') fail(`Codeforces ${method}: ${body?.comment || 'request failed'}`);
    return body.result;
  };

  // cpp-journey pipeline file: fetched and validated, used as cross-check.
  const cpRepo = cfg.cpRepo || `${cfg.username}/cpp-journey`;
  const pipeline = await request(
    `https://raw.githubusercontent.com/${cpRepo}/main/stats.json`,
    { headers: { 'User-Agent': 'profile-cards' } },
    'cpp-journey stats.json'
  );
  validatePipelineStats(pipeline);

  const infoArr = await cf('user.info', { handles: handle });
  if (!Array.isArray(infoArr) || !infoArr.length) fail('Codeforces user.info: user not found');
  const info = infoArr[0];
  if (info.handle.toLowerCase() !== handle.toLowerCase()) fail('Codeforces user.info: handle mismatch');
  const rating = isNum(info.rating) ? info.rating : 0;
  const maxRating = isNum(info.maxRating) ? info.maxRating : 0;
  const rank = isStr(info.rank) ? info.rank : 'unrated';
  const maxRank = isStr(info.maxRank) ? info.maxRank : 'unrated';

  const rawRating = await cf('user.rating', { handle });
  if (!Array.isArray(rawRating)) fail('Codeforces user.rating: invalid response');
  const ratingHistory = rawRating.map((row) => ({
    contest: String(row.contestName || 'Contest'),
    rating: Number(row.newRating),
    change: Number(row.newRating) - Number(row.oldRating),
    date: Number(row.ratingUpdateTimeSeconds),
  }));
  for (const row of ratingHistory) {
    if (!isNum(row.rating) || !Number.isFinite(row.date)) fail('Codeforces user.rating: invalid row');
  }
  const recentContests = rawRating.slice(-5).map((row) => ({
    name: String(row.contestName || 'Contest'),
    oldRating: Number(row.oldRating),
    newRating: Number(row.newRating),
    change: Number(row.newRating) - Number(row.oldRating),
  }));

  // Paginate ALL submissions so the unique accepted count stays correct as the account grows.
  const PAGE = 1000;
  const MAX_SUBMISSIONS = 100000;
  const allSubs = [];
  for (let from = 1; ; from += PAGE) {
    const page = await cf('user.status', { handle, from, count: PAGE });
    if (!Array.isArray(page)) fail('Codeforces user.status: invalid response');
    for (const sub of page) {
      if (!isNum(sub.creationTimeSeconds)) fail('Codeforces user.status: invalid creation time');
    }
    allSubs.push(...page);
    if (page.length < PAGE) break;
    if (from + PAGE > MAX_SUBMISSIONS) fail('Codeforces user.status: pagination limit reached');
  }
  if (!allSubs.length) fail('Codeforces user.status: no submissions returned');

  const accepted = new Set();
  for (const sub of allSubs) {
    if (sub.verdict !== 'OK') continue;
    const problem = sub.problem || {};
    const key = `${problem.contestId ?? problem.problemsetName ?? '?'}:${problem.index ?? '?'}:${problem.contestId == null ? problem.name ?? '' : ''}`;
    accepted.add(key);
  }
  const solved = accepted.size;

  // Cross-check the cpp-journey pipeline (it caps submissions at 1000, so solved can differ).
  if (pipeline.handle.toLowerCase() !== handle.toLowerCase()) {
    console.warn(`cpp-journey handle "${pipeline.handle}" differs from Codeforces handle "${handle}"`);
  }
  if (pipeline.rating !== rating || pipeline.maxRating !== maxRating) {
    console.warn(`cpp-journey rating (${pipeline.rating}/${pipeline.maxRating}) differs from live Codeforces (${rating}/${maxRating}); using live values`);
  }
  if (pipeline.solved !== solved) {
    console.log(`cpp-journey solved=${pipeline.solved} (capped at 1000 submissions); live paginated Codeforces solved=${solved}`);
  }

  const submissions = allSubs
    .map((sub) => ({ date: sub.creationTimeSeconds, verdict: String(sub.verdict || 'UNKNOWN') }))
    .sort((a, b) => b.date - a.date)
    .slice(0, 100);

  const data = {
    isSample: false,
    source: 'Codeforces official API',
    sourceUrl: `https://codeforces.com/profile/${handle}`,
    pipeline: cpRepo,
    pipelineUpdated: pipeline.updated,
    fetchedAt: new Date().toISOString(),
    handle,
    rating,
    maxRating,
    rank,
    maxRank,
    contests: ratingHistory.length,
    solved,
    solvedScope: 'unique accepted Codeforces problems, all submission pages',
    ratingHistory,
    recentContests,
    submissions,
  };
  validateCpData(data);
  return data;
}

function validateCpData(d) {
  if (!isObj(d) || d.isSample !== false) fail('cp data: invalid object or sample flag');
  if (!ISO_TS.test(String(d.fetchedAt))) fail('cp data: fetchedAt invalid');
  if (!isStr(d.handle)) fail('cp data: handle missing');
  for (const k of ['rating', 'maxRating', 'contests', 'solved']) {
    if (!isNum(d[k])) fail(`cp data: ${k} invalid`);
  }
  if (!Array.isArray(d.ratingHistory) || !Array.isArray(d.submissions)) fail('cp data: history/submissions missing');
  for (const h of d.ratingHistory) {
    if (!isStr(h.contest) || !isNum(h.rating)) fail('cp data: invalid rating history entry');
  }
  for (const s of d.submissions) {
    if (!isNum(s.date) || !isStr(s.verdict)) fail('cp data: invalid submission entry');
  }
}

async function main() {
  if (process.env.PROFILE_DEMO === '1') {
    console.log('PROFILE_DEMO=1: demo mode. No network fetch. Renderer will use clearly marked DEMO data.');
    return;
  }
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    fail('GITHUB_TOKEN is not set. Set it for a real build, or use PROFILE_DEMO=1 for a local demo preview.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const gh = await fetchGithub(token);
  fs.writeFileSync(GH_FILE, JSON.stringify(gh, null, 2) + '\n');
  console.log(`Saved ${path.relative(ROOT, GH_FILE)}`);
  console.log(
    `GitHub: commits ${gh.stats.commits}, PRs ${gh.stats.prs}, issues ${gh.stats.issues}, stars ${gh.stats.stars}, repos ${gh.stats.repos}, followers ${gh.stats.followers}, contributions ${gh.calendar.total}, ${gh.commits.length} recent commits, ${gh.projects.length} featured projects`
  );

  const cp = await fetchCodeforces();
  fs.writeFileSync(CP_FILE, JSON.stringify(cp, null, 2) + '\n');
  console.log(`Saved ${path.relative(ROOT, CP_FILE)}`);
  console.log(
    `Codeforces @${cp.handle}: rating ${cp.rating}, max ${cp.maxRating}, contests ${cp.contests}, solved ${cp.solved} (all submission pages)`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`fetch failed: ${err.message}`);
    process.exit(1);
  });
}
