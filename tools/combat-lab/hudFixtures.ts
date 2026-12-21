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
    guardCost: 2,
    backing: exit ? 2000 : 0,
    chaseDelay: 2000,
    enraged: exit,
    rageRecovery: 0,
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
        ? [{ uid: 'core-1', name: '护盾机芯', triggered: false, remaining: 4200 }]
        : cross
          ? [{ uid: 'core-1', name: '护盾机芯', triggered: false, remaining: 0 }]
          : [],
    },
    slots,
    board: {
      cols: 7,
      rows: 5,
      items: [
        // Row 0-1 (14 cells): multi-cell primary weapons & blades
        {
          uid: '1',
          name: '银鹰手枪',
          cells: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
            { x: 1, y: 1 },
          ],
          consumed: false,
          durability: undefined,
          bindable: true,
        },
        {
          uid: '2',
          name: 'M870 霰弹枪',
          cells: [
            { x: 2, y: 0 },
            { x: 3, y: 0 },
            { x: 4, y: 0 },
            { x: 2, y: 1 },
            { x: 3, y: 1 },
            { x: 4, y: 1 },
          ],
          consumed: false,
          durability: undefined,
          bindable: true,
        },
        {
          uid: '3',
          name: '短刀',
          cells: [
            { x: 5, y: 0 },
            { x: 5, y: 1 },
          ],
          consumed: false,
          durability: 12,
          bindable: true,
        },
        {
          uid: '6',
          name: '备用刀',
          cells: [
            { x: 6, y: 0 },
            { x: 6, y: 1 },
          ],
          consumed: false,
          durability: 20,
          bindable: true,
        },
        // Row 2 (7 cells): adjacent mods, tacticals, intel & herb
        {
          uid: 'core-1',
          name: '护盾机芯',
          cells: [{ x: 0, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'mod-1',
          name: '激光瞄具',
          cells: [{ x: 1, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'mod-2',
          name: '霰弹收束器',
          cells: [{ x: 2, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: '4',
          name: '闪光弹',
          cells: [{ x: 3, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: true,
        },
        {
          uid: '5',
          name: '急救药',
          cells: [{ x: 4, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: true,
        },
        {
          uid: 'intel-1',
          name: '通用情报',
          cells: [{ x: 5, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'herb-1',
          name: '绿色草药',
          cells: [{ x: 6, y: 2 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        // Row 3-4 (14 cells): ammo boxes, medical spray, herbs & spare loader
        {
          uid: 'ammo-1',
          name: '9mm 弹药',
          cells: [
            { x: 0, y: 3 },
            { x: 1, y: 3 },
          ],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'ammo-2',
          name: '12G 霰弹',
          cells: [
            { x: 2, y: 3 },
            { x: 3, y: 3 },
          ],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'herb-3',
          name: '红绿混合草药',
          cells: [{ x: 4, y: 3 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'spray-1',
          name: '急救喷雾',
          cells: [
            { x: 5, y: 3 },
            { x: 5, y: 4 },
          ],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'flash-used',
          name: '闪光弹',
          cells: [{ x: 6, y: 3 }],
          consumed: true,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'ammo-3',
          name: '9mm 备用弹匣',
          cells: [
            { x: 0, y: 4 },
            { x: 1, y: 4 },
          ],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'ammo-4',
          name: '12G 备用弹盒',
          cells: [
            { x: 2, y: 4 },
            { x: 3, y: 4 },
          ],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'herb-2',
          name: '红色草药',
          cells: [{ x: 4, y: 4 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
        {
          uid: 'mod-3',
          name: '快速装弹器',
          cells: [{ x: 6, y: 4 }],
          consumed: false,
          durability: undefined,
          bindable: false,
        },
      ],
    },
    enemies: won
      ? []
      : ['感染者', '重甲守卫', '投掷手'].map((name, i) => {
          const hidden = scene === '未知精英' && i === 1;
          const down = exec && i === 0;
          const charge = down ? 0 : cross ? [520, 740, 910][i] : 820 + i * 65;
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
            perfectMs: i === 2 ? 350 : 185,
            yellow: charge >= (i === 2 ? 650 : 815),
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
