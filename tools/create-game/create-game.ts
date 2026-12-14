import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSingleGame, type GameValidationResult } from '../validator/core.ts';

export type ThemePreset = 'horror' | 'noir' | 'sci-fi' | 'minimal';

export interface ScaffoldOptions {
  gameId: string;
  title?: string;
  subtitle?: string;
  theme?: ThemePreset;
  modules?: string[];
  rooms?: number;
  force?: boolean;
  gamesRoot?: string;
  modulesRoot?: string;
}

export interface ScaffoldResult {
  gameId: string;
  gameDir: string;
  filesCreated: string[];
  validation: GameValidationResult;
}

const THEME_PALETTES: Record<ThemePreset, Record<string, string>> = {
  horror: {
    colorScheme: 'dark',
    bgDeep: '#07090e',
    bgPanel: '#0d121c',
    bgCard: '#131a28',
    bgElevated: '#1a2335',
    borderSubtle: 'rgba(148, 173, 214, 0.18)',
    borderStrong: 'rgba(244, 203, 114, 0.45)',
    textMain: '#e8eef8',
    textMuted: '#98a6bf',
    accentAmber: '#f4cb72',
    accentCyan: '#6fe3f2',
    accentDanger: '#f06e6e',
    accentEmerald: '#6ee7a8',
  },
  noir: {
    colorScheme: 'dark',
    bgDeep: '#0c0a09',
    bgPanel: '#171412',
    bgCard: '#221d1a',
    bgElevated: '#2c2520',
    borderSubtle: 'rgba(214, 189, 156, 0.20)',
    borderStrong: 'rgba(232, 168, 86, 0.50)',
    textMain: '#f5efe6',
    textMuted: '#b5a795',
    accentAmber: '#e8a856',
    accentCyan: '#89c4c9',
    accentDanger: '#e06055',
    accentEmerald: '#7fc99b',
  },
  'sci-fi': {
    colorScheme: 'dark',
    bgDeep: '#040b14',
    bgPanel: '#091524',
    bgCard: '#0e2036',
    bgElevated: '#142c47',
    borderSubtle: 'rgba(84, 198, 235, 0.22)',
    borderStrong: 'rgba(84, 240, 218, 0.52)',
    textMain: '#e4f6ff',
    textMuted: '#88b3cc',
    accentAmber: '#ffbe5c',
    accentCyan: '#54f0da',
    accentDanger: '#ff6b7a',
    accentEmerald: '#6ef2a8',
  },
  minimal: {
    colorScheme: 'dark',
    bgDeep: '#111317',
    bgPanel: '#181b20',
    bgCard: '#20242b',
    bgElevated: '#292e38',
    borderSubtle: 'rgba(255, 255, 255, 0.14)',
    borderStrong: 'rgba(255, 255, 255, 0.36)',
    textMain: '#f1f3f5',
    textMuted: '#9ea6b2',
    accentAmber: '#eab308',
    accentCyan: '#38bdf8',
    accentDanger: '#f87171',
    accentEmerald: '#4ade80',
  },
};

function makeSvgMap(rooms: number, palette: Record<string, string>): string {
  const nodes: string[] = [];
  for (let i = 0; i < rooms; i++) {
    const x = 180 + Math.round((792 / Math.max(1, rooms - 1)) * i);
    const y = i % 2 === 0 ? 430 : 320;
    nodes.push(
      `<rect x="${x - 85}" y="${y - 55}" width="170" height="110" rx="10" fill="${palette.bgCard}" stroke="${palette.borderStrong}" stroke-width="2"/>`,
      `<text x="${x}" y="${y + 6}" text-anchor="middle" fill="${palette.textMain}" font-size="18" font-family="sans-serif">Room ${i + 1}</text>`,
    );
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1152 864">`,
    `  <rect width="1152" height="864" fill="${palette.bgDeep}"/>`,
    `  <g stroke="${palette.borderSubtle}" stroke-width="1">`,
    `    <line x1="0" y1="216" x2="1152" y2="216"/>`,
    `    <line x1="0" y1="432" x2="1152" y2="432"/>`,
    `    <line x1="0" y1="648" x2="1152" y2="648"/>`,
    `    <line x1="288" y1="0" x2="288" y2="864"/>`,
    `    <line x1="576" y1="0" x2="576" y2="864"/>`,
    `    <line x1="864" y1="0" x2="864" y2="864"/>`,
    `  </g>`,
    ...nodes.map((n) => `  ${n}`),
    `</svg>`,
  ].join('\n');
}

