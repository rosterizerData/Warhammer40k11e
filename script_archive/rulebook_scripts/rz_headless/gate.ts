// The gate the app runs on every fetched book: migrate, then validate the data against the import schema
// (asset shapes relaxed, as rulebook-validator.service.ts does). Run before pushing books. From v1.rosterizer/client:
//   NODE_PATH=$PWD/node_modules ../node_modules/esbuild/bin/esbuild <this> --bundle --platform=node --format=esm --tsconfig=tsconfig.json --outfile=$S/gate.mjs
//   node24 $S/gate.mjs <books dir> [git rev]
import Ajv from 'ajv';
import * as fs from 'fs';
import { execSync } from 'child_process';
import rulebookImportSchema from '@app/models/rulebook-import.schema.json';
import { runEntityMigrations } from '@shared/migrations/entity-migration.runner';
import { RULEBOOK_ENTITY_MIGRATIONS, detectRulebookVersion } from '@shared/migrations/entity-rulebook';
import { CURRENT_SCHEMA_VERSIONS } from '@shared/constants/schema.constants';

const clone: any = structuredClone(rulebookImportSchema);
const defs = clone.definitions;
for (const n of ['Item', 'Classification', 'Asset']) { let t = defs[n]; while (t && t.$ref) t = defs[t.$ref.split('/').pop()]; if (t) delete t.additionalProperties; }
const v = new Ajv({ allowUnionTypes: true, strict: false }).compile({ $schema: clone.$schema, definitions: defs, $ref: '#/definitions/RulebookData' });
const [dir, rev] = process.argv.slice(2);
let bad = 0, n = 0;
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.rulebook'))) {
  const raw = rev ? execSync(`git -C "${dir}" show "${rev}:${f}"`, { maxBuffer: 1 << 30 }).toString() : fs.readFileSync(`${dir}/${f}`, 'utf8');
  const shape = JSON.parse(raw);
  const base: any = { id: 'x', name: shape.name, revision: shape.revision, game: shape.game, schemaVersion: shape.schemaVersion ?? '', updatedAt: '', data: shape.rulebook, dependencies: shape.dependencies ?? [] };
  const { result } = runEntityMigrations(base, detectRulebookVersion, RULEBOOK_ENTITY_MIGRATIONS as any, CURRENT_SCHEMA_VERSIONS.rulebook);
  n++;
  if (!v(result.data)) { bad++; console.log('FAIL', f, v.errors!.length, JSON.stringify(v.errors!.slice(0, 2)).slice(0, 300)); }
}
console.log(dir.split('/').pop(), rev || 'worktree', `${n - bad}/${n} pass`);
