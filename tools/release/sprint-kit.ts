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