function makeSvgRoom(roomIdx: number, total: number, palette: Record<string, string>): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">`,
    `  <defs>`,
    `    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">`,
    `      <stop offset="0%" stop-color="${palette.bgPanel}"/>`,
    `      <stop offset="100%" stop-color="${palette.bgDeep}"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    `  <rect width="1280" height="720" fill="url(#bg)"/>`,
    `  <rect x="80" y="90" width="1120" height="540" rx="16" fill="${palette.bgCard}" stroke="${palette.borderSubtle}" stroke-width="2"/>`,
    `  <circle cx="640" cy="300" r="90" fill="none" stroke="${palette.accentAmber}" stroke-width="3" opacity="0.5"/>`,
    `  <text x="640" y="310" text-anchor="middle" fill="${palette.textMain}" font-size="34" font-family="sans-serif">区域 ${roomIdx + 1} / ${total}</text>`,
    `  <text x="640" y="355" text-anchor="middle" fill="${palette.textMuted}" font-size="18" font-family="sans-serif">16:9 占位场景底图（可直接替换为实景美术）</text>`,
    `</svg>`,
  ].join('\n');
}

function makeSvgPortrait(palette: Record<string, string>): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">`,
    `  <rect width="160" height="160" rx="20" fill="${palette.bgCard}"/>`,
    `  <circle cx="80" cy="62" r="28" fill="${palette.accentCyan}" opacity="0.85"/>`,
    `  <path d="M32 142 C32 108 128 108 128 142" fill="${palette.accentAmber}" opacity="0.8"/>`,
    `</svg>`,
  ].join('\n');
}

function makeSvgKeyIcon(palette: Record<string, string>): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `  <circle cx="22" cy="32" r="11" fill="none" stroke="${palette.accentAmber}" stroke-width="4"/>`,
    `  <path d="M33 32 H54 M46 32 V40 M54 32 V42" stroke="${palette.accentAmber}" stroke-width="4" stroke-linecap="round"/>`,
    `</svg>`,
  ].join('\n');
}

