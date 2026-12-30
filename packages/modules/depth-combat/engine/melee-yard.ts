import type { Crate } from "../../../combat-core/corridor-movement.ts";
import type { CorridorRoomConfig } from "../../../combat-core/corridor-rooms.ts";
import type { DrillCorridor } from "./drill-corridor.ts";
import type { FpsArenaEngine } from "./fps-arena-engine.ts";
import { ENEMY_SPECS, type ArenaEnemy } from "./fps-arena-types.ts";

type Kind = NonNullable<ArenaEnemy["training"]>["kind"];
const labels = {
  straw: "稻草人",
  giant: "巨兽",
  armored: "重甲靶",
  post: "木桩",
  bag: "沙袋",
};
interface Station {
  name: string;
  hint: string;
  targets: [Kind, number, number][];
  covers?: ["box" | "damaged" | "barrel", number, number][];
}

export const STATIONS: Station[] = [
  {
    name: "试距",
    hint: "向前贴近稻草人，横移比较巨兽的边缘",
    targets: [
      ["straw", 0, 3],
      ["giant", 2.28, 3.15],
      ["post", -2.5, 3],
    ],
  },
  {
    name: "横扫",
    hint: "正面三靶，右后方第四靶测试人数上限",
    targets: [
      ["straw", 0, 2],
      ["straw", -0.94, 2],
      ["straw", 0.94, 2],
      ["straw", 1.54, 2.5],
    ],
  },
  {
    name: "击飞",
    hint: "比较空桶落点，移向左侧击打悬挂沙袋",
    targets: [
      ["bag", -2, 2.6],
      ["post", 2.85, 3.4],
    ],
    covers: [
      ["barrel", 0, 1.8],
      ["barrel", 2.85, 2.17],
      ["box", 0, 7],
    ],
  },
  {
    name: "破障",
    hint: "正中残箱挡住后靶，左右两靶露出",
    targets: [
      ["straw", 0, 2.55],
      ["straw", -1.08, 2.35],
      ["straw", 1.08, 2.35],
      ["straw", 3.85, 2.5],
    ],
    covers: [
      ["damaged", 0, 1.57],
      ["box", -2.55, 1.9],
    ],
  },
  {
    name: "混合",
    hint: "变换站位，观察重甲、巨兽与掩体的交叠",
    targets: [
      ["armored", 0, 2.1],
      ["giant", -1.58, 2.5],
      ["straw", 1.46, 2.25],
      ["post", 3, 2.6],
    ],
    covers: [
      ["barrel", -1.65, 1.32],
      ["box", 1.56, 1.4],
    ],
  },
];

interface Barrel {
  box: Crate;
  lift: number;
  roll: number;
  flight?: {
    dx: number;
    dz: number;
    time: number;
    length: number;
    travelled: number;
  };
}
interface YardStrike {
  stamina: number;
  wear: number;
  hits: { name: string; damage: number }[];
  contacts: { name: string; damage?: number; metres?: number }[];
}

// Training content is attached to a single practice arena. Solids stay in the
// corridor's own cover list so movement, sight and attacks see the same pose.
export class MeleeYard {
  room: CorridorRoomConfig;
  barrels = new Map<number, Barrel>();
  last?: YardStrike;
  station: Station;

  readonly index: number;
  readonly fixedBarrel: boolean;
  constructor(index: number | "barrel", room?: CorridorRoomConfig) {
    this.fixedBarrel = index === "barrel";
    this.index = typeof index === "number" ? index : -1;
    this.station = this.fixedBarrel
      ? { name: "木桶", hint: "", targets: [], covers: [["barrel", 0, 1.8]] }
      : STATIONS[this.index];
    const covers = (this.station.covers ?? []).map(([type, x, z], bay) => {
      const barrel = type === "barrel";
      const box = {
        bay,
        x,
        z,
        half: barrel ? 0.36 : 0.43,
        height: barrel ? 1 : 1.25,
      };
      if (barrel) this.barrels.set(bay, { box, lift: 0, roll: 0 });
      return box;
    });
    this.room = {
      halfWidth: 4.5,
      backwardLimit: -3,
      forwardWall: 14,
      ceilingH: 4,
      ...room,
      canEvacuate: false,
      covers,
    };
  }

