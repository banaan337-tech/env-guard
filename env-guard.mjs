#!/usr/bin/env node
import { constants } from 'node:fs';
import { appendFile, chmod, mkdir, readFile, stat } from 'node:fs/promises';
import { parseEnv } from './parse-env.mjs';

const usage = `Usage: env-guard [options]

  --env <path>      Environment file (default: .env)
  --example <path>  Template file (default: .env.example)
  --strict         Fail validation on extra keys
  --sync           Append missing keys with empty values
  --init-hook      Install the Git pre-commit hook
  --help           Show this help
`;
const placeholders = new Set(['changeme', 'your_api_key', 'your-api-key', 'todo', 'replace_me']);

function parseArgs(args) {
  const options = { env: '.env', example: '.env.example' };

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    switch (flag) {
      case '--env':
      case '--example': {
        const path = args[++index];
        if (!path || path.startsWith('-')) return;
        options[flag.slice(2)] = path;
        break;
      }
      case '--strict':
      case '--sync':
      case '--init-hook':
      case '--help':
        options[flag.slice(2)] = true;
        break;
      default:
        return;
    }
  }

  return options;
}

async function installHook() {
  const git = await stat('.git').catch(() => undefined);
  if (!git?.isDirectory()) {
    console.error('Run --init-hook from a repository root with a .git directory.');
    return 2;
  }

  const path = '.git/hooks/pre-commit';
  const command = 'npx @banaan337/env-guard';
  try {
    await mkdir('.git/hooks', { recursive: true });
    const existing = await readFile(path, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    if (!existing.split(/\r?\n/).some((line) => line.trim() === command)) {
      const prefix = existing ? (existing.endsWith('\n') ? '' : '\n') : '#!/bin/sh\n';
      await appendFile(path, `${prefix}${command}\n`, { mode: 0o755 });
    }
    await chmod(path, (await stat(path)).mode | 0o111);
  } catch {
    console.error('Could not install the pre-commit hook.');
    return 2;
  }
  console.log('Pre-commit hook installed.');
  return 0;
}

function violatedRule(value, { type, pattern }) {
  if (pattern !== undefined) {
    try {
      if (new RegExp(pattern).test(value)) return;
    } catch {
      // Report malformed patterns without printing their contents.
    }
    return '@regex';
  }

  switch (type) {
    case 'number':
      if (!value.trim() || !Number.isFinite(Number(value))) return '@type:number';
      break;
    case 'boolean':
      if (!/^(?:true|false|1|0)$/i.test(value)) return '@type:boolean';
      break;
    case 'url':
      try {
        new URL(value);
      } catch {
        return '@type:url';
      }
      break;
    default:
      return '@type';
  }
}

async function main(args) {
  const options = parseArgs(args);
  if (!options) {
    console.error('Invalid arguments. Run env-guard --help for usage.');
    return 2;
  }
  if (options.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (options['init-hook']) return installHook();

  let envText;
  let exampleText;
  try {
    envText = await readFile(options.env, 'utf8');
  } catch {
    console.error('Could not read the environment file.');
    return 2;
  }
  try {
    exampleText = await readFile(options.example, 'utf8');
  } catch {
    console.error('Could not read the template file.');
    return 2;
  }

  const env = parseEnv(envText);
  const rules = new Map();
  const example = parseEnv(exampleText, rules);
  const missing = [...example.keys()].filter((key) => !env.has(key));

  if (options.sync) {
    if (missing.length === 0) {
      console.log('No missing keys to sync.');
      return 0;
    }

    const newline = envText.match(/\r?\n/)?.[0] ?? '\n';
    const separator = envText && !envText.endsWith('\n') ? newline : '';
    const additions = missing.map((key) => `${key}=${newline}`).join('');
    try {
      await appendFile(options.env, separator + additions, {
        flag: constants.O_WRONLY | constants.O_APPEND,
      });
    } catch {
      console.error('Could not append to the environment file.');
      return 2;
    }
    console.log(`Added keys: ${missing.join(', ')}`);
    return 0;
  }

  let failed = missing.length > 0;
  for (const key of missing) console.error(`Missing key: ${key}`);

  for (const [key, value] of env) {
    if (value === '') {
      console.error(`Empty key: ${key}`);
      failed = true;
    } else if (placeholders.has(value.toLowerCase())) {
      console.error(`Placeholder value for key: ${key}`);
      failed = true;
    } else {
      for (const rule of rules.get(key) ?? []) {
        const violation = violatedRule(value, rule);
        if (violation) {
          console.error(`${key}: ${violation}`);
          failed = true;
        }
      }
    }

    if (!example.has(key)) {
      console.error(`${options.strict ? 'Extra key' : 'Warning: extra key'}: ${key}`);
      if (options.strict) failed = true;
    }
  }

  if (!failed) console.log('Environment validation passed.');
  return failed ? 1 : 0;
}

process.exitCode = await main(process.argv.slice(2));