export function scaffoldGame(options: ScaffoldOptions): ScaffoldResult {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const gamesRoot = options.gamesRoot ?? path.join(repoRoot, 'games');
  const modulesRoot = options.modulesRoot ?? path.join(repoRoot, 'packages', 'modules');

  const gameId = options.gameId.trim();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(gameId)) {
    throw new Error(`无效游戏 ID "${gameId}"：仅允许小写字母、数字、- 和 _`);
  }

  const rooms = options.rooms ?? 2;
  if (!Number.isInteger(rooms) || rooms < 2 || rooms > 20) {
    throw new Error(`--rooms 必须为 2 到 20 之间的整数，当前为: ${rooms}`);
  }

  const theme: ThemePreset = options.theme ?? 'horror';
  const palette = THEME_PALETTES[theme];
  if (!palette) {
    throw new Error(`不支持的主题 "${theme}"，可选: horror, noir, sci-fi, minimal`);
  }

  const modules = (options.modules ?? []).map((m) => m.trim()).filter(Boolean);
  for (const modId of modules) {
    const entry = path.join(modulesRoot, modId, 'index.ts');
    if (!fs.existsSync(entry)) {
      throw new Error(`可选模块不存在: "${modId}" (期望存在 packages/modules/${modId}/index.ts)`);
    }
  }

  const gameDir = path.join(gamesRoot, gameId);
  if (fs.existsSync(gameDir)) {
    if (!options.force) {
      throw new Error(`游戏目录已存在: games/${gameId}（如需覆盖请追加 --force）`);
    }
    fs.rmSync(gameDir, { recursive: true, force: true });
  }

  const prefix = gameId.replaceAll('-', '_');
  const title = options.title?.trim() || `${gameId} 探索原型`;
  const subtitle = options.subtitle?.trim() || `${rooms} 房间模块化箱庭体验版`;

  const imgDir = path.join(gameDir, 'public', 'img');
  const iconsDir = path.join(imgDir, 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });

  const filesCreated: string[] = [];
  const write = (relPath: string, content: string) => {
    const full = path.join(gameDir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    filesCreated.push(relPath);
  };

  // Assets
  write('public/img/map.svg', makeSvgMap(rooms, palette));
  write('public/img/portrait_hero.svg', makeSvgPortrait(palette));
  write('public/img/icons/key_brass.svg', makeSvgKeyIcon(palette));
  for (let i = 0; i < rooms; i++) {
    write(`public/img/scene_room_${i + 1}.svg`, makeSvgRoom(i, rooms, palette));
  }

  // game.yaml
  const modulesYaml =
    modules.length > 0
      ? `modules:\n${modules.map((m) => `  - ${m}`).join('\n')}\n`
      : `modules: []\n`;
  write(
    'game.yaml',
    [
      `id: ${prefix}`,
      `title: ${title}`,
      `subtitle: ${subtitle}`,
      `theme: ${theme}`,
      modulesYaml.trimEnd(),
      '',
    ].join('\n'),
  );

  // items.yaml
  write(
    'items.yaml',
    [
      'items:',
      `  ${prefix}_brass_key:`,
      '    name: 黄铜门匙',
      '    description: 刻有编号的沉重黄铜钥匙，可开启通往下一区域的锁闭通道。',
      '    icon: img/icons/key_brass.svg',
      '    category: key',
      '',
    ].join('\n'),
  );

  // quests.yaml
  write(
    'quests.yaml',
    [
      'quests:',
      `  ${prefix}_main:`,
      `    title: ${title}`,
      `    description: 探索全部 ${rooms} 个相连区域，找到钥匙并启动终点核心机关。`,
      '    succeededDescription: 全部区域已打通，探索主线圆满完成。',
      '    objectives:',
      `      ${prefix}_obj_unlock:`,
      '        description: 取得黄铜门匙并解锁封锁通道',
      '        succeededDescription: 已用黄铜门匙开启封锁门道。',
      `      ${prefix}_obj_finale:`,
      '        description: 抵达最深处区域并激活终点机关',
      '        succeededDescription: 终点机关已顺利启动。',
      '',
    ].join('\n'),
  );

  // region.yaml
  const flagLines: string[] = [];
  const locationBlocks: string[] = [];
  const roadBlocks: string[] = [];
  const inkBlocks: string[] = [
    'EXTERNAL has_flag(path)',
    'EXTERNAL set_flag(path, val)',
    'EXTERNAL add_flag(path, delta)',
    'EXTERNAL has_item(id, count)',
    'EXTERNAL add_item(id, count)',
    'EXTERNAL remove_item(id, count)',
    'EXTERNAL start_quest(id)',
    'EXTERNAL start_objective(questId, objId)',
    'EXTERNAL complete_objective(questId, objId)',
    'EXTERNAL complete_quest(id)',
    '',
    `=== ${prefix}_init ===`,
    `~ start_quest("${prefix}_main")`,
    '# speaker: hero',
    `已进入「${title}」，先在当前区域搜寻线索与钥匙。`,
    '-> DONE',
    '',
  ];

  for (let i = 0; i < rooms; i++) {
    const locId = `${prefix}_room_${i + 1}`;
    const nextId = i + 1 < rooms ? `${prefix}_room_${i + 2}` : null;
    const prevId = i > 0 ? `${prefix}_room_${i}` : null;
    const x = 180 + Math.round((792 / Math.max(1, rooms - 1)) * i);
    const y = i % 2 === 0 ? 430 : 320;

    flagLines.push(`  visited.${locId}: ${i === 0 ? 'true' : 'false'}`);
    if (i > 0) {
      flagLines.push(`  world.reveal_room_${i + 1}: false`);
    }
    if (i === 0) {
      flagLines.push(`  event.key_taken: false`);
      flagLines.push(`  unlock.gate_1_2: false`);
    }
    if (i === rooms - 1) {
      flagLines.push(`  event.finale_done: false`);
    }

    const hotspots: string[] = [];
    if (i === 0) {
      hotspots.push(
        `      - id: ${prefix}_spot_key`,
        '        text: 桌上的黄铜门匙',
        '        hint: 拾取通往下一区域的钥匙',
        '        kind: inspect',
        `        action: ${prefix}_act_take_key`,
        '        when:',
        '          not:',
        '            flag: event.key_taken',
        '        pin: [35, 58]',
      );
      inkBlocks.push(
        `=== ${prefix}_act_take_key ===`,
        '{ has_flag("event.key_taken"):',
        '    # speaker: hero',
        '    桌面已经空了。',
        '    -> DONE',
        '}',
        '~ set_flag("event.key_taken", true)',
        `~ add_item("${prefix}_brass_key", 1)`,
        '# speaker: hero',
        '拿到黄铜门匙！现在可以去解锁通往下一区域的封锁门道。',
        '-> DONE',
        '',
      );
    }

    if (nextId) {
      const actionName = `${prefix}_act_go_${i + 1}_${i + 2}`;
      hotspots.push(
        `      - id: ${prefix}_spot_to_${i + 2}`,
        `        text: 前往区域 ${i + 2}`,
        i === 0 ? '        hint: 需要黄铜门匙解锁' : '        hint: 退回地图前往下一区域',
        '        kind: exit',
        `        exitTo: ${nextId}`,
        `        action: ${actionName}`,
        `        pin: [78, 50]`,
      );
      if (i === 0) {
        inkBlocks.push(
          `=== ${actionName} ===`,
          '{ has_flag("unlock.gate_1_2"):',
          `    ~ set_flag("world.reveal_room_2", true)`,
          '    # speaker: hero',
          '    门锁已经打开，在平面图上即可前往区域 2。',
          `    # returnToMap: ${nextId}`,
          '    -> DONE',
          '}',
          `{ has_item("${prefix}_brass_key", 1):`,
          '    ~ set_flag("unlock.gate_1_2", true)',
          '    ~ set_flag("world.reveal_room_2", true)',
          `    ~ complete_objective("${prefix}_main", "${prefix}_obj_unlock")`,
          `    ~ start_objective("${prefix}_main", "${prefix}_obj_finale")`,
          '    # flash: amber',
          '    # speaker: hero',
          '    黄铜门匙咔哒转动，通往区域 2 的门道已在地图上标出。',
          `    # returnToMap: ${nextId}`,
          '    -> DONE',
          '}',
          '# speaker: hero',
          '门被黄铜锁死，先在区域 1 找找钥匙。',
          '-> DONE',
          '',
        );
      } else {
        inkBlocks.push(
          `=== ${actionName} ===`,
          `~ set_flag("world.reveal_room_${i + 2}", true)`,
          '# speaker: hero',
          `已在平面图标出通往区域 ${i + 2} 的路径。`,
          `# returnToMap: ${nextId}`,
          '-> DONE',
          '',
        );
      }
    }

    if (prevId) {
      const backAction = `${prefix}_act_back_${i + 1}_${i}`;
      hotspots.push(
        `      - id: ${prefix}_spot_back_${i}`,
        `        text: 返回区域 ${i}`,
        '        hint: 退回地图返回上一区域',
        '        kind: exit',
        `        exitTo: ${prevId}`,
        `        action: ${backAction}`,
        '        pin: [16, 52]',
      );
      inkBlocks.push(
        `=== ${backAction} ===`,
        '# speaker: hero',
        `准备从原路返回区域 ${i}。`,
        `# returnToMap: ${prevId}`,
        '-> DONE',
        '',
      );
    }

    if (i === rooms - 1) {
      hotspots.push(
        `      - id: ${prefix}_spot_finale`,
        '        text: 核心终点机关',
        '        hint: 激活核心完成本关探索',
        '        kind: inspect',
        `        action: ${prefix}_act_finale`,
        '        pin: [50, 48]',
      );
      inkBlocks.push(
        `=== ${prefix}_act_finale ===`,
        '{ has_flag("event.finale_done"):',
        '    # speaker: hero',
        '    核心机关已保持稳定运转。',
        '    -> DONE',
        '}',
        '~ set_flag("event.finale_done", true)',
        `~ complete_objective("${prefix}_main", "${prefix}_obj_finale")`,
        `~ complete_quest("${prefix}_main")`,
        '# flash: white',
        `# titleCard: 探索闭环达成 ;; ${title} ;; 全部区域已贯通`,
        '# speaker: hero',
        '核心机关平稳启动，这一片区域的探索路线已全部打通！',
        '-> DONE',
        '',
      );
    }

    const extraLocLines: string[] = [];
    if (i > 0) {
      extraLocLines.push(
        '    mapVisibleWhen:',
        `      flag: world.reveal_room_${i + 1}`,
      );
    }
    if (i === rooms - 1) {
      extraLocLines.push(
        '    critical: true',
        '    pinStyle: boss',
        '    resolvedWhen:',
        '      flag: event.finale_done',
      );
    }

    locationBlocks.push(
      [
        `  - id: ${locId}`,
        `    name: 区域 ${i + 1}`,
        `    sceneImage: img/scene_room_${i + 1}.svg`,
        `    pos: [${x}, ${y}]`,
        `    visitedFlag: visited.${locId}`,
        ...extraLocLines,
        '    digest:',
        `      default: 当前位于区域 ${i + 1}，请点击场景中的热点调查或移动。`,
        '    hotspots:',
        ...hotspots,
      ].join('\n'),
    );

    if (nextId) {
      const roadLines = [
        `  - id: ${prefix}_road_${i + 1}_${i + 2}`,
        `    from: ${locId}`,
        `    to: ${nextId}`,
        '    bidirectional: true',
      ];
      if (i === 0) {
        roadLines.push(
          '    default: locked',
          '    when:',
          '      flag: unlock.gate_1_2',
          '    lockBadge:',
          '      kind: key',
          '      label: 需黄铜门匙',
          '    message: 门道锁闭中，请先拿到黄铜门匙并调查入口。',
        );
      } else {
        roadLines.push('    default: open');
      }
      roadBlocks.push(roadLines.join('\n'));
    }
  }

  write(
    'region.yaml',
    [
      `startLocation: ${prefix}_room_1`,
      `onStart: ${prefix}_init`,
      'map:',
      '  size: [1152, 864]',
      '  image: img/map.svg',
      '  initialZoom: 0.72',
      '  minZoom: 0.55',
      '  maxZoom: 1.4',
      'speakers:',
      '  hero:',
      '    name: 探索者',
      '    portrait: img/portrait_hero.svg',
      'hud:',
      `  areaLabel: ${title}`,
      '  badge:',
      '    default: 探索进行中',
      '    alertFlag: event.finale_done',
      '    alertLabel: 核心已激活',
      'flags:',
      ...flagLines,
      'locations:',
      ...locationBlocks,
      'roads:',
      ...roadBlocks,
      '',
    ].join('\n'),
  );

  write('story.ink', inkBlocks.join('\n'));

  // walkthrough.yaml
  const wtSteps: string[] = [
    `title: ${title} 自动通关回归脚本`,
    'steps:',
    '  - checkpoint: start',
    '    label: 起点开局检查（确认区域 2 尚未解锁）',
    '    assert:',
    `      location: ${prefix}_room_1`,
    `      routeBlocked: [${prefix}_room_1, ${prefix}_room_2]`,
    `  - label: 拾取黄铜门匙`,
    `    hotspot: ${prefix}_spot_key`,
    '    assert:',
    '      flags:',
    '        event.key_taken: true',
    '      items:',
    `        ${prefix}_brass_key: 1`,
    '  - checkpoint: gate_unlocked',
    '    label: 用黄铜门匙开启区域 2 通道',
    `    hotspot: ${prefix}_spot_to_2`,
    '    assert:',
    '      flags:',
    '        unlock.gate_1_2: true',
    `  - travel: ${prefix}_room_2`,
    '    assert:',
    `      location: ${prefix}_room_2`,
  ];
  for (let i = 1; i < rooms - 1; i++) {
    wtSteps.push(
      `  - hotspot: ${prefix}_spot_to_${i + 2}`,
      `  - travel: ${prefix}_room_${i + 2}`,
      '    assert:',
      `      location: ${prefix}_room_${i + 2}`,
    );
  }
  wtSteps.push(
    '  - checkpoint: cleared',
    '    label: 激活核心终点机关通关',
    `    hotspot: ${prefix}_spot_finale`,
    '    assert:',
    '      flags:',
    '        event.finale_done: true',
    `      questCompleted: ${prefix}_main`,
    '',
  );
  write('walkthrough.yaml', wtSteps.join('\n'));

  write(
    'theme.css',
    [
      `/* ${title} 主题样式 (${theme}) */`,
      ':root,',
      `.app-shell[data-theme='${theme}'] {`,
      `  color-scheme: ${palette.colorScheme};`,
      `  --bg-deep: ${palette.bgDeep};`,
      `  --bg-panel: ${palette.bgPanel};`,
      `  --bg-card: ${palette.bgCard};`,
      `  --bg-elevated: ${palette.bgElevated};`,
      `  --border-subtle: ${palette.borderSubtle};`,
      `  --border-strong: ${palette.borderStrong};`,
      `  --text-main: ${palette.textMain};`,
      `  --text-muted: ${palette.textMuted};`,
      `  --accent-amber: ${palette.accentAmber};`,
      `  --accent-cyan: ${palette.accentCyan};`,
      `  --accent-danger: ${palette.accentDanger};`,
      `  --accent-emerald: ${palette.accentEmerald};`,
      '  --font-sans: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;',
      '}',
      '',
    ].join('\n'),
  );

  const validation = validateSingleGame(gamesRoot, modulesRoot, gameId);
  if (validation.errors.length > 0) {
    throw new Error(`脚手架自检失败:\n${validation.errors.join('\n')}`);
  }

  return {
    gameId,
    gameDir,
    filesCreated,
    validation,
  };
}

