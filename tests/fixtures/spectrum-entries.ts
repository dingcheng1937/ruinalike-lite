// Independent expectations for old bookmarks and menu actions. Never build this list
// from the app's routes: deleting a button must fail the test that once clicked it.
export const demoEntries = {
  'sector04-hands': '?drill=sector04&hands=1',
  sector04: '?drill=sector04',
  'action-mixed': '?drill=action-mixed',
  duel: '?drill=duel',
  crowd4: '?drill=crowd',
  crowd6: '?drill=crowd&enemies=6',
  yard: '?drill=yard',
  movement: '?drill=movement',
  ranged: '?drill=ranged',
  firearms: '?drill=firearms',
  parts: '?drill=parts',
  'pack-overflow': '?demo=pack&scenario=overflow',
  'pack-starter': '?demo=pack&scenario=starter',
  'pack-links': '?demo=pack&scenario=links',
  'eco-shop': '?demo=economy&stage=shop',
  'eco-route': '?demo=economy&stage=route',
  'eco-extract': '?demo=economy&stage=extract',
  visual: '?drill=visual',
} as const;

// Active practice selector after Tab. An unknown query silently opens drill 0.
export const drillEntries = {
  '': 0, melee: 1, grab: 2, axe: 3, squad: 4, 'last-guard': 5, parts: 6,
  firearms: 7, loading: 8, yard: 9, duel: 10, combo: 11, crowd: 12,
  ranged: 13, visual: 14, 'action-melee': 15, 'action-ranged': 16, 'action-mixed': 17,
} as const;
