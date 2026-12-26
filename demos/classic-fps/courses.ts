import type { Box, Course, Target } from './motion.ts';

export interface Field extends Course {
  name: string;
  title: string;
  hint: string;
  width: number;
  depth: number;
  startZ: number;
  crates: Box[];
  targets: Target[];
}

// Metres. Both the 3D scene and the overhead instrument use the collision layout.
export function field(
  name: string, title: string, hint: string, width: number, depth: number, startZ: number,
  crates: Box[] = [], positions: [number, number][] = [],
): Field {
  const walls = [-1, 1].flatMap(side => [
    { x: side * (width + 1) / 2, z: 0, w: 1, d: depth + 2 },
    { x: 0, z: side * (depth + 1) / 2, w: width, d: 1 },
  ]);
  const targets = positions.map(([x, z]) => ({ x, z, radius: 0.31 }));
  return { name, title, hint, width, depth, startZ, crates, boxes: [...walls, ...crates], targets };
}

export const fields = [
  field('开阔场', 'OPEN FLOOR', '按住 W 转头，再试试 W + D 斜向移动。', 22, 26, -8),
  field('长走廊', 'STRAIGHT', '斜向贴墙前进，松开前进键观察停步。', 4, 32, -13),
  field('方箱区', 'CLEARANCE', '正面贴箱后横移，比较正撞和斜撞的区别。', 14, 20, -7, [
    { x: 0, z: -3.4, w: 2, d: 2 },
    { x: -3.6, z: -1, w: 2, d: 3 },
    { x: 3.3, z: 0, w: 2, d: 2 },
    { x: -0.8, z: 2, w: 3, d: 2 },
    { x: 2.4, z: 5.6, w: 1.5, d: 3 },
    { x: -3.4, z: 6.6, w: 2.5, d: 2 },
  ]),
  field('单靶环绕', 'ORBIT', '按住 D 向左转头，让人形靶保持居中，尽量相距 2 米。', 12, 12, -2, [], [[0, 0]]),
  field('多靶穿行', 'SLALOM', '穿过靶间的空隙，回头确认身后的目标。', 14, 18, -6, [], [
    [-1.15, -3.1], [1.15, -3.1], [0, -0.6], [-2.6, 0.5], [2.6, 0.5],
    [-0.8, 2.3], [0.8, 2.3], [0, 5.3],
  ]),
];
