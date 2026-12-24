import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { GitMonitorConfig, WatchedRoot } from './types.js';

export const DEFAULT_IGNORE_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  'vendor',
  'Pods',
  'DerivedData',
  '.Trash',
  'Library',
];

const WatchedRootSchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  label: z.string().optional(),
  maxDepth: z.number().int().min(1).max(20).optional(),
  enabled: z.boolean().default(true),
});

const GitMonitorConfigSchema = z.object({
  version: z.literal(1).default(1),
  roots: z.array(WatchedRootSchema).default([]),
  ignoreDirs: z.array(z.string().min(1)).default(DEFAULT_IGNORE_DIRS),
  excludedPaths: z.array(z.string().min(1)).default([]),
  defaultMaxDepth: z.number().int().min(1).max(20).default(5),
  defaultGraphLimit: z.number().int().min(30).max(2000).default(200),
  concurrency: z.number().int().min(1).max(32).default(6),
  remoteCheckMode: z.enum(['ls-remote', 'fetch']).default('ls-remote'),
  editorCommand: z.string().optional(),
  terminalApp: z.string().optional(),
});

export function getDefaultConfig(): GitMonitorConfig {
  return {
    version: 1,
    roots: [],
    ignoreDirs: [...DEFAULT_IGNORE_DIRS],
    excludedPaths: [],
    defaultMaxDepth: 5,
    defaultGraphLimit: 200,
    concurrency: 6,
    remoteCheckMode: 'ls-remote',
  };
}

export function getConfigPath(overridePath?: string): string {
  if (overridePath) {
    return expandHomePath(overridePath);
  }
  const envPath = process.env.GIT_MONITOR_CONFIG;
  if (envPath && envPath.trim().length > 0) {
    return expandHomePath(envPath.trim());
  }
  return path.join(os.homedir(), '.config', 'git-monitor', 'config.json');
}

export function expandHomePath(inputPath: string): string {
  if (inputPath === '~') {
    return os.homedir();
  }
  if (inputPath.startsWith('~/')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function normalizeDirPath(inputPath: string): string {
  const expanded = path.resolve(expandHomePath(inputPath));
  try {
    return fs.realpathSync(expanded);
  } catch {
    return expanded;
  }
}

export function stableId(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12);
}

export function loadConfig(configPath?: string): GitMonitorConfig {
  const target = getConfigPath(configPath);
  if (!fs.existsSync(target)) {
    return getDefaultConfig();
  }
  const raw = fs.readFileSync(target, 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  return GitMonitorConfigSchema.parse(parsed);
}

export function saveConfig(
  config: GitMonitorConfig,
  configPath?: string,
): GitMonitorConfig {
  const validated = GitMonitorConfigSchema.parse(config);
  const target = getConfigPath(configPath);
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  const tempFile = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
  fs.renameSync(tempFile, target);
  return validated;
}

export function addWatchedRoot(
  dirPath: string,
  options?: { label?: string; maxDepth?: number; enabled?: boolean },
  configPath?: string,
): { config: GitMonitorConfig; root: WatchedRoot; added: boolean } {
  const normalized = normalizeDirPath(dirPath);
  if (!fs.existsSync(normalized) || !fs.statSync(normalized).isDirectory()) {
    throw new Error(`Directory does not exist: ${normalized}`);
  }

  const config = loadConfig(configPath);
  const existing = config.roots.find(
    (r) => normalizeDirPath(r.path) === normalized,
  );
  if (existing) {
    if (options?.label !== undefined) existing.label = options.label;
    if (options?.maxDepth !== undefined) existing.maxDepth = options.maxDepth;
    if (options?.enabled !== undefined) existing.enabled = options.enabled;
    const saved = saveConfig(config, configPath);
    return { config: saved, root: existing, added: false };
  }

  const root: WatchedRoot = {
    id: `root-${stableId(normalized)}`,
    path: normalized,
    label: options?.label ?? path.basename(normalized),
    maxDepth: options?.maxDepth,
    enabled: options?.enabled ?? true,
  };
  config.roots.push(root);
  const saved = saveConfig(config, configPath);
  return { config: saved, root, added: true };
}

export function removeWatchedRoot(
  pathOrId: string,
  configPath?: string,
): { config: GitMonitorConfig; removed?: WatchedRoot } {
  const config = loadConfig(configPath);
  const normalizedInput = normalizeDirPath(pathOrId);
  const index = config.roots.findIndex(
    (r) =>
      r.id === pathOrId ||
      r.path === pathOrId ||
      normalizeDirPath(r.path) === normalizedInput,
  );
  if (index === -1) {
    return { config, removed: undefined };
  }
  const [removed] = config.roots.splice(index, 1);
  const saved = saveConfig(config, configPath);
  return { config: saved, removed };
}

export function addExcludedPath(
  targetPath: string,
  configPath?: string,
): { config: GitMonitorConfig; path: string; added: boolean } {
  const normalized = normalizeDirPath(targetPath);
  const config = loadConfig(configPath);
  const exists = config.excludedPaths.some(
    (p) => normalizeDirPath(p) === normalized,
  );
  if (exists) {
    return { config, path: normalized, added: false };
  }
  config.excludedPaths.push(normalized);
  const saved = saveConfig(config, configPath);
  return { config: saved, path: normalized, added: true };
}

export function removeExcludedPath(
  targetPath: string,
  configPath?: string,
): { config: GitMonitorConfig; removed?: string } {
  const normalized = normalizeDirPath(targetPath);
  const config = loadConfig(configPath);
  const index = config.excludedPaths.findIndex(
    (p) => p === targetPath || normalizeDirPath(p) === normalized,
  );
  if (index === -1) {
    return { config, removed: undefined };
  }
  const [removed] = config.excludedPaths.splice(index, 1);
  const saved = saveConfig(config, configPath);
  return { config: saved, removed };
}

export function updateConfig(
  patch: Partial<Omit<GitMonitorConfig, 'version'>>,
  configPath?: string,
): GitMonitorConfig {
  const current = loadConfig(configPath);
  return saveConfig(
    {
      ...current,
      ...patch,
      version: 1,
    },
    configPath,
  );
}
