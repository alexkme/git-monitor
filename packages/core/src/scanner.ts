import fs from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_IGNORE_DIRS, normalizeDirPath } from './config.js';
import { runGit, runWithConcurrency } from './git.js';
import type { DiscoveredRepo, ScanError, WatchedRoot } from './types.js';

interface CandidatePath {
  dir: string;
  rootId?: string;
}

function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

async function isLikelyBareRepo(dir: string): Promise<boolean> {
  if (!existsSync(path.join(dir, 'HEAD'))) return false;
  if (!existsSync(path.join(dir, 'objects'))) return false;
  if (!existsSync(path.join(dir, 'refs'))) return false;
  try {
    const configPath = path.join(dir, 'config');
    const content = await fs.readFile(configPath, 'utf8');
    return /\bbare\s*=\s*true\b/i.test(content);
  } catch {
    return false;
  }
}

function isPathExcluded(targetPath: string, excludedPaths: string[]): boolean {
  for (const excluded of excludedPaths) {
    if (
      targetPath === excluded ||
      targetPath.startsWith(`${excluded}${path.sep}`)
    ) {
      return true;
    }
  }
  return false;
}

async function walkForGitDirs(
  dir: string,
  depth: number,
  maxDepth: number,
  ignoreSet: Set<string>,
  excludedPaths: string[],
  visitedRealPaths: Set<string>,
  rootId: string | undefined,
  candidates: CandidatePath[],
): Promise<void> {
  const realDir = safeRealpath(dir);
  if (visitedRealPaths.has(realDir)) {
    return;
  }
  visitedRealPaths.add(realDir);

  if (isPathExcluded(realDir, excludedPaths)) {
    return;
  }

  if (existsSync(path.join(realDir, '.git'))) {
    candidates.push({ dir: realDir, rootId });
    return;
  }

  if (await isLikelyBareRepo(realDir)) {
    candidates.push({ dir: realDir, rootId });
    return;
  }

  if (depth >= maxDepth) {
    return;
  }

  let entries;
  try {
    entries = await fs.readdir(realDir, { withFileTypes: true });
  } catch {
    return;
  }

  const subdirs: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (ignoreSet.has(entry.name)) continue;
    subdirs.push(path.join(realDir, entry.name));
  }

  await Promise.all(
    subdirs.map((sub) =>
      walkForGitDirs(
        sub,
        depth + 1,
        maxDepth,
        ignoreSet,
        excludedPaths,
        visitedRealPaths,
        rootId,
        candidates,
      ),
    ),
  );
}

async function resolveCandidate(
  candidate: CandidatePath,
): Promise<{
  commonGitDir: string;
  mainPath: string;
  isBare: boolean;
  discoveredPath: string;
  rootId?: string;
} | null> {
  const rev = await runGit(candidate.dir, [
    'rev-parse',
    '--git-common-dir',
    '--is-bare-repository',
  ]);
  if (!rev.ok) {
    return null;
  }
  const lines = rev.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return null;
  }

  const rawCommonDir = lines[0];
  const isBare = lines[1] === 'true';
  const commonGitDir = safeRealpath(
    path.isAbsolute(rawCommonDir)
      ? rawCommonDir
      : path.resolve(candidate.dir, rawCommonDir),
  );

  let mainPath: string;
  if (!isBare && path.basename(commonGitDir) === '.git') {
    mainPath = safeRealpath(path.dirname(commonGitDir));
  } else {
    const wt = await runGit(candidate.dir, ['worktree', 'list', '--porcelain']);
    const firstWtLine = wt.ok
      ? wt.stdout.split(/\r?\n/).find((l) => l.startsWith('worktree '))
      : undefined;
    if (firstWtLine) {
      mainPath = safeRealpath(firstWtLine.slice('worktree '.length).trim());
    } else {
      mainPath = candidate.dir;
    }
  }

  return {
    commonGitDir,
    mainPath,
    isBare,
    discoveredPath: candidate.dir,
    rootId: candidate.rootId,
  };
}

export async function discoverRepositories(
  roots: WatchedRoot[],
  options?: {
    ignoreDirs?: string[];
    excludedPaths?: string[];
    defaultMaxDepth?: number;
    concurrency?: number;
  },
): Promise<{ repos: DiscoveredRepo[]; errors: ScanError[] }> {
  const ignoreSet = new Set(options?.ignoreDirs ?? DEFAULT_IGNORE_DIRS);
  const excludedPaths = (options?.excludedPaths ?? []).map((p) =>
    normalizeDirPath(p),
  );
  const defaultMaxDepth = options?.defaultMaxDepth ?? 5;
  const concurrency = options?.concurrency ?? 6;

  const candidates: CandidatePath[] = [];
  const errors: ScanError[] = [];
  const visitedRealPaths = new Set<string>();

  for (const root of roots) {
    if (!root.enabled) continue;
    const normalized = normalizeDirPath(root.path);
    if (!existsSync(normalized)) {
      errors.push({
        path: root.path,
        message: `Watched root does not exist: ${normalized}`,
      });
      continue;
    }
    const maxDepth = root.maxDepth ?? defaultMaxDepth;
    await walkForGitDirs(
      normalized,
      0,
      maxDepth,
      ignoreSet,
      excludedPaths,
      visitedRealPaths,
      root.id,
      candidates,
    );
  }

  const resolved = await runWithConcurrency(candidates, concurrency, (c) =>
    resolveCandidate(c),
  );

  const grouped = new Map<string, DiscoveredRepo>();
  for (const item of resolved) {
    if (!item) continue;
    // Also exclude if the resolved mainPath itself is excluded (prevents a linked worktree outside the excluded folder from pulling the repo back in)
    if (isPathExcluded(item.mainPath, excludedPaths)) continue;
    const existing = grouped.get(item.commonGitDir);
    if (existing) {
      if (!existing.discoveredPaths.includes(item.discoveredPath)) {
        existing.discoveredPaths.push(item.discoveredPath);
      }
      if (item.discoveredPath === existing.mainPath && item.rootId) {
        existing.rootId = item.rootId;
      }
    } else {
      grouped.set(item.commonGitDir, {
        commonGitDir: item.commonGitDir,
        mainPath: item.mainPath,
        isBare: item.isBare,
        discoveredPaths: [item.discoveredPath],
        rootId: item.rootId,
      });
    }
  }

  const repos = Array.from(grouped.values()).sort((a, b) =>
    a.mainPath.localeCompare(b.mainPath),
  );

  return { repos, errors };
}
