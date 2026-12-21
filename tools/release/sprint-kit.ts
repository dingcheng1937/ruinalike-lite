import fs from 'node:fs';
import yaml from 'yaml';
import { GridCaseCatalogSchema } from '../../packages/schema/grid-case.ts';

export function readGame(name: string) {
  return yaml.parse(fs.readFileSync('games/rpd-last-roll/' + name + '.yaml', 'utf8'));
}
const kit = readGame('sprint/kit');
export const catalog = GridCaseCatalogSchema.parse({
  ...kit,
  items: { ...readGame('grid-case').items, ...kit.items },
});

import { DepthEncounterDefSchema } from '../../packages/schema/combat.ts';
const base = readGame('combat').encounters.enc_entry_guard;

export const waves = DepthEncounterDefSchema.array()
  .length(6)
  .parse(
    readGame('sprint/waves').map(({ thrower, infected, ...wave }: Record<string, object>) => ({
      ...base,
      ...wave,
      track:
        String(wave.id) === 'practice'
          ? {
              ...base.track,
              enemies: {
                ...base.track.enemies,
                thrower: { ...base.track.enemies.thrower, ...thrower },
              },
            }
          : {
              ...base.track,
              action: { ...base.track.action, pace: 1, draw: 450, spacing: 1200, leap: 1500 },
              parts: { ...base.track.parts, kneeMs: 3000 },
              enemies: {
                infected: {
                  ...base.track.enemies.infected,
                  hp: 100,
                  windup: 1600,
                  rest: 1800,
                  ...infected,
                },
                thrower: { ...base.track.enemies.thrower, hp: 90, ...thrower },
              },
            },
      canEvacuate: false,
      supplies: undefined,
    })),
  );
