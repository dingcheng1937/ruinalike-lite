import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkOrWriteSchemas, generateSchemaFiles } from '../tools/schema-export/export-schemas.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schemasDir = path.join(root, 'schemas');

test('exported JSON Schemas match packages/schema Zod definitions with zero drift', () => {
  const generated = generateSchemaFiles();
  assert.ok(generated['combat-lab.schema.json'], 'combat lab schema must be exported');
  for (const [name, raw] of Object.entries(generated)) {
    const parsed = JSON.parse(raw) as { $schema?: string; type?: string };
    assert.ok(parsed.$schema, `${name} must declare $schema`);
    assert.equal(parsed.type, 'object', `${name} top-level type should be object`);
  }

  const check = checkOrWriteSchemas(schemasDir, true);
  assert.equal(
    check.ok,
    true,
    `JSON Schema drift detected in: ${check.diffs.join(', ')}. Run pnpm export:schemas`,
  );
});
