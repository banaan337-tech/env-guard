import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
