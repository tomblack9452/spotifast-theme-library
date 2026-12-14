import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionImports, versionPage } from '../scripts/build.js';

test('pages load their own scripts and styles with the build version', () => {
  const html = '<link rel="stylesheet" href="../css/site.css"><script type="module" src="js/home.js"></script>'
    + '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script><a href="themes/x.json">';
  assert.equal(versionPage(html, 'abc'),
    '<link rel="stylesheet" href="../css/site.css?v=abc"><script type="module" src="js/home.js?v=abc"></script>'
    + '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script><a href="themes/x.json">');
});

test('modules import each other with the build version', () => {
  const code = "import { a } from './a.js';\nimport {\n  b,\n} from \"../b.js\";\nimport './c.js';\nconst d = import('./vendor/d.js');\nconst s = 'from ./e.js';\nimport x from 'https://x.test/y.js';";
  assert.equal(versionImports(code, 'v1'),
    "import { a } from './a.js?v=v1';\nimport {\n  b,\n} from \"../b.js?v=v1\";\nimport './c.js?v=v1';\nconst d = import('./vendor/d.js?v=v1');\nconst s = 'from ./e.js';\nimport x from 'https://x.test/y.js';");
});
