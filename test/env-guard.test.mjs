import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseEnv } from '../parse-env.mjs';

const cli = fileURLToPath(new URL('../env-guard.mjs', import.meta.url));

function fixture(t, files = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'env-guard-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(cwd, name), content);
  }
  return {
    cwd,
    read: (name) => readFileSync(join(cwd, name), 'utf8'),
    run: (...args) => {
      const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      return result;
    },
  };
}

test('parses comments, blank lines, export prefixes, quotes, and CRLF', () => {
  const text = [
    '\uFEFF# comment',
    '',
    '  export PORT = 3000 # inline comment',
    "SINGLE='a # b=c' # trailing comment",
    'DOUBLE="a b"',
    'EMPTY=""',
    'TWO= # empty',
    'IGNORED LINE',
  ].join('\r\n');

  assert.deepEqual([...parseEnv(text)], [
    ['PORT', '3000'],
    ['SINGLE', 'a # b=c'],
    ['DOUBLE', 'a b'],
    ['EMPTY', ''],
    ['TWO', ''],
  ]);
});

test('duplicate assignments use the last value, and keys are case-sensitive', () => {
  assert.deepEqual([...parseEnv('KEY=first\nkey=second\nKEY=last')], [
    ['KEY', 'last'],
    ['key', 'second'],
  ]);
});

test('annotations bind to the next assignment and follow duplicate assignment semantics', () => {
  const rules = new Map();
  const text = [
    '\uFEFF# @type:number',
    '# @regex:^\\d+# $',
    'export PORT="3000"',
    '# @type:url',
    '',
    'AFTER_BLANK=',
    '# @type:boolean',
    '# ordinary comment',
    'AFTER_COMMENT=',
    '# @type:url',
    'DUPLICATE=',
    'DUPLICATE=last',
  ].join('\r\n');

  assert.deepEqual(parseEnv(text, rules), parseEnv(text));
  assert.deepEqual([...rules], [['PORT', [{ type: 'number' }, { pattern: '^\\d+# $' }]]]);
});

test('accepts finite numbers, all boolean spellings, URLs, and matching patterns', (t) => {
  const { run } = fixture(t, {
    '.env': 'PORT=3000\nOFFSET=-1.5e2\nTRUE=TrUe\nFALSE=FALSE\nON=1\nOFF=0\nURL=mailto:test@example.com\nCODE=abc-1234\n',
    '.env.example': [
      '# @type:number\n# @regex:^\\d+$\nPORT=', '# @type:number\nOFFSET=',
      ...['TRUE', 'FALSE', 'ON', 'OFF'].map((key) => `# @type:boolean\n${key}=`),
      '# @type:url\nURL=', '# @regex:^[a-z]{3}-\\d{4}$\nCODE=',
    ].join('\n'),
  });
  const result = run();
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
});

test('reports annotation failures using only key names and rule names', (t) => {
  const { run } = fixture(t, {
    '.env': 'PORT=123private\nLIMIT=Infinity\nFLAG=yes-private\nURL=/private\nCODE=wrong-private\nBAD_REGEX=test\nBAD_TYPE=test\n',
    '.env.example': [
      '# @type:number\nPORT=', '# @type:number\nLIMIT=', '# @type:boolean\nFLAG=',
      '# @type:url\nURL=', '# @regex:^match-private$\nCODE=',
      '# @regex:[broken-private\nBAD_REGEX=', '# @type:unknown-private\nBAD_TYPE=',
    ].join('\n'),
  });
  const result = run();
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.deepEqual(result.stderr.trimEnd().split(/\r?\n/), [
    'PORT: @type:number', 'LIMIT: @type:number', 'FLAG: @type:boolean',
    'URL: @type:url', 'CODE: @regex', 'BAD_REGEX: @regex', 'BAD_TYPE: @type',
  ]);
});

test('init-hook creates an executable hook without requiring env files', (t) => {
  const { cwd, run, read } = fixture(t);
  mkdirSync(join(cwd, '.git'));
  const path = '.git/hooks/pre-commit';
  assert.equal(run('--init-hook').status, 0);
  assert.equal(read(path), '#!/bin/sh\nnpx @banaan337/env-guard\n');
  if (process.platform !== 'win32') assert.ok(statSync(join(cwd, path)).mode & 0o100);
});

test('init-hook appends to existing hooks and can be run again', (t) => {
  const { cwd, run, read } = fixture(t);
  mkdirSync(join(cwd, '.git/hooks'), { recursive: true });
  const path = '.git/hooks/pre-commit';
  const original = '#!/bin/sh\necho existing';
  writeFileSync(join(cwd, path), original, { mode: 0o644 });
  assert.equal(run('--init-hook').status, 0);
  assert.equal(run('--init-hook').status, 0);
  assert.equal(read(path), `${original}\nnpx @banaan337/env-guard\n`);
  if (process.platform !== 'win32') assert.ok(statSync(join(cwd, path)).mode & 0o100);
});

