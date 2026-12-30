export function parseEnv(text) {
  const entries = new Map();

  for (const line of text.split(/\r?\n/)) {
    const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line.trim());
    if (!assignment) continue;

    const [, key, rawValue] = assignment;
    const quoted = /^(["'])(.*?)\1\s*(?:#.*)?$/.exec(rawValue);
    const value = quoted ? quoted[2] : rawValue.split('#', 1)[0].trim();
    entries.set(key, value);
  }

  return entries;
}
