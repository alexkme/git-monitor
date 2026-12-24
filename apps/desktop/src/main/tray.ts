import { existsSync } from 'node:fs';
import path from 'node:path';
import { Menu, Tray, app, nativeImage } from 'electron';
import type { ScanStats } from '@git-monitor/core';

// Minimal 16x16 monochrome Git branch template icon (PNG data URL)
const TRAY_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
  <circle cx="4.5" cy="3.5" r="1.8" fill="none" stroke="black" stroke-width="1.6"/>
  <circle cx="4.5" cy="12.5" r="1.8" fill="none" stroke="black" stroke-width="1.6"/>
  <circle cx="11.5" cy="6.5" r="1.8" fill="none" stroke="black" stroke-width="1.6"/>
  <path d="M4.5 5.3v5.4M4.5 10.5c0-2.5 7-1.2 7-2.2" fill="none" stroke="black" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

export interface TrayCallbacks {
  onShowWindow: () => void;
  onRefresh: () => void;
}

export class MonitorTray {
  private tray: Tray | null = null;
  private stats: ScanStats | null = null;
  private callbacks: TrayCallbacks;

  constructor(callbacks: TrayCallbacks) {
    this.callbacks = callbacks;
  }

  init(): void {
    if (this.tray) return;
    try {
      const templatePath = path.join(
        app.getAppPath(),
        'resources',
        'trayTemplate.png',
      );
      const image = existsSync(templatePath)
        ? nativeImage.createFromPath(templatePath)
        : nativeImage.createFromDataURL(
            `data:image/svg+xml;base64,${Buffer.from(TRAY_ICON_SVG).toString('base64')}`,
          );
      if (process.platform === 'darwin') {
        image.setTemplateImage(true);
      }
      this.tray = new Tray(image);
      this.tray.setToolTip('Git Monitor');
      this.tray.on('double-click', () => this.callbacks.onShowWindow());
      this.rebuildMenu();
    } catch {
      // Tray is optional on headless/CI sessions
      this.tray = null;
    }
  }

  updateStats(stats: ScanStats): void {
    this.stats = stats;
    if (!this.tray) return;
    if (process.platform === 'darwin') {
      const attention = stats.dirtyCount + stats.unpushedCount;
      this.tray.setTitle(attention > 0 ? ` ${attention}` : '');
    }
    this.tray.setToolTip(
      `Git Monitor — Repos: ${stats.totalRepositories}, Dirty: ${stats.dirtyCount}, Unpushed: ${stats.unpushedCount}`,
    );
    this.rebuildMenu();
  }

  private rebuildMenu(): void {
    if (!this.tray) return;
    const s = this.stats;
    const summaryItems: Electron.MenuItemConstructorOptions[] = s
      ? [
          {
            label: `저장소 ${s.totalRepositories}개 · 워크트리 ${s.totalWorktrees}개`,
            enabled: false,
          },
          {
            label: `Dirty ${s.dirtyCount} · Unpushed ${s.unpushedCount} · Behind ${s.behindCount} · Stash ${s.stashedCount}`,
            enabled: false,
          },
          { type: 'separator' },
        ]
      : [
          { label: '스캔 대기 중...', enabled: false },
          { type: 'separator' },
        ];

    const menu = Menu.buildFromTemplate([
      ...summaryItems,
      {
        label: '대시보드 열기',
        click: () => this.callbacks.onShowWindow(),
      },
      {
        label: '지금 새로고침',
        click: () => this.callbacks.onRefresh(),
      },
      { type: 'separator' },
      {
        label: 'Git Monitor 종료',
        click: () => app.quit(),
      },
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
