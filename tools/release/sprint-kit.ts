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
  .length(3)
  .parse(
    readGame('sprint/waves').map(({ thrower, ...wave }: Record<string, object>) => ({
      ...base,
      ...wave,
      track: {
        ...base.track,
        enemies: { ...base.track.enemies, thrower: { ...base.track.enemies.thrower, ...thrower } },
      },
      canEvacuate: false,
      supplies: undefined,
    })),
  );
