#!/usr/bin/env node
// Copy src/js/theme-format.js into supabase/functions/_shared/ so the edge
// functions validate with exactly the same rules as the build and the site.
// Supabase bundles each function from supabase/functions only, hence a copy.
// Also run by `npm run build`; `npm test` fails if the copy is stale.

import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await copyFile(path.join(ROOT, 'src/js/theme-format.js'), path.join(ROOT, 'supabase/functions/_shared/theme-format.js'));
console.log('✓ Synced theme-format.js into supabase/functions/_shared/');
