import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(profileDir, '..');
const configPath = path.join(profileDir, 'config.json');
const dataDir = path.join(profileDir, 'data');
const outputPath = path.join(dataDir, 'github-stats.json');

const REQUEST_TIMEOUT_MS = 15000;
const API_BASE = 'https://api.github.com';
const USER_AGENT = 'Tan700-Profile-Renderer/1.0';

async function loadLocalEnv() {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(projectRoot, filename);
    try {
      await access(filePath);
      const raw = await readFile(filePath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIndex = trimmed.indexOf('=');
        if (eqIndex <= 0) continue;
        const key = trimmed.slice(0, eqIndex).trim();
        let value = trimmed.slice(eqIndex + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = value;
        }
      }
    } catch {
      // Optional file not present.
    }
  }
}

function buildHeaders(token, extra = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const remainingHeader = response.headers.get('x-ratelimit-remaining');
  const rateLimitRemaining = remainingHeader === null ? null : Number(remainingHeader);
  if (!response.ok) {
    const err = new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
    err.status = response.status;
    err.rateLimitRemaining = rateLimitRemaining;
    throw err;
  }
  const data = await response.json();
  return { data, rateLimitRemaining };
}

function allocatePercentages(entries) {
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (totalBytes <= 0) return [];
  const raw = entries.map((entry) => {
    const exact = (entry.bytes / totalBytes) * 100;
    return {
      name: entry.name,
      bytes: entry.bytes,
      exact,
      percent: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });
  let leftover = 100 - raw.reduce((sum, item) => sum + item.percent, 0);
  const byRemainder = [...raw].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < byRemainder.length && leftover > 0; i += 1) {
    byRemainder[i].percent += 1;
    leftover -= 1;
  }
  return raw
    .filter((item) => item.percent > 0)
    .map(({ name, bytes, percent }) => ({ name, bytes, percent }));
}

function buildLanguageDistribution(languageBytesMap) {
  const sorted = [...languageBytesMap.entries()]
    .map(([name, bytes]) => ({ name, bytes }))
    .filter((entry) => entry.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);

  if (sorted.length === 0) return [];
  if (sorted.length <= 7) return allocatePercentages(sorted);

  const top = sorted.slice(0, 6);
  const otherBytes = sorted.slice(6).reduce((sum, entry) => sum + entry.bytes, 0);
  return allocatePercentages([...top, { name: 'Other', bytes: otherBytes }]);
}

function formatShortDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = 0;
  let longestStart = null;
  let longestEnd = null;
  let running = 0;
  let runningStart = null;

  for (const day of sorted) {
    if (day.count > 0) {
      if (running === 0) runningStart = day.date;
      running += 1;
      if (running > longest) {
        longest = running;
        longestStart = runningStart;
        longestEnd = day.date;
      }
    } else {
      running = 0;
      runningStart = null;
    }
  }

  let current = 0;
  let idx = sorted.length - 1;
  // Allow today to still be 0 if yesterday has contributions.
  if (idx >= 0 && sorted[idx].count === 0) {
    idx -= 1;
  }
  while (idx >= 0 && sorted[idx].count > 0) {
    current += 1;
    idx -= 1;
  }

  return {
    currentStreak: current,
    longestStreak: longest,
    longestStreakRange: longest > 0 && longestStart && longestEnd
      ? `${formatShortDate(longestStart)} – ${formatShortDate(longestEnd)}`
      : 'No streak recorded',
  };
}

function levelToNumber(level) {
  switch (level) {
    case 'FIRST_QUARTILE': return 1;
    case 'SECOND_QUARTILE': return 2;
    case 'THIRD_QUARTILE': return 3;
    case 'FOURTH_QUARTILE': return 4;
    default: return 0;
  }
}

async function fetchContributionsGraphQL(username, year, token) {
  const query = `query ($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
            }
          }
        }
      }
    }
  }`;
  const variables = {
    login: username,
    from: `${year}-01-01T00:00:00Z`,
    to: `${year}-12-31T23:59:59Z`,
  };
  const { data } = await fetchJson(`${API_BASE}/graphql`, {
    method: 'POST',
    headers: buildHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ query, variables }),
  });
  if (data.errors?.length) {
    throw new Error(data.errors.map((e) => e.message).join('; '));
  }
  const calendar = data?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar) {
    throw new Error(`No contribution calendar returned for ${username} in ${year}.`);
  }
  const days = calendar.weeks.flatMap((week) =>
    week.contributionDays.map((day) => ({
      date: day.date,
      count: day.contributionCount,
      level: levelToNumber(day.contributionLevel),
    })),
  );
  return {
    year,
    totalContributions: calendar.totalContributions,
    ...computeStreaks(days),
    days,
  };
}