function parseCliArgs(argv: string[]): ScaffoldOptions {
  let gameId = '';
  let title: string | undefined;
  let subtitle: string | undefined;
  let theme: ThemePreset | undefined;
  let modules: string[] | undefined;
  let rooms: number | undefined;
  let force = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--force') {
      force = true;
    } else if (arg === '--title') {
      title = argv[++i];
    } else if (arg === '--subtitle') {
      subtitle = argv[++i];
    } else if (arg === '--theme') {
      theme = argv[++i] as ThemePreset;
    } else if (arg === '--modules') {
      modules = (argv[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--rooms') {
      rooms = Number.parseInt(argv[++i] ?? '', 10);
    } else if (!arg.startsWith('-') && !gameId) {
      gameId = arg;
    }
  }

  if (!gameId) {
    console.error(
      '用法: pnpm create-game <game-id> [--title "标题"] [--theme horror|noir|sci-fi|minimal] [--modules puzzle-lock,item-combine] [--rooms 2] [--force]',
    );
    process.exit(1);
  }

  return { gameId, title, subtitle, theme, modules, rooms, force };
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = scaffoldGame(opts);
  console.log(
    `PASS create-game [${res.gameId}]: ${res.filesCreated.length} files, ${res.validation.locationsCount} locations, ${res.validation.roadsCount} roads, ${res.validation.knotsCount} Ink knots`,
  );
  console.log(`  下一步: GAME=${res.gameId} pnpm dev`);
}
