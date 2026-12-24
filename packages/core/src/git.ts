import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface GitCommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface GitRunOptions {
  timeoutMs?: number;
  maxBuffer?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;

export async function runGit(
  cwd: string,
  args: string[],
  options?: GitRunOptions,
): Promise<GitCommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxBuffer: options?.maxBuffer ?? DEFAULT_MAX_BUFFER,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        LC_ALL: 'C',
      },
    });
    return {
      ok: true,
      stdout,
      stderr,
      exitCode: 0,
    };
  } catch (err: unknown) {
    const error = err as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
      message?: string;
    };
    const stdout =
      typeof error.stdout === 'string'
        ? error.stdout
        : error.stdout?.toString('utf8') ?? '';
    const stderr =
      typeof error.stderr === 'string'
        ? error.stderr
        : error.stderr?.toString('utf8') ?? error.message ?? 'git command failed';
    const exitCode = typeof error.code === 'number' ? error.code : 1;
    return {
      ok: false,
      stdout,
      stderr,
      exitCode,
    };
  }
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => next()));
  return results;
}
