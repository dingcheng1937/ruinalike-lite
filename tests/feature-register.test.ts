import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { encounters } from '../apps/spectrum-breach/sector04/encounters.ts';
import { demoEntries, drillEntries } from './fixtures/spectrum-entries.ts';

const register = new URL('../docs/feature-register.md', import.meta.url);
const root = new URL('../', import.meta.url);
const rows = readFileSync(register, 'utf8').split(/\r?\n/)
  .filter(line => line.startsWith('|'))
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
  .filter(row => row.length >= 4 && row[0] !== '编号' && !row[0].startsWith('---'));
const links = (cell: string) => Array.from(cell.matchAll(/\[[^\]]+\]\(([^)]+)\)/g), m => m[1]);
const active = rows.filter(row => row[2] !== '明确废弃');

test('功能总表 · 既有编号不可删除，新增编号与总表一起登记，退役仍留原行', () => {
  // Keep this independent of the live entries. A feature without a dedicated
  // URL (such as collision or stash settlement) can otherwise disappear silently.
  const registeredThrough = { F: 8, C: 6, D: 10, S: 14, X: 8, T: 4 };
  const protectedIds = Object.entries(registeredThrough).flatMap(([prefix, last]) =>
    Array.from({ length: last }, (_, i) => prefix + String(i + 1).padStart(2, '0')),
  );
  assert.deepEqual(rows.map(([id]) => id).sort(), protectedIds.sort());
});

test('功能总表 · 编号唯一，状态、去向、实现和验证方式齐全，链接指向仓库内的现存文件', () => {
  const ids = new Set<string>();
  const statuses = ['正式启用', '实验完成', '开发中', '冻结保留', '明确废弃'];
  assert.ok(rows.length, '功能总表没有可识别的条目');
  for (const row of rows) {
    const [id, entry, status, scope, source, checks] = row;
    assert.equal(row.length, 6, id);
    assert.match(id, /^[A-Z]+\d+$/);
    assert.ok(!ids.has(id), '重复编号 ' + id);
    ids.add(id);
    assert.ok(row.every(Boolean), id + ' 有空列');
    assert.ok(statuses.includes(status), id + ' 状态 ' + status);
    if (status === '明确废弃') {
      assert.match(scope, /决定|确认|批准/, id + ' 需要退役依据');
      continue;
    }
    assert.ok(links(source).length, id + ' 缺少实现链接');
    assert.ok(links(checks).some(link => /\.test\.(ts|mjs)$|\/e2e\/.+\.mjs$|walkthrough\.yaml$/.test(link)) ||
      checks.includes('人工验证'), id + ' 缺少可复测的依据');
    for (const target of [...links(source), ...links(checks)]) {
      const file = new URL(target, register);
      assert.ok(file.href.startsWith(root.href) && existsSync(file), id + ' 断链 ' + target);
    }
    for (const target of links(entry)) {
      assert.equal(new URL(target, register).origin, 'http://127.0.0.1:5176', id + ' 试玩服务地址');
    }
  }
});

test('功能总表 · 保留检视台、练习直达、旧整备与各货梯遭遇，不能用首页替代', () => {
  const routes = active.flatMap(row => links(row[1])).map(link => new URL(link, register));
  const queries = new Set(routes.filter(route => route.pathname === '/').map(route => route.search));
  for (const query of [
    '', '?seed=17', '?kit', '?kit=melee', '?classic=1', '?visor=1', '?demos=1', '?drill=ink',
    '?drill=action-mixed&model=legacy', '?drill=sector04&hud=split',
    '?drill=sector04&foe=duel&hud=split&hands=1',
    '?drill=sector04&foe=duel&hud=split&duel3d=1', '?drill=sector04&foe=duel&hud=split',
    '?drill=sector04&foe=duel&hud=split&duel3d=p0',
    '?drill=sector04&foe=anatomy', '?drill=sector04&foe=anatomy&stance=24',
    '?drill=sector04&foe=anatomy&pressure=1&rig=disrupt_core',
    '?drill=sector04&foe=anatomy&duel3d=ps2', '?drill=sector04&foe=anatomy&duel3d=ps2&stance=24',
    '?drill=sector04&foe=anatomy&duel3d=ps2-read',
    '?drill=sector04&foe=anatomy&duel3d=ps2-pair',
    '?drill=sector04&foe=anatomy&duel3d=ps2-pair&rig=disrupt_core',
    '?drill=sector04&foe=anatomy&duel3d=ps2-paper',
    '?drill=sector04&foe=anatomy&duel3d=ps2-paper&mutation=never',
    '?drill=sector04&foe=anatomy&duel3d=ps2-paper&mutation=chance',
    '?drill=sector04&foe=anatomy&sprite=paper',
    '?drill=sector04&foe=anatomy&sprite=paper&mutation=never',
    '?drill=sector04&foe=anatomy&sprite=paper&mutation=chance',
    '?drill=sector04&foe=duel&hud=split&hands=1&impact=0',
    ...Object.values(demoEntries),
    ...Object.keys(drillEntries).map(name => name ? '?drill=' + name : '?drill'),
  ]) assert.ok(queries.has(query), '请登记并保留直达入口 /' + query);
  const pages = new Set(routes.map(route => route.pathname + route.search));
  for (const entry of ['/embers.html', '/embers.html?legacy', '/survival.html']) {
    assert.ok(pages.has(entry), '请保留独立页面书签 ' + entry);
  }
  for (const foe of Object.keys(encounters)) {
    assert.ok(routes.some(({ searchParams: params }) => params.get('drill') === 'sector04' &&
      (params.get('foe') ?? 'mixed') === foe), '货梯缺少 ' + foe);
  }
});

test('功能总表 · 新增的游戏、可选模块、多页入口和独立演示有对应记录', () => {
  const sources = new Set(active.flatMap(row => links(row[4])).map(link => new URL(link, register).href));
  function registered(path: string) {
    assert.ok(sources.has(new URL(path, root).href), '请在功能总表实现列登记 ' + path);
  }
  for (const [dir, entry] of [['games', 'game.yaml'], ['packages/modules', 'index.ts']]) {
    for (const name of readdirSync(new URL(dir, root))) {
      const file = dir + '/' + name + '/' + entry;
      if (existsSync(new URL(file, root))) registered(file);
    }
  }
  for (const dir of ['apps/spectrum-breach', 'demos', 'tools/standalone-demos']) {
    // Only the standalone demo collection has nested pages. Never scan build output.
    const files = readdirSync(new URL(dir, root), { encoding: 'utf8', recursive: dir === 'tools/standalone-demos' });
    for (const name of files) {
      if (name.endsWith('.html')) registered(dir + '/' + name.replaceAll('\\', '/'));
    }
  }
});