test('init-hook exits with code 2 without a .git directory', (t) => {
  const { cwd, run, read } = fixture(t);
  assert.equal(run('--init-hook').status, 2);
  writeFileSync(join(cwd, '.git'), 'gitdir: elsewhere\n');
  const result = run('--init-hook');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /\.git directory/);
  assert.equal(read('.git'), 'gitdir: elsewhere\n');
});

test('validates default files and never echoes a secret', (t) => {
  const secret = 'private-test-token';
  const { run } = fixture(t, {
    '.env': `PORT=3000\nAPI_KEY="${secret}"\n`,
    '.env.example': 'PORT=3000\nAPI_KEY=\n',
  });
  const result = run();
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.ok(!result.stdout.includes(secret));
});

test('reports missing, empty, and each placeholder without printing values', (t) => {
  const values = ['ChAnGeMe', 'YOUR_API_KEY', 'Your-Api-Key', 'ToDo', 'RePlAcE_Me'];
  const keys = values.map((value, index) => `PLACEHOLDER_${index}`);
  const secret = 'another-private-token';
  const { run } = fixture(t, {
    '.env': ['EMPTY=""', `SECRET=${secret}`, ...keys.map((key, index) => `${key}='${values[index]}'`)].join('\n'),
    '.env.example': ['MISSING', 'EMPTY', 'SECRET', ...keys].map((key) => `${key}=`).join('\n'),
  });
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing key: MISSING/);
  assert.match(result.stderr, /Empty key: EMPTY/);
  for (const key of keys) assert.ok(result.stderr.includes(`Placeholder value for key: ${key}`));
  for (const value of [...values, secret]) assert.ok(!(result.stdout + result.stderr).includes(value));
});

test('extras warn by default and fail in strict mode with custom paths', (t) => {
  const { run } = fixture(t, {
    'env production': 'PORT=3000\nEXTRA=private-test-token\n',
    'env template': 'PORT=3000\n',
  });
  const args = ['--env', 'env production', '--example', 'env template'];
  const normal = run(...args);
  assert.equal(normal.status, 0);
  assert.match(normal.stderr, /Warning: extra key: EXTRA/);
  const strict = run(...args, '--strict');
  assert.equal(strict.status, 1);
  assert.match(strict.stderr, /Extra key: EXTRA/);
  assert.ok(!(normal.stdout + normal.stderr + strict.stdout + strict.stderr).includes('private-test-token'));
});

test('sync appends empty assignments in template order and is repeatable', (t) => {
  const original = '# production\r\nPORT=8080';
  const { run, read } = fixture(t, {
    '.env': original,
    '.env.example': 'PORT=3000\nDATABASE_URL=template-secret\nAPI_KEY=\n',
  });
  const first = run('--sync');
  assert.equal(first.status, 0);
  assert.match(first.stdout, /Added keys: DATABASE_URL, API_KEY/);
  assert.ok(!(first.stdout + first.stderr).includes('template-secret'));
  const expected = original + '\r\nDATABASE_URL=\r\nAPI_KEY=\r\n';
  assert.equal(read('.env'), expected);
  assert.equal(run('--sync').status, 0);
  assert.equal(read('.env'), expected);
  assert.equal(run().status, 1);
});

test('sync handles an empty environment file', (t) => {
  const { run, read } = fixture(t, { '.env': '', '.env.example': 'API_KEY=\n' });
  assert.equal(run('--sync').status, 0);
  assert.equal(read('.env'), 'API_KEY=\n');
});

test('help works without files and invalid flags are rejected without echoing input', (t) => {
  const { run } = fixture(t);
  const help = run('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: env-guard/);
  assert.match(help.stdout, /--init-hook/);
  for (const args of [['--env'], ['--example', '--strict'], ['--private-token'], ['private-token']]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Invalid arguments/);
    assert.ok(!(result.stdout + result.stderr).includes('private-token'));
  }
});

test('reports missing files in validation and sync modes', (t) => {
  const missingEnv = fixture(t, { '.env.example': 'PORT=3000' });
  const missingTemplate = fixture(t, { '.env': 'PORT=3000' });
  for (const args of [[], ['--sync']]) {
    const envResult = missingEnv.run(...args);
    assert.equal(envResult.status, 2);
    assert.match(envResult.stderr, /read the environment file/);
    const templateResult = missingTemplate.run(...args);
    assert.equal(templateResult.status, 2);
    assert.match(templateResult.stderr, /read the template file/);
  }
  assert.throws(() => missingEnv.read('.env'), { code: 'ENOENT' });
  assert.equal(missingTemplate.read('.env'), 'PORT=3000');
});
