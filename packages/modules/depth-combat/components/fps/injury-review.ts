import type { ArenaInjuryEntry } from '../../engine/fps-arena-types.ts';

const responses: Record<string, string> = {
  抓抱: '敌人扑来时按 E 蹲避。已经被抓住，就连按 F 挣脱。',
  未防御近战命中: '贴身时留些体力。敌人出手前按空格格挡，精防后按 F 反踢。',
  未格挡或未击落: '看见飞斧时，按空格格挡，或配合方向键按 Shift 闪避。',
  普通格挡残伤: '普通格挡仍可能失血。试着在攻击即将命中时按空格精防。',
  徒手格挡残伤: '徒手格挡仍会失血。用 Shift 加方向键闪避，整备时留意武器耐久。',
  徒手精防残伤: '徒手精防也会失血。下次可带一把完好的近战武器。',
  贴近引爆波及: '油桶爆炸也会伤到你。先拉开距离，再射击油桶。',
};

// The report's tactical notes can feature the largest hit, not the most recent one.
export function lastInjuryReview(injuries: readonly ArenaInjuryEntry[]) {
  const hit = injuries.at(-1);
  if (!hit) return;
  return {
    ...hit,
    source: hit.source.replace(/^E\d+\s+/, ''),
    tip: responses[hit.note],
  };
}
