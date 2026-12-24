import type { RepositorySummary, ScanStats, WatchedRoot } from '@git-monitor/core';
import { shortenPath, type SmartView } from '../utils/format.js';

interface SidebarProps {
  roots: WatchedRoot[];
  repositories: RepositorySummary[];
  stats: ScanStats;
  selectedRootId: string | null;
  smartView: SmartView;
  onSelectRoot: (rootId: string | null) => void;
  onSelectSmartView: (view: SmartView) => void;
  onAddRoot: () => void;
  onRemoveRoot: (rootId: string) => void;
}

export function Sidebar({
  roots,
  repositories,
  stats,
  selectedRootId,
  smartView,
  onSelectRoot,
  onSelectSmartView,
  onAddRoot,
  onRemoveRoot,
}: SidebarProps) {
  const repoCountByRoot = new Map<string, number>();
  for (const repo of repositories) {
    if (!repo.rootId) continue;
    repoCountByRoot.set(repo.rootId, (repoCountByRoot.get(repo.rootId) ?? 0) + 1);
  }

  const smartViews: Array<{ key: SmartView; label: string; count: number }> = [
    { key: 'all', label: '전체 프로젝트', count: stats.totalRepositories },
    { key: 'attention', label: '주의 필요', count: stats.attentionCount },
    { key: 'multi-worktree', label: '멀티 워크트리', count: stats.multiWorktreeCount },
    { key: 'stashed', label: '스태시 보유', count: stats.stashedCount },
    { key: 'clean', label: 'Clean', count: stats.cleanCount },
  ];

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-800/90 bg-slate-950/70">
      <div className="p-3">
        <div className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
          스마트 뷰
        </div>
        <nav className="space-y-0.5">
          {smartViews.map((item) => {
            const active = smartView === item.key && selectedRootId === null;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onSelectRoot(null);
                  onSelectSmartView(item.key);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                  active
                    ? 'bg-sky-500/15 font-medium text-sky-200'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[11px] text-slate-400">
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-1 flex-col overflow-hidden border-t border-slate-800/80 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            감시 폴더 ({roots.length})
          </span>
          <button
            type="button"
            onClick={onAddRoot}
            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] font-medium text-sky-300 hover:border-sky-600 hover:bg-sky-950/50"
          >
            + 추가
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto">
          {roots.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-800 p-3 text-center text-xs text-slate-500">
              감시 중인 폴더가 없습니다.
              <button
                type="button"
                onClick={onAddRoot}
                className="mt-2 block w-full rounded bg-sky-600/20 py-1 text-xs font-medium text-sky-300 hover:bg-sky-600/30"
              >
                폴더 선택하기
              </button>
            </div>
          ) : (
            roots.map((root) => {
              const active = selectedRootId === root.id;
              const count = repoCountByRoot.get(root.id) ?? 0;
              return (
                <div
                  key={root.id}
                  className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition ${
                    active
                      ? 'bg-sky-500/15 text-sky-200'
                      : 'text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onSelectRoot(active ? null : root.id)
                    }
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">
                      {root.label || shortenPath(root.path)}
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-500">
                      {shortenPath(root.path)}
                    </div>
                  </button>
                  <div className="ml-2 flex shrink-0 items-center gap-1">
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      {count}
                    </span>
                    <button
                      type="button"
                      title="감시 폴더 제거"
                      onClick={() => onRemoveRoot(root.id)}
                      className="pointer-events-none inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 opacity-0 transition-opacity hover:bg-rose-950/60 hover:text-rose-300 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="border-t border-slate-800/80 px-3 py-2 text-[11px] text-slate-500">
        <div className="flex items-center justify-between">
          <span>읽기 전용 모니터</span>
          <span className="font-mono">WT {stats.totalWorktrees}</span>
        </div>
      </div>
    </aside>
  );
}