  wave() {
    return this.station.targets.map(([kind, , distance], i) => {
      const base =
        ENEMY_SPECS[
          kind === "giant" || kind === "armored" ? "brute" : "infected"
        ];
      const fixed = kind === "bag" || kind === "post";
      return {
        distance,
        spec: {
          ...base,
          hidden: false,
          name: labels[kind] + " " + (i + 1),
          maxHp: fixed ? 99999 : base.maxHp,
          maxStance: fixed ? 99999 : base.maxStance,
        },
      };
    });
  }

  install(c: FpsArenaEngine) {
    const p = c.corridor!;
    p.yard = this;
    // Centre a metre-high target instead of looking over its lid. Use the
    // normal relative-look accumulator so the first mouse delta never jumps.
    if (this.fixedBarrel) p.lookRelative(0, 23, 1);
    c.enemies.forEach((e, i) => {
      const [kind, x, z] = this.station.targets[i];
      e.training = { kind, size: kind === "giant" ? 1.65 : 1 };
      if (kind === "armored") e.damageTakenMult = 0.65;
      e.lanePosition = x;
      e.distance = e.visualDistance = z - p.z;
    });
    this.station.covers?.forEach(([type], bay) => {
      if (type === "damaged") p.damageBox(bay, 65);
    });
    p.debris = undefined;
  }

  beginStrike(stamina: number, wear: number): YardStrike {
    this.last = { stamina, wear, hits: [], contacts: [] };
    return this.last;
  }

  snapshot(c: FpsArenaEngine) {
    const p = c.corridor!;
    return {
      index: this.index,
      name: this.station.name,
      hint: this.station.hint,
      last: this.last,
      distances: c.livingEnemies.map((e) => ({
        name: e.spec.name,
        metres: Math.hypot((e.lanePosition ?? 0) - p.x, e.distance),
      })),
      barrels: [...this.barrels.values()].map(({ box, lift }) => ({
        x: box.x,
        z: box.z,
        lift,
      })),
    };
  }

  // Sweep the whole barrel, including its radius, before starting the arc.
  launch(
    p: DrillCorridor,
    barrel: Barrel,
    actors: ArenaEnemy[],
    damage: number,
  ) {
    if (this.fixedBarrel) return 0;
    const b = barrel.box;
    const angle = Math.atan2(b.x - p.x, b.z - p.z);
    const dx = Math.sin(angle),
      dz = Math.cos(angle);
    let length = Math.min(5.6, 0.7 + damage * 0.047);
    const edge = this.room.halfWidth - b.half;
    if (dx) length = Math.min(length, (Math.sign(dx) * edge - b.x) / dx);
    if (dz)
      length = Math.min(
        length,
        ((dz > 0
          ? this.room.forwardWall - b.half
          : this.room.backwardLimit + b.half) -
          b.z) /
          dz,
      );
    const obstacle = p.firstCover(
      b.x,
      b.z,
      b.x + dx * length,
      b.z + dz * length,
      0.5,
      0.5,
      b,
      b.half,
    );
    if (obstacle) length *= obstacle.fraction;
    for (const e of actors) {
      const x = (e.lanePosition ?? 0) - b.x,
        z = p.z + e.distance - b.z;
      const near = b.half + 0.27 * (e.training?.size ?? 1);
      const along = dx * x + dz * z,
        across = dx * z - dz * x;
      if (along > 0 && Math.abs(across) < near)
        length = Math.min(
          length,
          along - Math.sqrt(near * near - across * across),
        );
    }
    length = Math.max(0, length - 0.01);
    barrel.flight = { dx, dz, time: 0, length, travelled: 0 };
    return length;
  }

  advance(dt: number) {
    for (const b of this.barrels.values()) {
      const f = b.flight;
      if (!f) continue;
      const t = Math.min(1, (f.time += dt) / (0.28 + f.length * 0.085));
      const delta = f.length * t * (2 - t) - f.travelled;
      f.travelled += delta;
      b.box.x += f.dx * delta;
      b.box.z += f.dz * delta;
      b.roll = Math.sin(t * 2 * Math.PI) * 0.53 * (1 - t);
      b.lift = Math.min(0.85, f.length * 0.24) * 4 * t * (1 - t);
      if (t === 1) b.flight = undefined;
    }
  }
}
