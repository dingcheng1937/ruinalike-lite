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
  const exit = scene === '空弹撤离';
  const draw = scene === '举枪预选';
  const won = scene === '胜利';
  const exec = scene === '处决';
  const cross = scene === '交叉来袭';
  const activeUid = draw ? '2' : '1';
  const activeName = draw ? names[1] : names[0];

  return {
    version: '0.1',
    time: 12000,
    paused: scene === '满背包',
    outcome: won ? 'victory' : undefined,
    selected: activeUid,
    hp: exit ? 24 : 26,
    maxHp: 100,
    stamina: 38,
    maxStamina: 100,
    blade: '3',
    knife: 12,
    used: draw ? 2 : 1,
    capacity: 2,
    guardRemaining: 0,
    guardRecovery: 0,
    canGuard: !won,
    canWithdraw: !won,
    withdrawing: exit,
    retreat: exit ? 2200 : 0,
    exit: 3000,
    preselected: draw ? { enemy: 'E1', part: 'legs', weapon: '2' } : undefined,
    weapon: {
      uid: activeUid,
      name: activeName,
      ammo: exit ? 0 : draw ? 5 : 5,
      draw: draw ? 300 : 0,
      cooldown: 1500,
      remaining: draw ? 0 : 600,
      status: exit ? '缺弹' : draw ? '举枪' : '冷却',
      cores: draw
        ? [{ uid: 'core-1', name: '护盾机芯', remaining: 4200 }]
        : cross
          ? [{ uid: 'core-1', name: '护盾机芯', remaining: 0 }]
          : [],
    },
    slots,
    board: {
      cols: 7,
      rows: 5,
      items: Array.from({ length: 35 }, (_, i) => ({
        uid: String(i + 1),
        name: names[i % 6],
        cells: [{ x: i % 7, y: Math.floor(i / 7) }],
        consumed: i === 30,
        durability: i === 2 ? 12 : i === 5 ? 20 : undefined,
        bindable: i < 6,
      })),
    },
    enemies: won
      ? []
      : ['感染者', '重甲守卫', '投掷手'].map((name, i) => {
          const hidden = scene === '未知精英' && i === 1;
          const down = exec && i === 0;
          const charge = down
            ? 0
            : cross
              ? [520, 740, 910][i]
              : 820 + i * 65;
          return {
            uid: 'E' + (i + 1),
            name: hidden ? '未知' : name,
            hp: down ? 32 : i === 1 ? 110 : 82,
            maxHp: i === 1 ? 160 : 120,
            distance: 2 + i * 0.2,
            down: down ? 900 : 0,
            ranged: i === 2,
            pursuing: exit && i < 2,
            defended: false,
            charge,
            windup: 1000,
            executable: down,
            parts: hidden
              ? [{ part: 'shell', x: 0.5, y: 0.5 }]
              : parts.map((part, j) => ({
                  part,
                  x: j === 1 ? 0.8 : 0.5,
                  y: 0.15 + j * 0.16,
                })),
          };
        }),
    strikes: exec
      ? [
          {
            seq: 7,
            time: 11880,
            enemy: 'E1',
            source: '#1银鹰手枪',
            side: 1,
            weapon: '1',
            part: 'legs',
            kind: 'shot',
            hp: 38,
            stance: 20,
            left: 32,
            effects: ['跪倒', '击退 2.1m'],
            feedback: '强',
            grade: 1,
          },
        ]
      : [],
  };
}
