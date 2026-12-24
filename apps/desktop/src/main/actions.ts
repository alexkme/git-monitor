import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { clipboard, shell } from 'electron';
import { loadConfig } from '@git-monitor/core';

function execDetached(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10_000 }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export async function openInFinder(targetPath: string): Promise<void> {
  if (!existsSync(targetPath)) {
    throw new Error(`Path does not exist: ${targetPath}`);
  }
  await shell.openPath(targetPath);
}

export async function openInEditor(targetPath: string): Promise<void> {
  if (!existsSync(targetPath)) {
    throw new Error(`Path does not exist: ${targetPath}`);
  }
  const config = loadConfig();
  const editor = config.editorCommand?.trim();

  if (editor) {
    const parts = editor.split(/\s+/).filter(Boolean);
    const bin = parts[0];
    const extraArgs = parts.slice(1);
    try {
      await execDetached(bin, [...extraArgs, targetPath]);
      return;
    } catch {
      // Fallback on macOS: treat as application name via `open -a`
      if (process.platform === 'darwin') {
        await execDetached('open', ['-a', editor, targetPath]);
        return;
      }
      throw new Error(`Failed to launch editor "${editor}"`);
    }
  }

  // Default: try cursor -> code -> VS Code app -> Finder
  if (process.platform === 'darwin') {
    for (const candidate of ['Cursor', 'Visual Studio Code']) {
      try {
        await execDetached('open', ['-a', candidate, targetPath]);
        return;
      } catch {
        // try next
      }
    }
  }
  await shell.openPath(targetPath);
}

export async function openInTerminal(targetPath: string): Promise<void> {
  if (!existsSync(targetPath)) {
    throw new Error(`Path does not exist: ${targetPath}`);
  }
  const config = loadConfig();
  const term = config.terminalApp?.trim();

  if (process.platform === 'darwin') {
    const appName = term || 'Terminal';
    await execDetached('open', ['-a', appName, targetPath]);
    return;
  }

  if (term) {
    await execDetached(term, [targetPath]);
  } else {
    await shell.openPath(targetPath);
  }
}

export function copyText(text: string): void {
  clipboard.writeText(text);
}
