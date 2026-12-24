import { useEffect, useState } from 'react';
import type { GitMonitorConfig, RemoteCheckMode } from '@git-monitor/core';
import type { McpSetupInfo } from '../../../shared/ipc.js';
import { shortenPath } from '../utils/format.js';

interface SettingsModalProps {
  config: GitMonitorConfig;
  onClose: () => void;
  onSave: (patch: Partial<Omit<GitMonitorConfig, 'version'>>) => Promise<void>;
  onAddRoot: () => Promise<void>;
  onRemoveRoot: (id: string) => Promise<void>;
  onPickExcludedPath: () => Promise<void>;
  onRemoveExcludedPath: (targetPath: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
}

export function SettingsModal({
  config,
  onClose,
  onSave,
  onAddRoot,
  onRemoveRoot,
  onPickExcludedPath,
  onRemoveExcludedPath,
  onCopyText,
}: SettingsModalProps) {
  const [defaultMaxDepth, setDefaultMaxDepth] = useState(config.defaultMaxDepth);
  const [defaultGraphLimit, setDefaultGraphLimit] = useState(
    config.defaultGraphLimit ?? 200,
  );
  const [concurrency, setConcurrency] = useState(config.concurrency);
  const [remoteCheckMode, setRemoteCheckMode] = useState<RemoteCheckMode>(
    config.remoteCheckMode,
  );
  const [editorCommand, setEditorCommand] = useState(config.editorCommand ?? '');
  const [terminalApp, setTerminalApp] = useState(config.terminalApp ?? '');
  const [ignoreDirsText, setIgnoreDirsText] = useState(
    config.ignoreDirs.join(', '),
  );
  const [mcpInfo, setMcpInfo] = useState<McpSetupInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.gitMonitor
      .getMcpSetupInfo()
      .then(setMcpInfo)
      .catch(() => undefined);
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const ignoreDirs = ignoreDirsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await onSave({
        defaultMaxDepth: Math.max(1, Math.min(20, Number(defaultMaxDepth) || 5)),
        defaultGraphLimit: Math.max(
          30,
          Math.min(2000, Number(defaultGraphLimit) || 200),
        ),
        concurrency: Math.max(1, Math.min(32, Number(concurrency) || 6)),
        remoteCheckMode,
        editorCommand: editorCommand.trim() || undefined,
        terminalApp: terminalApp.trim() || undefined,
        ignoreDirs: ignoreDirs.length > 0 ? ignoreDirs : config.ignoreDirs,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCopyMcp = async () => {
    if (!mcpInfo) return;
    await onCopyText(mcpInfo.mcpConfigJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">설정 & MCP 연동</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-auto p-5 text-xs">
          {/* Watched Roots */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold text-slate-200">감시 루트 폴더</h3>
              <button
                type="button"
                onClick={onAddRoot}
                className="rounded border border-sky-700/70 bg-sky-950/50 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-900/50"
              >
                + 폴더 추가
              </button>
            </div>
            <div className="space-y-1.5">
              {config.roots.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 p-3 text-slate-500">
                  등록된 감시 폴더가 없습니다.
                </div>
              ) : (
                config.roots.map((root) => (
                  <div
                    key={root.id}
                    className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/50 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200">
                        {root.label}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500">
                        {shortenPath(root.path)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveRoot(root.id)}
                      className="rounded px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/60"
                    >
                      제거
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Scan & Remote */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-slate-400">기본 탐색 깊이</span>
              <input
                type="number"
                min={1}
                max={20}
                value={defaultMaxDepth}
                onChange={(e) => setDefaultMaxDepth(Number(e.target.value))}
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-slate-400">
                기본 그래프 범위 (커밋)
              </span>
              <select
                value={defaultGraphLimit}
                onChange={(e) => setDefaultGraphLimit(Number(e.target.value))}
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200 (기본)</option>
                <option value={500}>500</option>
                <option value={1000}>1000</option>
                <option value={2000}>2000</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-slate-400">병렬 스캔 워커</span>
              <input
                type="number"
                min={1}
                max={32}
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-slate-400">원격 조회 모드</span>
              <select
                value={remoteCheckMode}
                onChange={(e) =>
                  setRemoteCheckMode(e.target.value as RemoteCheckMode)
                }
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-100"
              >
                <option value="ls-remote">ls-remote (읽기 전용 · 기본)</option>
                <option value="fetch">fetch --prune (정확한 behind)</option>
              </select>
            </label>
          </section>

          {/* External tools */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-slate-400">
                외부 에디터 명령어 / 앱 이름
              </span>
              <input
                type="text"
                value={editorCommand}
                onChange={(e) => setEditorCommand(e.target.value)}
                placeholder="예: cursor, code, zed, Cursor"
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100 placeholder-slate-600"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-slate-400">터미널 앱 이름</span>
              <input
                type="text"
                value={terminalApp}
                onChange={(e) => setTerminalApp(e.target.value)}
                placeholder="예: Terminal, iTerm, Warp, Ghostty"
                className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100 placeholder-slate-600"
              />
            </label>
          </section>

          {/* Excluded Paths */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-200">
                  제외된 경로 ({config.excludedPaths.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  감시 폴더 안의 특정 하위 폴더나 저장소를 스캔에서 제외합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={onPickExcludedPath}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800"
              >
                + 제외 폴더 선택
              </button>
            </div>
            <div className="space-y-1.5">
              {config.excludedPaths.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 p-3 text-slate-500">
                  제외된 경로가 없습니다. 목록 행이나 상세 패널의 <code>제외</code> 버튼으로 바로 추가할 수 있습니다.
                </div>
              ) : (
                config.excludedPaths.map((excluded) => (
                  <div
                    key={excluded}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/50 px-3 py-2"
                  >
                    <div className="min-w-0 truncate font-mono text-[11px] text-slate-300">
                      {shortenPath(excluded)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveExcludedPath(excluded)}
                      className="shrink-0 rounded px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-950/60"
                    >
                      복원
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <label className="block">
            <span className="mb-1 block text-slate-400">
              폴더명 단위 제외 패턴 (쉼표 구분)
            </span>
            <input
              type="text"
              value={ignoreDirsText}
              onChange={(e) => setIgnoreDirsText(e.target.value)}
              className="w-full rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
            />
          </label>

          {/* MCP setup snippet */}
          {mcpInfo && (
            <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-slate-200">
                    MCP 서버 설정 (Claude / Cursor / OpenBot)
                  </h3>
                  <div className="font-mono text-[10px] text-slate-500">
                    공유 설정 파일: {shortenPath(mcpInfo.configPath)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyMcp}
                  className="rounded border border-sky-700/70 bg-sky-950/50 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-900/50"
                >
                  {copied ? '복사됨 ✓' : 'MCP JSON 복사'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded bg-slate-950 p-2.5 font-mono text-[11px] text-slate-300">
                {mcpInfo.mcpConfigJson}
              </pre>
            </section>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-900"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-md bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {saving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
