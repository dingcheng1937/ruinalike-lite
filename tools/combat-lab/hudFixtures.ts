import type { HudSnapshot } from '../../packages/modules/depth-combat/hud';
export const scenes = [
  '交叉来袭',
  '未知精英',
  '满背包',
  '举枪预选',
  '空弹撤离',
  '处决',
  '胜利',
] as const;
export function fixture(scene: (typeof scenes)[number]): HudSnapshot {
  const names = ['银鹰手枪', 'M870 霰弹枪', '短刀', '闪光弹', '急救药', '备用刀'];
  const slots = names.map((name, i) => ({ uid: String(i + 1), name, disabled: false }));
  const parts = ['head', 'hand', 'weak', 'body', 'legs'] as const;
  const exit = scene === '空弹撤离',
    draw = scene === '举枪预选',
    won = scene === '胜利';
  return {
    version: '0.1',
    time: 12000,
    paused: scene === '满背包',
    outcome: won ? 'victory' : undefined,
    selected: '1',
    hp: 26,
    maxHp: 100,
    stamina: 38,
    maxStamina: 100,
    blade: '3',
    knife: 12,
    used: 1,
    capacity: 2,
    guardRemaining: 0,
    guardRecovery: 0,
    canGuard: !won,
    canWithdraw: !won,
    withdrawing: exit,
    retreat: exit ? 2200 : 0,
    exit: 3000,
    preselected: draw ? { enemy: 'E1', part: 'legs', weapon: '1' } : undefined,
    weapon: {
      uid: '1',
      name: names[0],
      ammo: exit ? 0 : 5,
      draw: draw ? 300 : 0,
      cooldown: 1500,
      remaining: draw ? 0 : 600,
      status: exit ? '缺弹' : '冷却',
      cores: [],
    },
    slots,
    board: {
      cols: 7,
      rows: 5,
      items: Array.from({ length: 35 }, (_, i) => ({
        uid: String(i + 1),
        name: names[i % 6],
        cells: [{ x: i % 7, y: Math.floor(i / 7) }],
        consumed: false,
        durability: i === 2 ? 12 : undefined,
        bindable: i < 6,
      })),
    },
    enemies: won
      ? []
      : ['感染者', '重甲守卫', '投掷手'].map((name, i) => {
          const hidden = scene === '未知精英' && i === 1,
            down = scene === '处决' && i === 0;
          return {
            uid: 'E' + (i + 1),
            name: hidden ? '未知' : name,
            hp: 82,
            maxHp: 120,
            distance: 2 + i * 0.2,
            down: down ? 900 : 0,
            ranged: i === 2,
            pursuing: exit,
            defended: false,
            charge: down ? 0 : 820 + i * 65,
            windup: 1000,
            executable: down,
            parts: hidden
              ? [{ part: 'shell', x: 0.5, y: 0.5 }]
              : parts.map((part, j) => ({ part, x: j === 1 ? 0.8 : 0.5, y: 0.15 + j * 0.16 })),
          };
        }),
    strikes: [],
  };
}
