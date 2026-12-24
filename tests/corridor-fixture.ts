import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { scaffoldGame } from '../tools/create-game/create-game.ts';
import { CorridorFpsCatalogSchema, RegionDefSchema } from '../packages/schema/index.ts';

export function corridorFixture(gamesRoot: string, gameId = 'fps-test') {
  const { gameDir } = scaffoldGame({
    gamesRoot,
    gameId,
    rooms: 2,
    modules: ['grid-case'],
    title: '走廊联调',
  });
  const file = (f: string) => path.join(gameDir, f);
  const save = (f: string, v: unknown) => fs.writeFileSync(file(f), yaml.dump(v, { noRefs: true }));
  const manifest = yaml.load(fs.readFileSync(file('game.yaml'), 'utf8')) as object;
  save('game.yaml', { ...manifest, modules: ['grid-case', 'corridor-fps'] });
  const base = 'games/_corridor-fixture/';
  fs.copyFileSync(base + 'grid-case.yaml', file('grid-case.yaml'));
  const fps = CorridorFpsCatalogSchema.parse(
    yaml.load(fs.readFileSync(base + 'corridor-fps.yaml', 'utf8')),
  );
  const prefix = gameId.replaceAll('-', '_');
  const key = prefix + '_brass_key';
  fps.encounters.mixed.clueRules![0].when = { requireItem: key };
  save('corridor-fps.yaml', fps);
  save('files.yaml', {
    files: {
      report: {
        title: '实验报告',
        acquireMode: 'toast',
        pages: [{ body: '记录指出护盾与弱点的位置。' }],
      },
    },
  });
  const region = RegionDefSchema.parse(yaml.load(fs.readFileSync(file('region.yaml'), 'utf8')));
  region.flags = { ...region.flags, 'status.hp': 100, studied: false, result: 0 };
  region.locations[0].hotspots.push(
    {
      id: 'fight',
      text: '进入走廊',
      kind: 'inspect',
      action: 'fight',
      repeatable: true,
      pin: [64, 42],
    },
    {
      id: 'read',
      text: '查阅报告',
      kind: 'inspect',
      action: 'read',
      repeatable: true,
      pin: [22, 32],
    },
  );
  save('region.yaml', region);
  const source = fs.readFileSync(file('story.ink'), 'utf8');
  fs.writeFileSync(
    file('story.ink'),
    'EXTERNAL unlock_file(id)\n' +
      source +
      `
=== fight ===
# fpsCombat: mixed
-> DONE

=== read ===
~ unlock_file("report")
~ set_flag("studied", true)
报告已归档。
-> DONE

=== won ===
~ set_flag("result", 1)
威胁已解除。
-> DONE

=== left ===
~ set_flag("result", 2)
撤回入口。
-> DONE

=== lost ===
~ set_flag("result", 3)
倒下了。
-> DONE
`,
  );
  save('walkthrough.yaml', {
    title: '撤离后取得线索并重战',
    steps: [
      { hotspot: 'fight', combatOutcome: 'evacuated', assert: { flags: { result: 2 } } },
      { hotspot: 'read', assert: { files: ['report'] } },
      { hotspot: prefix + '_spot_key', assert: { items: { [key]: 1 } } },
      { hotspot: 'fight', combatOutcome: 'victory', assert: { flags: { result: 1 } } },
    ],
  });
  return gameDir;
}
