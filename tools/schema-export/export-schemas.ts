import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  CombatCollisionCatalogSchema,
  CombatLabCatalogSchema,
  DepthCombatCatalogSchema,
  FilesCatalogSchema,
  GameManifestSchema,
  GridCaseCatalogSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
  WalkthroughDefSchema,
} from '../../packages/schema/index.ts';

const SCHEMA_TARGETS: Array<{ filename: string; title: string; schema: z.ZodType }> = [
  { filename: 'game.schema.json', title: 'Ruinalike Lite Game Manifest', schema: GameManifestSchema },
  { filename: 'region.schema.json', title: 'Ruinalike Lite Region Topology', schema: RegionDefSchema },
  { filename: 'items.schema.json', title: 'Ruinalike Lite Items Catalog', schema: ItemsCatalogSchema },
  { filename: 'quests.schema.json', title: 'Ruinalike Lite Quests Catalog', schema: QuestsCatalogSchema },
  { filename: 'files.schema.json', title: 'Ruinalike Lite Files & Clues Catalog', schema: FilesCatalogSchema },
  { filename: 'combat.schema.json', title: 'Ruinalike Lite Depth Combat Catalog', schema: DepthCombatCatalogSchema },
  { filename: 'combat-lab.schema.json', title: 'Ruinalike Lite Combat Lab Presets', schema: CombatLabCatalogSchema },
  { filename: 'combat-frame.schema.json', title: 'Ruinalike Lite Combat Frame Collision', schema: CombatCollisionCatalogSchema },
  { filename: 'grid-case.schema.json', title: 'Ruinalike Lite Grid Case Catalog', schema: GridCaseCatalogSchema },
  {
    filename: 'walkthrough.schema.json',
    title: 'Ruinalike Lite Headless Walkthrough',
    schema: WalkthroughDefSchema,
  },
];

export function generateSchemaFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of SCHEMA_TARGETS) {
    const jsonSchema = z.toJSONSchema(item.schema, { target: 'draft-2020-12' }) as Record<
      string,
      unknown
    >;
    const doc = {
      title: item.title,
      ...jsonSchema,
    };
    out[item.filename] = `${JSON.stringify(doc, null, 2)}\n`;
  }
  return out;
}

export function checkOrWriteSchemas(
  schemasDir: string,
  checkOnly: boolean,
): { ok: boolean; diffs: string[]; written: string[] } {
  const expected = generateSchemaFiles();
  const diffs: string[] = [];
  const written: string[] = [];

  if (!checkOnly) {
    fs.mkdirSync(schemasDir, { recursive: true });
  }

  for (const [filename, content] of Object.entries(expected)) {
    const targetPath = path.join(schemasDir, filename);
    const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : null;
    if (current !== content) {
      if (checkOnly) {
        diffs.push(filename);
      } else {
        fs.writeFileSync(targetPath, content, 'utf8');
        written.push(filename);
      }
    }
  }

  return {
    ok: diffs.length === 0,
    diffs,
    written,
  };
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const schemasDir = path.join(root, 'schemas');
  const checkOnly = process.argv.includes('--check');
  const res = checkOrWriteSchemas(schemasDir, checkOnly);

  if (checkOnly) {
    if (!res.ok) {
      console.error(
        `FAIL export:schemas --check: 以下 JSON Schema 已与 packages/schema 产生漂移: ${res.diffs.join(', ')}`,
      );
      console.error('  请运行 pnpm export:schemas 重新生成');
      process.exit(1);
    }
    console.log(`PASS export:schemas --check: ${Object.keys(generateSchemaFiles()).length} schemas synced`);
  } else {
    console.log(
      `PASS export:schemas: ${Object.keys(generateSchemaFiles()).length} files (${res.written.length} updated) -> schemas/`,
    );
  }
}
