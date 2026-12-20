import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';

const profileDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(profileDir, '..');
const configPath = path.join(profileDir, 'config.json');
const outputDir = path.join(profileDir, 'cards');
const cardWidth = 1280;

const palettes = {
  dark: ['#16301F', '#1D4329', '#255A35', '#2D7042', '#37864E', '#46A962', '#69D98A'],
  light: ['#E4F2E7', '#CBE7D1', '#A9D8B5', '#82C893', '#5BB271', '#39984F', '#237A3C'],
};

const iconNames = {
  'Java': 'siOpenjdk',
  'JavaScript': 'siJavascript',
  'Python': 'siPython',
  'C': 'siC',
  'React Native': 'siReact',
  'Node.js': 'siNodedotjs',
  'Express.js': 'siExpress',
  'Spring Boot': 'siSpringboot',
  'MySQL': 'siMysql',
  'MongoDB': 'siMongodb',
  'PostgreSQL': 'siPostgresql',
  'Supabase': 'siSupabase',
  'AWS': 'siAmazonaws',
  'Git': 'siGit',
  'GitHub': 'siGithub',
  'Docker': 'siDocker',
  'Instagram': 'siInstagram',
  'LinkedIn': 'siLinkedin',
  'Email': 'siGmail',
};

const pixelLetters = {
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '11001', '10101', '10011', '10011', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
};

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function color(value, field) {
  if (typeof value !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(value)) {
    throw new Error(`Invalid theme color at ${field}; expected a six-digit hex color.`);
  }
  return value;
}

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('profile/config.json must contain a JSON object.');
  }
  const personal = config.personal;
  for (const field of ['username', 'name', 'role', 'location']) {
    if (typeof personal?.[field] !== 'string' || !personal[field].trim()) {
      throw new Error(`profile/config.json is missing required personal.${field}.`);
    }
  }
  if (!Array.isArray(config.techStack)) {
    throw new Error('profile/config.json techStack must be an array.');
  }
  if (!Array.isArray(config.projects)) {
    throw new Error('profile/config.json projects must be an array.');
  }
  if (!config.themes || typeof config.themes !== 'object') {
    throw new Error('profile/config.json themes must define dark and light palettes.');
  }
  for (const themeName of ['dark', 'light']) {
    const theme = config.themes[themeName];
    if (!theme || typeof theme !== 'object') {
      throw new Error(`profile/config.json themes.${themeName} is required.`);
    }
    for (const key of ['background', 'card', 'border', 'primary', 'highlight']) {
      color(theme[key], `themes.${themeName}.${key}`);
    }
  }
  if (config.techStack.length > 16) {
    throw new Error('profile/config.json techStack must contain no more than 16 technologies.');
  }
}

const FONT_SANS = 'Inter, Segoe UI, -apple-system, BlinkMacSystemFont, Arial, sans-serif';
const FONT_MONO = 'Cascadia Code, Consolas, Liberation Mono, Menlo, monospace';

const themeColors = {
  dark: {
    mainText: '#E8F5EB',
    secondaryText: '#A7B8AA',
    surfaceTint: '#16241B',
    shadow: '#080E0A',
    accentText: '#69D98A',
    dotMuted: '#285B3A',
  },
  light: {
    mainText: '#18251B',
    secondaryText: '#637367',
    surfaceTint: '#F6FBF7',
    shadow: '#D5E5D9',
    accentText: '#237A3C',
    dotMuted: '#C5DEC9',
  },
};

function getThemeColors(themeName, theme) {
  const palette = themeColors[themeName];
  return {
    ...palette,
    accentText: themeName === 'dark' ? theme.highlight : theme.primary,
  };
}

function svgStart(themeName, theme, title, width, height, styles = '', defs = '') {
  const c = getThemeColors(themeName, theme);
  const baseCss = `
  .anim { transform-box: fill-box; transform-origin: center; }
  @media (prefers-reduced-motion: reduce) {
    .anim, .sweep-bar { animation: none !important; opacity: 1 !important; transform: none !important; stroke-dashoffset: 0 !important; }
    .sweep-bar { opacity: 0 !important; }
  }`;
  const styleBlock = `<style>\n${baseCss}\n${styles}\n</style>`;
  const defsBlock = defs ? `\n<defs>\n${defs}\n</defs>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description">
<title id="title">${escapeXml(title)}</title>
<desc id="description">${escapeXml(title)} card in ${themeName} theme.</desc>${defsBlock}
${styleBlock}
<rect width="${width}" height="${height}" rx="24" fill="${theme.background}"/>
<rect x="20" y="22" width="${width - 40}" height="${height - 36}" rx="18" fill="${c.shadow}" opacity="0.45"/>
<rect x="18" y="18" width="${width - 36}" height="${height - 36}" rx="18" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
<g font-family="${FONT_SANS}" fill="${c.mainText}">`;
}

function svgEnd() {
  return '</g>\n</svg>\n';
}

function text(x, y, value, size = 20, fill = 'currentColor', weight = 400, extra = '') {
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" ${extra}>${escapeXml(value)}</text>`;
}

function roundedRect(x, y, width, height, fill, radius = 10, stroke = 'none', strokeWidth = 1.25) {
  const strokeAttr = stroke === 'none' ? '' : ` stroke="${stroke}" stroke-width="${strokeWidth}"`;
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"${strokeAttr}/>`;
}

function sectionTitle(label, themeName, theme, subtitle = '') {
  const c = getThemeColors(themeName, theme);
  return `${text(58, 74, label, 26, c.accentText, 700, 'letter-spacing="0.4"')}
${subtitle ? text(58, 100, subtitle, 13.5, c.secondaryText, 400) : ''}`;
}

function themeNameText(theme) {
  return theme.background.toLowerCase() === '#101a14' ? themeColors.dark.secondaryText : themeColors.light.secondaryText;
}

function makeDocument(themeName, theme, title, width, height, content, styles = '', defs = '') {
  return `${svgStart(themeName, theme, title, width, height, styles, defs)}\n${content}${svgEnd()}`;
}

function findSimpleIcon(technology) {
  const iconName = iconNames[technology];
  return iconName ? simpleIcons[iconName] : undefined;
}