async function fetchAllOwnedRepos(username, token) {
  const repos = [];
  for (let page = 1; page <= 10; page += 1) {
    const url = `${API_BASE}/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated&type=owner&page=${page}`;
    const { data } = await fetchJson(url, { headers: buildHeaders(token) });
    if (!Array.isArray(data) || data.length === 0) break;
    repos.push(...data);
    if (data.length < 100) break;
  }
  return repos;
}

async function main() {
  await loadLocalEnv();
  const rawToken = process.env.GITHUB_TOKEN?.trim() || '';
  const token = rawToken && rawToken !== 'your_github_token_here' ? rawToken : '';

  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const username = config?.personal?.username;
  if (!username) {
    throw new Error('profile/config.json is missing personal.username.');
  }

  console.log(`Fetching public GitHub data for @${username} (${token ? 'authenticated' : 'unauthenticated REST'})...`);

  let existingData = null;
  try {
    existingData = JSON.parse(await readFile(outputPath, 'utf8'));
  } catch {
    // No existing cache yet.
  }

  // 1. Profile info (required — if this fails, keep previous valid cache).
  let profileData;
  try {
    const { data } = await fetchJson(`${API_BASE}/users/${encodeURIComponent(username)}`, {
      headers: buildHeaders(token),
    });
    profileData = {
      login: data.login,
      name: data.name ?? null,
      htmlUrl: data.html_url,
      publicRepos: data.public_repos,
      followers: data.followers,
      following: data.following,
      createdAt: data.created_at,
    };
  } catch (error) {
    console.error(`Failed to fetch GitHub profile for @${username}: ${error.message}`);
    if (existingData) {
      console.warn('Preserving existing valid profile/data/github-stats.json fallback.');
      return;
    }
    process.exitCode = 1;
    return;
  }

  // 2. Public owned repositories.
  let repositories = [];
  let repoStats = {
    available: false,
    totalPublicRepos: profileData.publicRepos,
    ownedNonForkRepos: 0,
    totalStars: 0,
    totalForks: 0,
    recentlyUpdated: [],
    items: [],
    reason: null,
  };
  try {
    repositories = await fetchAllOwnedRepos(username, token);
    const nonForkRepos = repositories.filter((repo) => !repo.fork);
    const totalStars = nonForkRepos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0);
    const totalForks = nonForkRepos.reduce((sum, repo) => sum + (repo.forks_count || 0), 0);
    const items = nonForkRepos.map((repo) => ({
      name: repo.name,
      description: repo.description || null,
      url: repo.html_url,
      primaryLanguage: repo.language || null,
      stars: repo.stargazers_count || 0,
      forks: repo.forks_count || 0,
      updatedAt: repo.updated_at,
      pushedAt: repo.pushed_at,
    }));
    repoStats = {
      available: true,
      totalPublicRepos: profileData.publicRepos,
      ownedReposFetched: repositories.length,
      ownedNonForkRepos: nonForkRepos.length,
      totalStars,
      totalForks,
      recentlyUpdated: items.slice(0, 6),
      items,
      reason: null,
    };
  } catch (error) {
    repoStats.reason = `Failed to fetch repositories: ${error.message}`;
    console.warn(repoStats.reason);
  }

  // 3. Aggregated language bytes from owned non-fork public repositories.
  const languageBytes = new Map();
  let languagesAvailable = false;
  let reposScanned = 0;
  let languageReason = null;
  if (repoStats.available) {
    for (const repo of repoStats.items) {
      try {
        const url = `${API_BASE}/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/languages`;
        const { data, rateLimitRemaining } = await fetchJson(url, { headers: buildHeaders(token) });
        for (const [lang, bytes] of Object.entries(data)) {
          languageBytes.set(lang, (languageBytes.get(lang) || 0) + Number(bytes));
        }
        reposScanned += 1;
        if (rateLimitRemaining !== null && rateLimitRemaining <= 2) {
          languageReason = 'Stopped language scan early due to low GitHub API rate limit.';
          console.warn(languageReason);
          break;
        }
      } catch (error) {
        languageReason = `Partial language fetch failure at ${repo.name}: ${error.message}`;
        console.warn(languageReason);
        if (error.status === 403 || error.status === 429) break;
      }
    }
    languagesAvailable = reposScanned > 0 && languageBytes.size > 0;
  } else {
    languageReason = 'Repository list unavailable.';
  }

  const totalLanguageBytes = [...languageBytes.values()].reduce((sum, b) => sum + b, 0);
  const languageDistribution = buildLanguageDistribution(languageBytes);
  const languages = {
    available: languagesAvailable,
    reposScanned,
    totalBytes: totalLanguageBytes,
    rawBytes: Object.fromEntries([...languageBytes.entries()].sort((a, b) => b[1] - a[1])),
    distribution: languageDistribution,
    reason: languageReason,
  };

  // 4. Authored public pull requests and issues (clearly distinguished from others).
  const pullRequests = { available: false, authoredPublicCount: null, reason: null };
  try {
    const { data } = await fetchJson(
      `${API_BASE}/search/issues?q=${encodeURIComponent(`type:pr author:${username} is:public`)}&per_page=1`,
      { headers: buildHeaders(token) },
    );
    pullRequests.available = typeof data.total_count === 'number';
    pullRequests.authoredPublicCount = data.total_count;
  } catch (error) {
    pullRequests.reason = `Failed to fetch authored PR count: ${error.message}`;
    console.warn(pullRequests.reason);
  }

  const issues = { available: false, authoredPublicCount: null, reason: null };
  try {
    const { data } = await fetchJson(
      `${API_BASE}/search/issues?q=${encodeURIComponent(`type:issue author:${username} is:public`)}&per_page=1`,
      { headers: buildHeaders(token) },
    );
    issues.available = typeof data.total_count === 'number';
    issues.authoredPublicCount = data.total_count;
  } catch (error) {
    issues.reason = `Failed to fetch authored issue count: ${error.message}`;
    console.warn(issues.reason);
  }

  // 5. Contribution calendar via GraphQL (requires GITHUB_TOKEN).
  const currentYear = new Date().getUTCFullYear();
  const previousYear = currentYear - 1;
  let contributions = {
    available: false,
    source: 'graphql',
    currentYear: null,
    previousYear: null,
    reason: 'GitHub GraphQL contribution calendar requires GITHUB_TOKEN in environment or .env.',
  };
  if (token) {
    try {
      const current = await fetchContributionsGraphQL(username, currentYear, token);
      let previous = null;
      try {
        previous = await fetchContributionsGraphQL(username, previousYear, token);
      } catch (error) {
        console.warn(`Previous year (${previousYear}) contribution fetch failed: ${error.message}`);
      }
      contributions = {
        available: true,
        source: 'graphql',
        currentYear: current,
        previousYear: previous,
        reason: null,
      };
    } catch (error) {
      contributions.reason = `GraphQL contribution fetch failed: ${error.message}`;
      console.warn(contributions.reason);
    }
  }

  const payload = {
    schemaVersion: 1,
    username: profileData.login,
    fetchedAt: new Date().toISOString(),
    authenticated: Boolean(token),
    availability: {
      profile: true,
      repositories: repoStats.available,
      languages: languages.available,
      pullRequests: pullRequests.available,
      issues: issues.available,
      contributions: contributions.available,
    },
    profile: profileData,
    repositories: repoStats,
    languages,
    pullRequests,
    issues,
    contributions,
  };

  await mkdir(dataDir, { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  console.log(`Saved normalized GitHub stats to profile/data/github-stats.json`);
  console.log(`  Public repos: ${profileData.publicRepos} (non-fork owned: ${repoStats.ownedNonForkRepos})`);
  console.log(`  Stars: ${repoStats.totalStars} | Forks: ${repoStats.totalForks}`);
  console.log(`  Followers: ${profileData.followers} | Following: ${profileData.following}`);
  console.log(`  Authored PRs: ${pullRequests.available ? pullRequests.authoredPublicCount : 'unavailable'}`);
  console.log(`  Authored Issues: ${issues.available ? issues.authoredPublicCount : 'unavailable'}`);
  console.log(`  Languages: ${languages.available ? languages.distribution.map((l) => `${l.name} ${l.percent}%`).join(', ') : 'unavailable'}`);
  console.log(`  Contributions (GraphQL): ${contributions.available ? `${contributions.currentYear.totalContributions} in ${currentYear}` : `unavailable (${contributions.reason})`}`);
}

main().catch((error) => {
  console.error(`GitHub fetch failed: ${error.message}`);
  process.exitCode = 1;
});
