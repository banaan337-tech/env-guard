#!/usr/bin/env node
import { constants } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import { parseEnv } from './parse-env.mjs';

const usage = `Usage: env-guard [options]

  --env <path>      Environment file (default: .env)
  --example <path>  Template file (default: .env.example)
  --strict         Fail validation on extra keys
  --sync           Append missing keys with empty values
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
      case '--help':
        options[flag.slice(2)] = true;
        break;
      default:
        return;
    }
  }

  return options;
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
  const example = parseEnv(exampleText);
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