function iconMarkup(technology, x, y, size, theme, themeName = 'dark') {
  const c = getThemeColors(themeName, theme);
  const icon = findSimpleIcon(technology);
  if (icon) {
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="${c.accentText}" d="${icon.path}"/></svg>`;
  }
  const initial = [...technology][0]?.toUpperCase() ?? '?';
  return `${roundedRect(x, y, size, size, theme.border, 8)}
${text(x + size / 2, y + size * 0.69, initial, size * 0.55, c.accentText, 700, 'text-anchor="middle"')}`;
}

function hexToRgb(hex) {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
}

const AVATAR_GRID_SIZE = 48;

const avatarPalettes = {
  // Ordered dark shadow -> bright green highlight (not inverted)
  dark: ['#0F2116', '#163222', '#1F4730', '#2B6040', '#387B52', '#499966', '#5FBC7D', '#80E09E'],
  // Deep forest-green shadows -> medium sage/green midtones -> controlled pale-green highlights
  light: ['#132D1B', '#1C4428', '#265D36', '#337646', '#46915B', '#60AB75', '#82C293', '#A8D8B4'],
};

function mapDarkAvatarTone(luminance) {
  // Gamma < 1 lifts shadows slightly so hair and facial features stay distinct on dark cards.
  const corrected = Math.pow(Math.max(0, Math.min(1, luminance)), 0.88);
  const index = Math.round(corrected * (avatarPalettes.dark.length - 1));
  return avatarPalettes.dark[Math.max(0, Math.min(avatarPalettes.dark.length - 1, index))];
}

function mapLightAvatarTone(luminance) {
  // Separate light-theme mapping: keeps deep forest shadows, rich sage midtones, and avoids white washout.
  const corrected = Math.pow(Math.max(0, Math.min(1, luminance)), 0.94);
  const index = Math.round(corrected * (avatarPalettes.light.length - 1));
  return avatarPalettes.light[Math.max(0, Math.min(avatarPalettes.light.length - 1, index))];
}

function normalizeLuminance(rawValues) {
  const sorted = [...rawValues].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.02)];
  const high = sorted[Math.floor(sorted.length * 0.97)];
  const span = Math.max(1, high - low);
  return rawValues.map((value) => {
    const stretched = (value - low) / span;
    return Math.max(0, Math.min(1, stretched));
  });
}

async function loadAvatarGrid(config) {
  const total = AVATAR_GRID_SIZE * AVATAR_GRID_SIZE;
  const configuredPath = typeof config.personal.avatar === 'string'
    ? path.resolve(projectRoot, config.personal.avatar)
    : '';
  if (configuredPath) {
    try {
      await access(configuredPath);
      const { data, info } = await sharp(configuredPath)
        .rotate()
        .resize(AVATAR_GRID_SIZE, AVATAR_GRID_SIZE, { fit: 'cover', position: 'north' })
        .flatten({ background: '#FFFFFF' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const rawLuminance = Array.from({ length: total }, (_, index) => {
        const offset = index * info.channels;
        const [red, green, blue] = data.subarray(offset, offset + 3);
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      });
      return normalizeLuminance(rawLuminance);
    } catch (error) {
      console.warn(`Avatar unavailable at ${configuredPath}; using a neutral placeholder (${error.message}).`);
    }
  }

  return Array.from({ length: total }, (_, index) => {
    const x = index % AVATAR_GRID_SIZE;
    const y = Math.floor(index / AVATAR_GRID_SIZE);
    const cx = (AVATAR_GRID_SIZE - 1) / 2;
    const dx = x - cx;
    const dy = y - AVATAR_GRID_SIZE * 0.375;
    const head = dx * dx + dy * dy <= (AVATAR_GRID_SIZE * 0.175) ** 2 && y < AVATAR_GRID_SIZE * 0.55;
    const shoulders = y >= AVATAR_GRID_SIZE * 0.55 && y < AVATAR_GRID_SIZE * 0.95 && Math.abs(dx) <= (y - AVATAR_GRID_SIZE * 0.45) * 0.8;
    return head || shoulders ? 0.55 : 0.12;
  });
}

function renderPixelName(name, x, y, cellSize, gap, fill) {
  const letters = [...name.toUpperCase()].map((letter) => pixelLetters[letter]).filter(Boolean);
  const parts = [];
  letters.forEach((rows, letterIndex) => {
    const letterCells = [];
    rows.forEach((row, rowIndex) => {
      [...row].forEach((on, colIndex) => {
        if (on === '1') {
          const px = x + letterIndex * (cellSize * 5 + gap * 5) + colIndex * (cellSize + gap);
          const py = y + rowIndex * (cellSize + gap);
          letterCells.push(`<rect x="${px}" y="${py}" width="${cellSize}" height="${cellSize}" rx="3" fill="${fill}"/>`);
        }
      });
    });
    parts.push(`<g class="anim nm-${letterIndex}">\n${letterCells.join('\n')}\n</g>`);
  });
  return parts.join('\n');
}

function renderHeader(themeName, theme, config, avatarGrid) {
  const waves = Array.from({ length: 12 }, () => []);
  const gridSize = AVATAR_GRID_SIZE;
  const boxSize = 320;
  const pitch = boxSize / gridSize;
  const cell = Number((pitch - 0.8).toFixed(2));
  const gridX = 76;
  const gridY = 48;
  const mapTone = themeName === 'dark' ? mapDarkAvatarTone : mapLightAvatarTone;
  const maxSum = (gridSize - 1) * 2;
  for (let y = 0; y < gridSize; y += 1) {
    for (let x = 0; x < gridSize; x += 1) {
      const luminance = avatarGrid[y * gridSize + x];
      const wave = Math.min(11, Math.floor(((x + y) / maxSum) * 12));
      const px = (gridX + x * pitch).toFixed(1);
      const py = (gridY + y * pitch).toFixed(1);
      waves[wave].push(`<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="1.6" fill="${mapTone(luminance)}"/>`);
    }
  }
  const avatarMarkup = waves.map((rects, idx) => `<g class="anim av-w${idx}">\n${rects.join('\n')}\n</g>`).join('\n');
  const username = config.personal.name.toUpperCase().replace(/[^A-Z]/g, '');
  const letterCount = [...username].filter((letter) => pixelLetters[letter]).length;
  const nameGrid = renderPixelName(username, 470, 115, 13, 3, theme.highlight);
  const nameWidth = letterCount * (13 * 5 + 3 * 5);
  const nameHeight = 7 * (13 + 3);
  const defs = `  <linearGradient id="header-sweep" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${theme.highlight}" stop-opacity="0"/>
    <stop offset="50%" stop-color="${theme.highlight}" stop-opacity="0.38"/>
    <stop offset="100%" stop-color="${theme.highlight}" stop-opacity="0"/>
  </linearGradient>
  <clipPath id="header-name-clip">
    <rect x="466" y="108" width="${nameWidth + 8}" height="${nameHeight + 14}" rx="6"/>
  </clipPath>`;
  const waveRules = waves.map((_, idx) => {
    const start = (idx * 1.1).toFixed(1);
    const settle = (idx * 1.1 + 7).toFixed(1);
    const clearStart = (76 + (11 - idx) * 0.8).toFixed(1);
    const clearEnd = (clearStart * 1 + 10).toFixed(1);
    return `  @keyframes av-w${idx} {
    0%, ${start}% { opacity: 0; transform: scale(0.5); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.5); }
  }
  .av-w${idx} { animation: av-w${idx} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const letterRules = Array.from({ length: letterCount }, (_, idx) => {
    const start = (6 + idx * 2.2).toFixed(1);
    const settle = (start * 1 + 6).toFixed(1);
    const clearStart = (78 + (letterCount - 1 - idx) * 1.4).toFixed(1);
    const clearEnd = (clearStart * 1 + 9).toFixed(1);
    return `  @keyframes nm-${idx} {
    0%, ${start}% { opacity: 0; transform: translateY(-10px); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateY(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateY(6px); }
  }
  .nm-${idx} { animation: nm-${idx} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const styles = `${waveRules}
${letterRules}
  @keyframes header-meta {
    0%, 16% { opacity: 0; transform: translateY(8px); }
    24%, 76% { opacity: 1; transform: translateY(0); }
    88%, 100% { opacity: 0; transform: translateY(4px); }
  }
  @keyframes header-sweep-move {
    0%, 26% { opacity: 0; transform: translateX(-${nameWidth + 140}px); }
    32% { opacity: 1; }
    56% { opacity: 1; transform: translateX(${nameWidth + 140}px); }
    60%, 100% { opacity: 0; transform: translateX(${nameWidth + 140}px); }
  }
  .header-meta { animation: header-meta 12s ease-out infinite; }
  .sweep-bar { opacity: 0; animation: header-sweep-move 12s ease-in-out infinite; }`;
  const c = getThemeColors(themeName, theme);
  const avatarFrame = roundedRect(gridX - 10, gridY - 10, boxSize + 19, boxSize + 19, theme.background, 14, theme.border, 1.5);
  const themeBadge = `${roundedRect(1136, 366, 74, 24, theme.background, 6, theme.border, 1)}
${text(1173, 382, themeName.toUpperCase(), 10.5, c.secondaryText, 700, `text-anchor="middle" font-family="${FONT_MONO}" letter-spacing="0.8"`)}`;
  const content = `  ${avatarFrame}
  <g class="anim header-meta">${text(gridX + 160, 394, `@${config.personal.username}`, 14, c.secondaryText, 600, `text-anchor="middle" font-family="${FONT_MONO}"`)}</g>
${avatarMarkup}
${nameGrid}
<g clip-path="url(#header-name-clip)" aria-hidden="true">
  <rect class="sweep-bar" x="470" y="108" width="120" height="${nameHeight + 14}" fill="url(#header-sweep)"/>
</g>
<g class="anim header-meta">
${text(470, 294, config.personal.role, 27, c.accentText, 700)}
${text(470, 330, config.personal.location, 18, c.secondaryText, 500)}
${roundedRect(470, 352, 4, 28, theme.primary, 2)}
${text(488, 372, config.personal.currentFocus || 'Building software', 15.5, c.mainText, 500)}
</g>
${themeBadge}`;
  return makeDocument(themeName, theme, `${config.personal.name} profile header`, cardWidth, 420, content, styles, defs);
}

function renderAbout(themeName, theme, config) {
  const focus = config.personal.currentFocus || 'Focus not configured';
  const learning = Array.isArray(config.personal.learning) ? config.personal.learning : [];
  const interests = Array.isArray(config.personal.interests) ? config.personal.interests : [];
  const rows = [
    { hash: 'a71c0de', description: `Set current focus: ${focus}`, date: '2025-03-14' },
    { hash: 'b82d1ef', description: `Learning: ${learning.slice(0, 3).join(', ') || 'not configured'}`, date: '2025-02-08' },
    { hash: 'c93e2fa', description: `Interests: ${interests.slice(0, 2).join(', ') || 'not configured'}`, date: '2025-01-22' },
    { hash: 'd04f3ab', description: `Profile for ${config.personal.role} in ${config.personal.location}`, date: '2025-01-05' },
  ];
  const rowStyles = rows.map((_, index) => {
    const nodeStart = (6 + index * 4).toFixed(1);
    const nodeEnd = (nodeStart * 1 + 4).toFixed(1);
    const msgStart = (8 + index * 4).toFixed(1);
    const msgEnd = (msgStart * 1 + 5).toFixed(1);
    const clearStart = (76 + (3 - index) * 2).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes ab-node-${index} {
    0%, ${nodeStart}% { opacity: 0; transform: scale(0.1); }
    ${nodeEnd}%, ${clearStart}% { opacity: 1; transform: scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.1); }
  }
  @keyframes ab-msg-${index} {
    0%, ${msgStart}% { opacity: 0; transform: translateX(-12px); }
    ${msgEnd}%, ${clearStart}% { opacity: 1; transform: translateX(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateX(8px); }
  }
  .ab-node-${index} { animation: ab-node-${index} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
  .ab-msg-${index} { animation: ab-msg-${index} 12s ease-out infinite; }`;
  }).join('\n');
  const styles = `  @keyframes ab-branch {
    0%, 2% { stroke-dashoffset: 168; }
    20%, 76% { stroke-dashoffset: 0; }
    90%, 100% { stroke-dashoffset: 168; }
  }
  @keyframes ab-head {
    0%, 1% { opacity: 0; transform: translateY(-6px); }
    8%, 76% { opacity: 1; transform: translateY(0); }
    88%, 100% { opacity: 0; transform: translateY(-4px); }
  }
  .ab-branch { stroke-dasharray: 168; stroke-dashoffset: 0; animation: ab-branch 12s ease-in-out infinite; }
  .ab-head { animation: ab-head 12s ease-out infinite; }
${rowStyles}`;
  const c = getThemeColors(themeName, theme);
  const content = `${sectionTitle('ABOUT · PROFILE CONFIG', themeName, theme, 'Illustrative entries · sample hashes and dates, not repository history')}
${roundedRect(58, 122, 1164, 282, theme.background, 14, theme.border, 1.25)}
<line x1="58" y1="172" x2="1222" y2="172" stroke="${theme.border}" stroke-width="1" opacity="0.65"/>
<g class="anim ab-head">
${roundedRect(82, 136, 134, 24, theme.card, 6, theme.border, 1)}
${text(149, 152, 'HEAD -> main', 12, c.accentText, 700, `text-anchor="middle" font-family="${FONT_MONO}"`)}
${text(1192, 152, 'git log --oneline', 11.5, c.secondaryText, 500, `text-anchor="end" font-family="${FONT_MONO}"`)}
</g>
<path class="anim ab-branch" d="M92 186 V354" stroke="${theme.border}" stroke-width="2.5" fill="none"/>
${rows.map((row, index) => {
  const y = 212 + index * 50;
  const divider = index < rows.length - 1
    ? `<line x1="116" y1="${y + 20}" x2="1192" y2="${y + 20}" stroke="${theme.border}" stroke-width="1" opacity="0.3"/>`
    : '';
  return `<circle class="anim ab-node-${index}" cx="92" cy="${y - 5}" r="6" fill="${theme.primary}" stroke="${theme.background}" stroke-width="2"/>
<g class="anim ab-msg-${index}">
${text(116, y, row.hash, 14, c.accentText, 700, `font-family="${FONT_MONO}"`)}
${text(218, y, row.description, 15.5, c.mainText, 500)}
${text(1192, y, row.date, 12.5, c.secondaryText, 400, `text-anchor="end" font-family="${FONT_MONO}"`)}
</g>
${divider}`;
}).join('\n')}`;
  return makeDocument(themeName, theme, 'About profile card', cardWidth, 450, content, styles);
}

function renderStack(themeName, theme, config) {
  const c = getThemeColors(themeName, theme);
  const items = config.techStack.slice(0, 16);
  const tileW = 136;
  const tileH = 114;
  const gapX = 12;
  const gapY = 16;
  const startX = 54;
  const startY = 126;
  const tileStyles = items.map((_, index) => {
    const start = (2 + index * 1.1).toFixed(1);
    const settle = (start * 1 + 6).toFixed(1);
    const clearStart = (75 + (items.length - 1 - index) * 0.7).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes st-${index} {
    0%, ${start}% { opacity: 0; transform: scaleX(0); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: scaleX(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scaleX(0); }
  }
  .st-${index} { animation: st-${index} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const tiles = items.map((technology, index) => {
    const x = startX + (index % 8) * (tileW + gapX);
    const y = startY + Math.floor(index / 8) * (tileH + gapY);
    const logo = iconMarkup(technology, x + 52, y + 20, 32, theme, themeName);
    return `<g class="anim st-${index}">
${roundedRect(x, y, tileW, tileH, theme.background, 14, theme.border, 1.25)}
${logo}
${text(x + tileW / 2, y + 84, technology, 13, c.mainText, 600, 'text-anchor="middle"')}
</g>`;
  });
  const missing = config.techStack.length === 0
    ? text(58, 190, 'No technologies are configured yet.', 18, c.secondaryText)
    : '';
  const content = `${sectionTitle('TECH STACK', themeName, theme, `${items.length} technologies · logos from Simple Icons where available`)}
${tiles.join('\n')}
${missing}`;
  return makeDocument(themeName, theme, 'Technology stack card', cardWidth, 410, content, tileStyles);
}

const sampleStats = [
  { label: 'Commits', value: 42, levels: [2, 3, 4, 5, 6] },
  { label: 'Pull requests', value: 8, levels: [1, 2, 2, 3, 4] },
  { label: 'Issues', value: 11, levels: [1, 2, 3, 3, 4] },
  { label: 'Stars', value: 26, levels: [2, 3, 3, 4, 5] },
  { label: 'Repositories', value: 16, levels: [2, 2, 3, 4, 4] },
];

const statsPath = path.join(profileDir, 'data', 'github-stats.json');

async function loadGitHubStats() {
  try {
    const raw = await readFile(statsPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function buildTowerLevels(value, maxVal) {
  if (value === null || value === undefined || value <= 0) {
    return [1, 1, 1, 1, 1];
  }
  const scaled = Math.max(1, Math.min(5, Math.round((value / Math.max(1, maxVal)) * 5)));
  return [
    Math.max(1, scaled - 2),
    Math.max(1, scaled - 1),
    scaled,
    Math.min(5, scaled + (scaled < 5 ? 1 : 0)),
    Math.min(5, scaled + (scaled < 5 ? 1 : 0)),
  ];
}

function renderStats(themeName, theme, githubStats = null) {
  const dropRules = Array.from({ length: 6 }, (_, row) => {
    const start = (2 + row * 2.1).toFixed(1);
    const settle = (start * 1 + 6.5).toFixed(1);
    const clearStart = (76 + (5 - row) * 1.4).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes sb-r${row} {
    0%, ${start}% { opacity: 0; transform: translateY(-28px); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateY(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateY(12px); }
  }
  .sb-r${row} { animation: sb-r${row} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const numRules = sampleStats.map((_, index) => {
    const start = (16 + index * 1.3).toFixed(1);
    const settle = (start * 1 + 5).toFixed(1);
    const clearStart = (75 + (4 - index) * 0.8).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes sn-${index} {
    0%, ${start}% { opacity: 0; transform: translateY(8px); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateY(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateY(4px); }
  }
  .sn-${index} { animation: sn-${index} 12s ease-out infinite; }`;
  }).join('\n');
  const c = getThemeColors(themeName, theme);
  const useLive = Boolean(githubStats?.repositories?.available);
  let stats = sampleStats.map((s) => ({ ...s, badge: 'SAMPLE', muted: false }));
  let subtitle = 'SAMPLE DATA · illustrative only · not live GitHub statistics';

  if (useLive) {
    const fetchedDate = (githubStats.fetchedAt || '').slice(0, 10) || 'unknown date';
    const repos = githubStats.profile?.publicRepos ?? githubStats.repositories.totalPublicRepos;
    const stars = githubStats.repositories.totalStars;
    const forks = githubStats.repositories.totalForks;
    const prs = githubStats.pullRequests?.available ? githubStats.pullRequests.authoredPublicCount : null;
    const issues = githubStats.issues?.available ? githubStats.issues.authoredPublicCount : null;
    const maxVal = Math.max(1, repos || 0, stars || 0, forks || 0, prs || 0, issues || 0);
    stats = [
      { label: 'Public repos', value: repos, levels: buildTowerLevels(repos, maxVal), badge: 'LIVE', muted: false },
      { label: 'Stars', value: stars, levels: buildTowerLevels(stars, maxVal), badge: 'LIVE', muted: false },
      { label: 'Forks', value: forks, levels: buildTowerLevels(forks, maxVal), badge: 'LIVE', muted: false },
      { label: 'Authored PRs', value: prs === null ? 'N/A' : prs, levels: buildTowerLevels(prs, maxVal), badge: prs === null ? 'N/A' : 'LIVE', muted: prs === null },
      { label: 'Authored issues', value: issues === null ? 'N/A' : issues, levels: buildTowerLevels(issues, maxVal), badge: issues === null ? 'N/A' : 'LIVE', muted: issues === null },
    ];
    subtitle = `LIVE DATA · fetched ${fetchedDate} · @${githubStats.username}`;
  }

  const content = `${sectionTitle('GITHUB STATISTICS', themeName, theme, subtitle)}
${stats.map((stat, index) => {
  const centerX = 172 + index * 234;
  const boxX = centerX - 104;
  const towerX = centerX - 36;
  const squares = [];
  for (let col = 0; col < stat.levels.length; col += 1) {
    for (let row = 0; row < stat.levels[col]; row += 1) {
      const shade = stat.muted ? 0 : Math.min(6, 2 + ((col + row + index) % 5));
      squares.push(`<rect class="anim sb-r${row}" x="${towerX + col * 15}" y="${302 - row * 14}" width="11" height="11" rx="3" fill="${palettes[themeName][shade]}"/>`);
    }
  }
  return `${roundedRect(boxX, 126, 208, 206, theme.background, 14, theme.border, 1.25)}
${text(centerX, 156, stat.label, 15.5, c.mainText, 600, 'text-anchor="middle"')}
<g class="anim sn-${index}">
${text(centerX, 196, String(stat.value), 32, stat.muted ? c.secondaryText : c.accentText, 700, 'text-anchor="middle"')}
${roundedRect(centerX - 30, 206, 60, 17, theme.card, 5, theme.border, 1)}
${text(centerX, 218, stat.badge, 9.5, stat.badge === 'LIVE' ? c.accentText : c.secondaryText, 700, `text-anchor="middle" font-family="${FONT_MONO}" letter-spacing="0.8"`)}
</g>
${squares.join('\n')}`;
}).join('\n')}`;
  return makeDocument(themeName, theme, useLive ? 'GitHub statistics live card' : 'GitHub statistics sample card', cardWidth, 370, content, `${dropRules}\n${numRules}`);
}

const sampleLanguages = [
  { name: 'Java', percent: 28 },
  { name: 'JavaScript', percent: 20 },
  { name: 'Python', percent: 18 },
  { name: 'C', percent: 10 },
  { name: 'React Native', percent: 10 },
  { name: 'SQL', percent: 8 },
  { name: 'Other', percent: 6 },
];

function renderLanguages(themeName, theme, config, githubStats = null) {
  const useLive = Boolean(githubStats?.languages?.available && Array.isArray(githubStats.languages.distribution) && githubStats.languages.distribution.length > 0);
  const languages = useLive
    ? githubStats.languages.distribution
    : (Array.isArray(config.languages) && config.languages.length ? config.languages : sampleLanguages);
  const total = languages.reduce((sum, language) => sum + Number(language.percent), 0);
  if (languages.some((language) => typeof language.name !== 'string' || !Number.isInteger(Number(language.percent)) || Number(language.percent) < 0) || total !== 100) {
    throw new Error('profile/config.json languages must contain whole-number percentages that sum to 100.');
  }
  const cells = [];
  let index = 0;
  for (const language of languages) {
    const amount = Number(language.percent);
    for (let unit = 0; unit < amount; unit += 1) {
      cells[index] = {
        name: language.name,
        shade: Math.min(6, 2 + Math.floor((language.percent / 100) * 5)),
      };
      index += 1;
    }
  }
  const c = getThemeColors(themeName, theme);
  const gridX = 96;
  const gridY = 140;
  const size = 25;
  const gap = 5;
  const squares = cells.map((cell, cellIndex) => {
    const x = gridX + (cellIndex % 10) * (size + gap);
    const y = gridY + Math.floor(cellIndex / 10) * (size + gap);
    const band = Math.floor(cellIndex / 5);
    return `<rect class="anim lg-${band}" x="${x}" y="${y}" width="${size}" height="${size}" rx="5" fill="${palettes[themeName][cell.shade]}"/>`;
  });
  const legend = languages.map((language, legendIndex) => {
    const x = 478 + (legendIndex % 2) * 356;
    const y = 146 + Math.floor(legendIndex / 2) * 66;
    const shade = Math.min(6, 2 + Math.floor((language.percent / 100) * 5));
    return `<g class="anim lgl-${legendIndex}">
${roundedRect(x, y, 336, 48, theme.background, 10, theme.border, 1)}
${roundedRect(x + 14, y + 15, 18, 18, palettes[themeName][shade], 4)}
${text(x + 44, y + 30, language.name, 15.5, c.mainText, 600)}
${text(x + 320, y + 30, `${language.percent}%`, 15, c.accentText, 700, `text-anchor="end" font-family="${FONT_MONO}"`)}
</g>`;
  });
  const lgStyles = Array.from({ length: 20 }, (_, band) => {
    const start = (1 + band * 0.95).toFixed(2);
    const settle = (start * 1 + 4.5).toFixed(2);
    const clearStart = (75 + (19 - band) * 0.55).toFixed(2);
    const clearEnd = (clearStart * 1 + 7).toFixed(2);
    return `  @keyframes lg-${band} {
    0%, ${start}% { opacity: 0; transform: scale(0.3); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.3); }
  }
  .lg-${band} { animation: lg-${band} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const legendStyles = languages.map((_, idx) => {
    const start = (8 + idx * 1.8).toFixed(1);
    const settle = (start * 1 + 5).toFixed(1);
    const clearStart = (76 + (languages.length - 1 - idx) * 1.1).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes lgl-${idx} {
    0%, ${start}% { opacity: 0; transform: translateX(10px); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateX(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateX(6px); }
  }
  .lgl-${idx} { animation: lgl-${idx} 12s ease-out infinite; }`;
  }).join('\n');
  const isSample = !useLive && languages === sampleLanguages;
  const langSubtitle = useLive
    ? `LIVE DATA · ${githubStats.languages.reposScanned} public repos · each square represents 1%`
    : `${isSample ? 'SAMPLE DATA · ' : ''}10 × 10 grid · each square represents 1%`;
  const content = `${sectionTitle('PROGRAMMING LANGUAGES', themeName, theme, langSubtitle)}
${roundedRect(gridX - 18, gridY - 14, 10 * (size + gap) + 31, 10 * (size + gap) + 23, theme.background, 14, theme.border, 1.25)}
${squares.join('\n')}
${legend.join('\n')}
${text(gridX + 148, 456, '100 squares · percentages total 100%', 12, c.secondaryText, 500, `text-anchor="middle" font-family="${FONT_MONO}"`)}`;
  return makeDocument(themeName, theme, 'Programming languages card', cardWidth, 480, content, `${lgStyles}\n${legendStyles}`);
}

function renderStreak(themeName, theme, config, githubStats = null) {
  const hasLive = Boolean(githubStats?.contributions?.available && githubStats.contributions.currentYear?.days?.length);
  const hasStatsFile = Boolean(githubStats);
  const year = hasLive ? githubStats.contributions.currentYear.year : new Date().getFullYear();
  const streak = hasLive
    ? {
      totalContributions: githubStats.contributions.currentYear.totalContributions,
      currentStreak: githubStats.contributions.currentYear.currentStreak,
      longestStreak: githubStats.contributions.currentYear.longestStreak,
      longestStreakRange: githubStats.contributions.currentYear.longestStreakRange,
    }
    : hasStatsFile
      ? {
        totalContributions: 'N/A',
        currentStreak: 'N/A',
        longestStreak: 'N/A',
        longestStreakRange: 'Token required',
      }
      : (config.streak ?? {
        totalContributions: 638,
        currentStreak: 4,
        longestStreak: 19,
        longestStreakRange: 'Apr 8 – Apr 26',
      });
  const sample = !hasLive && !hasStatsFile && !config.streak;
  const unavailable = !hasLive && hasStatsFile;
  const start = new Date(Date.UTC(year, 0, 1));
  const mondayOffset = (start.getUTCDay() + 6) % 7;
  const totalDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
  const calendarX = 420;
  const calendarY = 156;
  const pitch = 15;
  const square = 11;
  const cells = [];
  const liveDays = hasLive ? githubStats.contributions.currentYear.days : [];
  let streakStartDay = -1;
  let streakEndDay = -1;
  if (hasLive && streak.longestStreak > 0) {
    let run = 0;
    let runStart = 0;
    for (let i = 0; i < liveDays.length; i += 1) {
      if (liveDays[i].count > 0) {
        if (run === 0) runStart = i;
        run += 1;
        if (run === streak.longestStreak) {
          streakStartDay = runStart;
          streakEndDay = i;
          break;
        }
      } else {
        run = 0;
      }
    }
  } else if (sample) {
    streakStartDay = Math.floor((Date.UTC(year, 3, 8) - Date.UTC(year, 0, 1)) / 86400000);
    streakEndDay = Math.floor((Date.UTC(year, 3, 26) - Date.UTC(year, 0, 1)) / 86400000);
  }
  const dayCount = hasLive ? Math.min(totalDays, liveDays.length) : totalDays;
  for (let day = 0; day < dayCount; day += 1) {
    const dateIso = hasLive
      ? liveDays[day].date
      : new Date(Date.UTC(year, 0, day + 1)).toISOString().slice(0, 10);
    const position = day + mondayOffset;
    const week = Math.floor(position / 7);
    const weekday = position % 7;
    let level = 0;
    if (hasLive) {
      level = liveDays[day].level;
    } else if (sample) {
      const seed = (day * 17 + Math.floor(day / 7) * 13 + 19) % 11;
      level = seed < 4 ? 0 : seed < 6 ? 1 : seed < 8 ? 2 : seed < 10 ? 3 : 4;
    }
    const wave = Math.min(13, Math.floor((week / 53) * 14));
    const inStreak = streakStartDay >= 0 && day >= streakStartDay && day <= streakEndDay;
    const streakIdx = inStreak ? day - streakStartDay : -1;
    const cls = inStreak ? `anim sk-w${wave} sk-hi-${streakIdx}` : `anim sk-w${wave}`;
    const strokeAttr = inStreak ? ` stroke="${theme.highlight}" stroke-width="1"` : '';
    const fill = unavailable ? palettes[themeName][0] : palettes[themeName][level + 1];
    const titleText = hasLive
      ? `${dateIso}: ${liveDays[day].count} contributions${inStreak ? ' (longest streak)' : ''}`
      : unavailable
        ? `${dateIso}: contribution data unavailable without GITHUB_TOKEN`
        : `${dateIso}: illustrative sample level ${level}${inStreak ? ' (longest streak)' : ''}`;
    cells.push(`<rect class="${cls}" x="${calendarX + week * pitch}" y="${calendarY + weekday * pitch}" width="${square}" height="${square}" rx="3" fill="${fill}"${strokeAttr}><title>${titleText}</title></rect>`);
  }
  const waveRules = Array.from({ length: 14 }, (_, wave) => {
    const start = (wave * 1.3).toFixed(1);
    const settle = (start * 1 + 5.5).toFixed(1);
    const clearStart = (76 + (13 - wave) * 0.8).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes sk-w${wave} {
    0%, ${start}% { opacity: 0; transform: scale(0.4); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.4); }
  }
  .sk-w${wave} { animation: sk-w${wave} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const streakCount = streakStartDay >= 0 && streakEndDay >= streakStartDay ? streakEndDay - streakStartDay + 1 : 0;
  const hiRules = streakCount > 0 ? Array.from({ length: streakCount }, (_, i) => {
    const hiStart = (22 + i * 1.1).toFixed(1);
    const hiPeak = (hiStart * 1 + 2.5).toFixed(1);
    const hiEnd = (hiStart * 1 + 8).toFixed(1);
    return `  @keyframes sk-hi-${i} {
    0%, ${hiStart}% { filter: brightness(1); stroke-opacity: 0.25; }
    ${hiPeak}% { filter: brightness(1.35); stroke-opacity: 1; }
    ${hiEnd}%, 100% { filter: brightness(1); stroke-opacity: 0.65; }
  }
  .sk-hi-${i} { animation: sk-w${Math.min(13, Math.floor((((streakStartDay + i + mondayOffset) / 7) / 53) * 14))} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite, sk-hi-${i} 12s ease-in-out infinite; }`;
  }).join('\n') : '';
  const statRule = `  @keyframes sk-stat {
    0%, 10% { opacity: 0; transform: translateY(8px); }
    22%, 76% { opacity: 1; transform: translateY(0); }
    88%, 100% { opacity: 0; transform: translateY(4px); }
  }
  .sk-stat { animation: sk-stat 12s ease-out infinite; }`;
  const c = getThemeColors(themeName, theme);
  const monthLabels = [];
  for (let month = 0; month < 12; month += 1) {
    const first = new Date(Date.UTC(year, month, 1));
    const week = Math.floor(((Date.UTC(year, month, 1) - Date.UTC(year, 0, 1)) / 86400000 + mondayOffset) / 7);
    if (month === 0 || week > 0) {
      monthLabels.push(text(calendarX + week * pitch, 145, first.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), 11.5, c.secondaryText, 500));
    }
  }
  const weekdays = ['Mon', 'Wed', 'Fri'].map((day, index) => {
    const row = index * 2;
    return text(406, calendarY + row * pitch + 9, day, 11, c.secondaryText, 400, `text-anchor="end" font-family="${FONT_MONO}"`);
  });
  const streakSubtitle = hasLive
    ? `LIVE DATA · ${year} contribution calendar · GitHub GraphQL`
    : unavailable
      ? `UNAVAILABLE · set GITHUB_TOKEN for GraphQL contribution calendar`
      : `${sample ? 'SAMPLE DATA · ' : ''}${year} contribution calendar · illustrative, not live`;
  const metricColor = unavailable ? c.secondaryText : c.accentText;
  const content = `${sectionTitle('CONTRIBUTION STREAK', themeName, theme, streakSubtitle)}
${roundedRect(58, 126, 294, 206, theme.background, 14, theme.border, 1.25)}
<g class="anim sk-stat">
${text(80, 168, String(streak.totalContributions), 32, metricColor, 700)}
${text(80, 190, 'total contributions', 12.5, c.secondaryText, 500)}
<line x1="80" y1="208" x2="330" y2="208" stroke="${theme.border}" stroke-width="1" opacity="0.5"/>
${text(80, 246, String(streak.currentStreak), 26, metricColor, 700)}
${text(80, 267, 'current streak', 12, c.secondaryText, 500)}
${text(210, 246, String(streak.longestStreak), 26, metricColor, 700)}
${text(210, 267, 'longest streak', 12, c.secondaryText, 500)}
${roundedRect(80, 286, 250, 28, theme.card, 7, theme.border, 1)}
${text(205, 304, `Longest: ${streak.longestStreakRange}`, 12, unavailable ? c.secondaryText : c.mainText, 500, `text-anchor="middle" font-family="${FONT_MONO}"`)}
</g>
${monthLabels.join('\n')}
${weekdays.join('\n')}
${cells.join('\n')}
${text(1062, 326, 'Less', 11, c.secondaryText, 400)}
${[1, 2, 3, 4, 5].map((level, index) => roundedRect(1096 + index * 16, 316, 11, 11, palettes[themeName][level], 3)).join('\n')}
${text(1184, 326, 'More', 11, c.secondaryText, 400)}`;
  return makeDocument(themeName, theme, hasLive ? 'Contribution streak calendar' : 'Contribution streak unavailable calendar', cardWidth, 370, content, `${waveRules}\n${hiRules}\n${statRule}`);
}

function hasPlaceholder(value) {
  return typeof value !== 'string' || !value.trim() || /placeholder|your[-_ ]?(name|url|email|repo)|example\.com/i.test(value);
}

function safeWebUrl(value) {
  if (hasPlaceholder(value)) return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function projectLanguage(project, config) {
  const tags = Array.isArray(project.tags) ? project.tags : [];
  return tags.find((tag) => config.techStack.includes(tag)) || 'Not specified';
}

function wrapText(value, maxLength) {
  const words = String(value).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

function renderProjects(themeName, theme, config) {
  const projects = Array.from({ length: 4 }, (_, index) => config.projects[index] || {
    name: `Project ${index + 1} needs configuration`,
    description: 'Add project details in profile/config.json.',
    tags: [],
    repoUrl: '',
  });
  const cardW = 566;
  const cardH = 160;
  const projectStyles = projects.map((_, index) => {
    const start = (2 + index * 4.5).toFixed(1);
    const settle = (start * 1 + 6.5).toFixed(1);
    const clearStart = (76 + (3 - index) * 2).toFixed(1);
    const clearEnd = (clearStart * 1 + 8).toFixed(1);
    return `  @keyframes pr-${index} {
    0%, ${start}% { opacity: 0; transform: translateY(16px) scale(0.96); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateY(0) scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateY(10px) scale(0.97); }
  }
  .pr-${index} { animation: pr-${index} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const c = getThemeColors(themeName, theme);
  const cards = projects.map((project, index) => {
    const x = 62 + (index % 2) * 590;
    const y = 130 + Math.floor(index / 2) * 180;
    const nameMissing = hasPlaceholder(project.name);
    const descriptionMissing = hasPlaceholder(project.description);
    const name = nameMissing ? `Project ${index + 1} needs configuration` : project.name;
    const description = descriptionMissing ? 'Add project details in profile/config.json.' : project.description;
    const tags = Array.isArray(project.tags)
      ? project.tags.filter((tag) => !hasPlaceholder(tag)).slice(0, 3)
      : [];
    const repoUrl = safeWebUrl(project.repoUrl);
    const language = nameMissing ? 'Not specified' : projectLanguage(project, config);
    const lines = wrapText(description, 64);
    const linkLabel = repoUrl ? 'Open repository →' : 'Repository link needs configuration';
    const nameMarkup = repoUrl
      ? `<a href="${escapeXml(repoUrl)}" target="_blank" rel="noopener noreferrer">${text(x + 24, y + 36, name, 19, c.accentText, 700)}</a>`
      : text(x + 24, y + 36, name, 19, c.accentText, 700);
    return `<g class="anim pr-${index}">
${roundedRect(x, y, cardW, cardH, theme.background, 14, theme.border, 1.25)}
${roundedRect(x + 24, y, 56, 3, theme.primary, 2)}
${roundedRect(x + cardW - 30, y + 18, 10, 10, theme.primary, 3)}
${nameMarkup}
${text(x + 24, y + 63, lines[0] || '', 13.5, c.mainText, 400)}
${text(x + 24, y + 82, lines[1] || '', 13.5, c.mainText, 400)}
${text(x + 24, y + 109, `Language: ${language}`, 12, c.secondaryText, 600)}
${tags.map((tag, tagIndex) => `${roundedRect(x + 24 + tagIndex * 116, y + 122, 106, 22, theme.card, 6, theme.border, 1)}
${text(x + 77 + tagIndex * 116, y + 137, tag, 11, c.accentText, 600, 'text-anchor="middle"')}`).join('\n')}
${text(x + cardW - 22, y + 138, linkLabel, 11, repoUrl ? c.accentText : c.secondaryText, 500, 'text-anchor="end"')}
</g>`;
  });
  const content = `${sectionTitle('FEATURED PROJECTS', themeName, theme, 'Four cards from profile/config.json · placeholder links are disabled')}
${cards.join('\n')}`;
  return makeDocument(themeName, theme, 'Featured projects', cardWidth, 510, content, projectStyles);
}

const socialCards = [
  { key: 'instagram', label: 'Instagram', icon: 'Instagram' },
  { key: 'github', label: 'GitHub', icon: 'GitHub' },
  { key: 'linkedin', label: 'LinkedIn', icon: 'LinkedIn' },
  { key: 'email', label: 'Email', icon: 'Email' },
];

function socialTarget(value, key) {
  if (hasPlaceholder(value)) return '';
  if (key === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? `mailto:${value}` : '';
  }
  return safeWebUrl(value);
}

function renderSocial(themeName, theme, social, index = 0) {
  const c = getThemeColors(themeName, theme);
  const icon = findSimpleIcon(social.icon);
  const target = socialTarget(social.value, social.key);
  const iconBox = roundedRect(80, 115, 76, 76, theme.card, 14, theme.border, 1.25);
  const iconMarkup = icon
    ? `<svg x="98" y="133" width="40" height="40" viewBox="0 0 24 24" aria-hidden="true"><path fill="${c.accentText}" d="${icon.path}"/></svg>`
    : `${roundedRect(98, 133, 40, 40, theme.border, 10)}${text(118, 162, social.label[0], 22, c.accentText, 700, 'text-anchor="middle"')}`;
  const value = target ? social.value : 'Not configured';
  const valueMarkup = target
    ? `<a href="${escapeXml(target)}" target="${social.key === 'email' ? '_self' : '_blank'}" rel="noopener noreferrer">${text(182, 149, value, 19, c.mainText, 600)}</a>`
    : text(182, 149, value, 19, c.secondaryText, 500);
  const statusLabel = target ? 'ACTIVE' : 'PENDING';
  const statusPill = `${roundedRect(1086, 140, 106, 26, theme.card, 6, theme.border, 1)}
${text(1139, 157, statusLabel, 11, target ? c.accentText : c.secondaryText, 700, `text-anchor="middle" font-family="${FONT_MONO}" letter-spacing="0.8"`)}`;
  const start = (2 + index * 3.5).toFixed(1);
  const settle = (start * 1 + 7).toFixed(1);
  const clearStart = (76 + (3 - index) * 1.5).toFixed(1);
  const clearEnd = (clearStart * 1 + 8).toFixed(1);
  const styles = `  @keyframes soc-card {
    0%, ${start}% { opacity: 0; transform: translateX(-14px); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: translateX(0); }
    ${clearEnd}%, 100% { opacity: 0; transform: translateX(10px); }
  }
  @keyframes soc-logo {
    0%, ${start}% { opacity: 0; transform: scale(0.6) rotate(-8deg); }
    ${settle}% { opacity: 1; transform: scale(1) rotate(0deg); }
    45% { transform: scale(1.06) rotate(2deg); }
    52%, ${clearStart}% { opacity: 1; transform: scale(1) rotate(0deg); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.7); }
  }
  .soc-card { animation: soc-card 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
  .soc-logo { animation: soc-logo 12s ease-in-out infinite; }`;
  const content = `${text(58, 72, social.label.toUpperCase(), 24, c.accentText, 700, 'letter-spacing="0.4"')}
<g class="anim soc-card">
${roundedRect(58, 94, 1164, 118, theme.background, 14, theme.border, 1.25)}
${iconBox}
<g class="anim soc-logo">${iconMarkup}</g>
${valueMarkup}
${text(182, 177, target ? `Configured ${social.key === 'email' ? 'email' : 'profile'} link` : 'Add a real link in profile/config.json to enable this card', 13, c.secondaryText, 400)}
${statusPill}
</g>`;
  return makeDocument(themeName, theme, `${social.label} social card`, cardWidth, 250, content, styles);
}

function renderFooter(themeName, theme) {
  const c = getThemeColors(themeName, theme);
  const cells = Array.from({ length: 40 }, (_, index) => {
    const level = index < 10 ? 1 : index < 20 ? 2 : index < 31 ? 3 : 4;
    const band = Math.floor(index / 2);
    return `<rect class="anim ft-p${band}" x="${84 + index * 14}" y="176" width="10" height="10" rx="3" fill="${palettes[themeName][level]}"/>`;
  });
  const barStyles = Array.from({ length: 20 }, (_, band) => {
    const start = (6 + band * 0.8).toFixed(1);
    const settle = (start * 1 + 3).toFixed(1);
    const clearStart = (76 + (19 - band) * 0.45).toFixed(1);
    const clearEnd = (clearStart * 1 + 7).toFixed(1);
    return `  @keyframes ft-p${band} {
    0%, ${start}% { opacity: 0; transform: scale(0.4); }
    ${settle}%, ${clearStart}% { opacity: 1; transform: scale(1); }
    ${clearEnd}%, 100% { opacity: 0; transform: scale(0.4); }
  }
  .ft-p${band} { animation: ft-p${band} 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }`;
  }).join('\n');
  const defs = `  <clipPath id="footer-cmd-clip">
    <rect x="80" y="114" width="460" height="30"/>
  </clipPath>`;
  const styles = `  @keyframes ft-cmd {
    0%, 1% { opacity: 0; transform: translateX(-280px); }
    12%, 78% { opacity: 1; transform: translateX(0); }
    90%, 100% { opacity: 0; transform: translateX(-20px); }
  }
  @keyframes ft-done {
    0%, 22% { opacity: 0; transform: translateY(6px); }
    27%, 76% { opacity: 1; transform: translateY(0); }
    88%, 100% { opacity: 0; transform: translateY(4px); }
  }
  .ft-cmd { animation: ft-cmd 12s ease-out infinite; }
  .ft-done { animation: ft-done 12s ease-out infinite; }
${barStyles}`;
  const content = `${text(58, 70, 'TERMINAL', 22, c.accentText, 700, 'letter-spacing="0.4"')}
${roundedRect(58, 90, 1164, 120, theme.background, 14, theme.border, 1.25)}
<line x1="58" y1="116" x2="1222" y2="116" stroke="${theme.border}" stroke-width="1" opacity="0.6"/>
<circle cx="84" cy="103" r="4" fill="${c.dotMuted}"/>
<circle cx="100" cy="103" r="4" fill="${c.dotMuted}"/>
<circle cx="116" cy="103" r="4" fill="${theme.primary}"/>
${text(1196, 107, 'bash · main', 10.5, c.secondaryText, 500, `text-anchor="end" font-family="${FONT_MONO}"`)}
<g clip-path="url(#footer-cmd-clip)">
  <g class="anim ft-cmd">${text(84, 140, '$ git push origin main', 16.5, c.accentText, 600, `font-family="${FONT_MONO}"`)}</g>
</g>
<g class="anim ft-done">${text(84, 165, 'Everything up-to-date', 14.5, c.mainText, 500, `font-family="${FONT_MONO}"`)}</g>
${cells.join('\n')}
${text(1196, 186, '100% synced', 11.5, c.secondaryText, 500, `text-anchor="end" font-family="${FONT_MONO}"`)}`;
  return makeDocument(themeName, theme, 'Terminal footer', cardWidth, 244, content, styles, defs);
}

function previewHtml() {
  const sectionFiles = [
    ['Header', 'header'],
    ['About', 'about'],
    ['Tech stack', 'stack'],
    ['Statistics', 'stats'],
    ['Languages', 'languages'],
    ['Contribution streak', 'streak'],
    ['Projects', 'projects'],
    ['Instagram', 'instagram'],
    ['GitHub', 'github'],
    ['LinkedIn', 'linkedin'],
    ['Email', 'email'],
    ['Footer', 'footer'],
  ];
  const rows = sectionFiles.map(([label, file]) => `<section class="section">
<h2>${label}</h2>
<div class="themes">
<figure><figcaption>Dark</figcaption><img src="cards/${file}-dark.svg" alt="${label} card, dark theme"></figure>
<figure><figcaption>Light</figcaption><img src="cards/${file}-light.svg" alt="${label} card, light theme"></figure>
</div>
</section>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tan700 profile cards preview</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 20px; color: #203326; background: #e8f0e9; font: 16px/1.5 Inter, "Segoe UI", Arial, sans-serif; }
main { max-width: 1320px; margin: auto; }
h1 { margin: 0 0 8px; }
.intro { margin: 0 0 28px; color: #526b59; }
.section { margin: 0 0 28px; padding: 20px; overflow: hidden; border: 1px solid #c9dbcc; border-radius: 16px; background: white; }
.section h2 { margin: 0 0 12px; }
.themes { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
figure { min-width: 0; margin: 0; }
figcaption { margin: 0 0 6px; font-size: 13px; font-weight: 700; }
img { display: block; width: 100%; height: auto; }
@media (max-width: 760px) { body { padding: 16px 10px; } .section { padding: 12px; } }
</style>
</head>
<body>
<main>
<h1>Tan700 · Profile SVG cards</h1>
<p class="intro">Preview of animated profile sections in both themes (12s CSS keyframe cycle with reduced-motion fallback). Embedded via &lt;img&gt; to mirror GitHub README rendering. Card artwork renders at 1280px width.</p>
${rows}
</main>
</body>
</html>
`;
}

async function main() {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  validateConfig(config);
  await mkdir(outputDir, { recursive: true });
  const avatarGrid = await loadAvatarGrid(config);
  const githubStats = await loadGitHubStats();
  if (githubStats) {
    console.log(`Loaded GitHub stats cache for @${githubStats.username} (fetched ${githubStats.fetchedAt}).`);
  } else {
    console.log('No profile/data/github-stats.json found; using sample/fallback values where needed.');
  }
  const generators = [
    ['header', (themeName, theme) => renderHeader(themeName, theme, config, avatarGrid)],
    ['about', (themeName, theme) => renderAbout(themeName, theme, config)],
    ['stack', (themeName, theme) => renderStack(themeName, theme, config)],
    ['stats', (themeName, theme) => renderStats(themeName, theme, githubStats)],
    ['languages', (themeName, theme) => renderLanguages(themeName, theme, config, githubStats)],
    ['streak', (themeName, theme) => renderStreak(themeName, theme, config, githubStats)],
    ['projects', (themeName, theme) => renderProjects(themeName, theme, config)],
    ...socialCards.map((social, index) => [
      social.key,
      (themeName, theme) => renderSocial(themeName, theme, { ...social, value: config.socialLinks?.[social.key] }, index),
    ]),
    ['footer', (themeName, theme) => renderFooter(themeName, theme)],
  ];

  const writtenFiles = [];
  for (const themeName of ['dark', 'light']) {
    for (const [section, generate] of generators) {
      const filename = `${section}-${themeName}.svg`;
      const contents = generate(themeName, config.themes[themeName]);
      await writeFile(path.join(outputDir, filename), contents, 'utf8');
      writtenFiles.push(filename);
    }
  }
  await writeFile(path.join(profileDir, 'preview.html'), previewHtml(), 'utf8');
  console.log(`Generated ${writtenFiles.length} SVG cards in profile/cards/ and profile/preview.html.`);
  for (const filename of writtenFiles) console.log(`  ${filename}`);
}

main().catch((error) => {
  console.error(`SVG rendering failed: ${error.message}`);
  process.exitCode = 1;
});
