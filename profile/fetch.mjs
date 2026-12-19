// Reads public GitHub data with GITHUB_TOKEN and saves it to profile/data/github.json.
// Without a token it prints a message and exits without an error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROFILE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(PROFILE, '..');
const CONFIG = JSON.parse(fs.readFileSync(path.join(PROFILE, 'config.json'), 'utf8'));
const OUT_DIR = path.join(PROFILE, 'data');
const OUT_FILE = path.join(OUT_DIR, 'github.json');
const CP_OUT_FILE = path.join(OUT_DIR, 'cp.json');

// Dynamically fetch competitive programming stats from cpp-journey (public raw JSON, no token needed).
const cpRepo = CONFIG.cpRepo || `${CONFIG.username}/cpp-journey`;
try {
  const cpRes = await fetch(`https://raw.githubusercontent.com/${cpRepo}/main/stats.json`, {
    headers: { 'User-Agent': 'profile-cards' },
  });
  if (cpRes.ok) {
    const cpData = await cpRes.json();
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(CP_OUT_FILE, JSON.stringify({ isSample: false, source: cpRepo, ...cpData }, null, 2) + '\n');
    console.log(`Saved ${path.relative(ROOT, CP_OUT_FILE)} (rating ${cpData.rating}, solved ${cpData.solved}, contests ${cpData.contests})`);
  } else {
    console.log(`Could not fetch CP stats from ${cpRepo}: HTTP ${cpRes.status}`);
  }
} catch (err) {
  console.log(`Could not fetch CP stats from ${cpRepo}: ${err.message}`);
}

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set. Skip GitHub GraphQL fetch. GitHub cards will use sample data.');
} else {
  const LEVELS = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const QUERY = `
query($login: String!) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays { date contributionCount contributionLevel }
        }
      }
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10) {
          edges { size node { name } }
        }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'profile-cards',
  },
  body: JSON.stringify({ query: QUERY, variables: { login: CONFIG.username } }),
});

if (!res.ok) {
  console.error(`GitHub API error: ${res.status} ${res.statusText}`);
  console.error(await res.text());
  process.exit(1);
}

const body = await res.json();
if (body.errors) {
  console.error('GitHub GraphQL errors:', JSON.stringify(body.errors));
  process.exit(1);
}

const user = body.data.user;
if (!user) {
  console.error(`User not found: ${CONFIG.username}`);
  process.exit(1);
}

const cc = user.contributionsCollection;
const weeks = cc.contributionCalendar.weeks.map((week) =>
  week.contributionDays.map((day) => ({
    date: day.date,
    count: day.contributionCount,
    level: LEVELS[day.contributionLevel] ?? 0,
  }))
);

const stats = {
  commits: cc.totalCommitContributions,
  prs: cc.totalPullRequestContributions,
  issues: cc.totalIssueContributions,
  stars: 0,
  repos: user.repositories.totalCount,
  followers: user.followers.totalCount,
};

const languages = {};
for (const repo of user.repositories.nodes) {
  stats.stars += repo.stargazerCount;
  for (const edge of repo.languages.edges) {
    const name = edge.node.name;
    languages[name] = (languages[name] || 0) + edge.size;
  }
}

const data = {
  isSample: false,
  fetchedAt: new Date().toISOString(),
  login: user.login,
  name: user.name,
  stats,
  languages,
  calendar: {
    total: cc.contributionCalendar.totalContributions,
    weeks,
  },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(data, null, 2) + '\n');
console.log(`Saved ${path.relative(ROOT, OUT_FILE)}`);
  console.log(
    `commits ${stats.commits}, prs ${stats.prs}, issues ${stats.issues}, stars ${stats.stars}, repos ${stats.repos}, contributions ${data.calendar.total}`
  );
}
