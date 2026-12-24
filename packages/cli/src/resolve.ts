import { existsSync } from 'node:fs';
import {
  expandHomePath,
  loadConfig,
  normalizeDirPath,
  scanAll,
} from '@git-monitor/core';

export async function resolveRepoTarget(
  target: string,
  configPath?: string,
): Promise<string> {
  // 1. Direct filesystem path
  const expanded = expandHomePath(target);
  const normalized = normalizeDirPath(expanded);
  if (existsSync(normalized)) {
    return normalized;
  }

  // 2. Look up among watched roots by id, repo name, or worktree name/path
  const config = loadConfig(configPath);
  if (config.roots.length === 0) {
    throw new Error(
      `Repository not found: "${target}". Pass a valid path or register watched roots first.`,
    );
  }

  const scan = await scanAll(config);
  const lower = target.toLowerCase();

  const exactId = scan.repositories.find((r) => r.id === target);
  if (exactId) return exactId.mainPath;

  const exactName = scan.repositories.filter(
    (r) => r.name.toLowerCase() === lower,
  );
  if (exactName.length === 1) return exactName[0].mainPath;
  if (exactName.length > 1) {
    const list = exactName.map((r) => `${r.name} (${r.mainPath})`).join(', ');
    throw new Error(
      `Multiple repositories match "${target}": ${list}. Specify a path or repo ID.`,
    );
  }

  const byWorktree = scan.repositories.filter((r) =>
    r.worktrees.some(
      (wt) => wt.name.toLowerCase() === lower || wt.path === target,
    ),
  );
  if (byWorktree.length === 1) return byWorktree[0].mainPath;

  const partial = scan.repositories.filter(
    (r) =>
      r.name.toLowerCase().includes(lower) ||
      r.mainPath.toLowerCase().includes(lower),
  );
  if (partial.length === 1) return partial[0].mainPath;
  if (partial.length > 1) {
    const list = partial.map((r) => `${r.name} (${r.mainPath})`).join(', ');
    throw new Error(
      `Ambiguous repository "${target}". Matches: ${list}. Specify a path or repo ID.`,
    );
  }

  throw new Error(`Repository not found: "${target}"`);
}
