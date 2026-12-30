export function parseEnv(text, rules) {
  const entries = new Map();
  let pending = [];

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const annotation = rules && /^#\s*@(type|regex):(.*)$/.exec(line.trimStart());
    if (annotation) {
      const [, kind, argument] = annotation;
      pending.push(kind === 'type' ? { type: argument.trim() } : { pattern: argument });
      continue;
    }

    const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    const keyRules = pending;
    pending = [];
    if (!assignment) continue;

    const [, key, rawValue] = assignment;
    const quoted = /^(["'])(.*?)\1\s*(?:#.*)?$/.exec(rawValue);
    const value = quoted ? quoted[2] : rawValue.split('#', 1)[0].trim();
    entries.set(key, value);
    if (rules) {
      if (keyRules.length) rules.set(key, keyRules);
      else rules.delete(key);
    }
  }

  return entries;
}
