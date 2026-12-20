import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = path.dirname(fileURLToPath(import.meta.url));
const cardsDir = path.join(profileDir, 'cards');
const configPath = path.join(profileDir, 'config.json');
const statsPath = path.join(profileDir, 'data', 'github-stats.json');

const TOKEN_PATTERN = /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,})\b/;

function checkXml(xml) {
  const errors = [];
  const stack = [];
  const cleaned = xml
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');

  const tagRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z_][\w:.-]*)(\s[^<>]*?)?(\/?)>/g;
  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    if (match[0].startsWith('<!--')) continue;
    const full = match[0];
    const name = match[1];
    const selfClose = match[3] === '/';
    const isClose = full.startsWith('</');
    if (isClose) {
      const top = stack.pop();
      if (top !== name) errors.push(`Mismatched close tag </${name}>, expected </${top}>`);
    } else if (!selfClose) {
      stack.push(name);
    }
    if (match[2] && /&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(match[2])) {
      errors.push(`Unescaped & in tag <${name}>`);
    }
  }
  if (stack.length) errors.push(`Unclosed tags: ${stack.join(', ')}`);

  const stripped = cleaned.replace(/<[^>]+>/g, '');
  if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(stripped)) {
    errors.push('Unescaped & in text content');
  }
  return errors;
}

async function main() {
  let failed = false;

  // 1. Validate config.json
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const expectedUsername = config?.personal?.username;
  if (!expectedUsername) {
    console.error('FAIL config.json: missing personal.username');
    failed = true;
  }

  // 2. Validate cached GitHub stats JSON if present
  try {
    await access(statsPath);
    const rawStats = await readFile(statsPath, 'utf8');
    if (TOKEN_PATTERN.test(rawStats)) {
      console.error('FAIL github-stats.json: potential GitHub token detected!');
      failed = true;
    }
    const stats = JSON.parse(rawStats);
    if (stats.username !== expectedUsername) {
      console.error(`FAIL github-stats.json: username mismatch (${stats.username} vs ${expectedUsername})`);
      failed = true;
    } else if (stats.languages?.available) {
      const sum = stats.languages.distribution.reduce((acc, item) => acc + item.percent, 0);
      if (sum !== 100) {
        console.error(`FAIL github-stats.json: language percentages sum to ${sum}, expected 100`);
        failed = true;
      } else {
        console.log(`OK   github-stats.json (@${stats.username}, repos=${stats.profile.publicRepos}, stars=${stats.repositories.totalStars}, langSum=100%, contributions=${stats.contributions.available ? 'live' : 'unavailable'})`);
      }
    } else {
      console.log(`OK   github-stats.json (@${stats.username}, languages unavailable)`);
    }
  } catch {
    console.log('INFO github-stats.json not present (optional before fetch).');
  }

  // 3. Validate all 24 SVG cards
  const files = (await readdir(cardsDir)).filter((f) => f.endsWith('.svg')).sort();
  if (files.length !== 24) {
    console.error(`FAIL Expected 24 SVG files, found ${files.length}`);
    failed = true;
  }

  for (const file of files) {
    const content = await readFile(path.join(cardsDir, file), 'utf8');
    const errs = checkXml(content);
    const rootMatch = content.match(/<svg\b([^>]*)>/);
    const w = rootMatch?.[1].match(/\bwidth="([^"]+)"/)?.[1];
    const h = rootMatch?.[1].match(/\bheight="([^"]+)"/)?.[1];
    const vb = rootMatch?.[1].match(/\bviewBox="([^"]+)"/)?.[1];

    if (!w || !h || !vb) errs.push('Missing width/height/viewBox');
    if (vb && w && h && vb !== `0 0 ${w} ${h}`) errs.push(`viewBox mismatch: ${vb} vs ${w}x${h}`);
    if (/<script\b/i.test(content)) errs.push('Contains <script>');
    if (/<foreignObject\b/i.test(content)) errs.push('Contains <foreignObject>');
    if (/@import\s|@font-face\s|<image\b/i.test(content)) errs.push('Contains external font/image dependency');
    if (!/@keyframes\s+/i.test(content)) errs.push('Missing @keyframes');
    if (!/prefers-reduced-motion\s*:\s*reduce/i.test(content)) errs.push('Missing prefers-reduced-motion');
    if (TOKEN_PATTERN.test(content)) errs.push('Potential GitHub token leak detected');

    const ids = new Set([...content.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]));
    const aria = rootMatch?.[1].match(/aria-labelledby="([^"]+)"/)?.[1]?.split(/\s+/) ?? [];
    for (const ref of aria) {
      if (!ids.has(ref)) errs.push(`Broken aria-labelledby ref: ${ref}`);
    }
    for (const refMatch of content.matchAll(/url\(#([^)]+)\)/g)) {
      if (!ids.has(refMatch[1])) errs.push(`Broken url(#...) ref: ${refMatch[1]}`);
    }

    if (errs.length) {
      failed = true;
      console.error(`FAIL ${file}: ${errs.join('; ')}`);
    } else {
      console.log(`OK   ${file.padEnd(22)} ${(w + 'x' + h).padEnd(10)} anim=yes rmm=yes`);
    }
  }

  console.log(`Validation summary: ${failed ? 'FAILED' : 'PASSED'} (${files.length} SVG cards checked)`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(`Validation error: ${error.message}`);
  process.exitCode = 1;
});
