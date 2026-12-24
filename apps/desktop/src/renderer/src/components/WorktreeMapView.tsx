import { useMemo, useState } from 'react';
import type {
  RemoteCheckResult,
  RepositorySummary,
  WorktreeInfo,
} from '@git-monitor/core';
import { formatRelativeTime, shortenPath } from '../utils/format.js';

interface WorktreeMapViewProps {
  repos: RepositorySummary[];
  selectedRepoId: string | null;
  remoteChecks: Record<string, RemoteCheckResult>;
  onSelectRepo: (repo: RepositorySummary) => void;
  onOpenFinder: (p: string) => void;
  onOpenEditor: (p: string) => void;
  onOpenTerminal: (p: string) => void;
  onExcludeRepo: (repo: RepositorySummary) => void;
}

const WT_COLORS = ['#c084fc', '#34d399', '#60a5fa', '#f472b6', '#a3e635'];

function wtColor(idx: number, wt: WorktreeInfo): string {
  if (wt.prunable || wt.missing) return '#fb7185';
  if (wt.dirty.isDirty) return '#f59e0b';
  return WT_COLORS[idx % WT_COLORS.length];
}

export function WorktreeMapView({
  repos,
  selectedRepoId,
  remoteChecks,
  onSelectRepo,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
  onExcludeRepo,
}: WorktreeMapViewProps) {
  const [multiOnly, setMultiOnly] = useState(false);

  const multiCount = useMemo(
    () => repos.filter((r) => r.worktreeCount > 1).length,
    [repos],
  );
  const totalWorktrees = useMemo(
    () => repos.reduce((sum, r) => sum + r.worktreeCount, 0),
    [repos],
  );
  const dirtyWorktrees = useMemo(
    () => repos.reduce((sum, r) => sum + r.dirtyWorktreeCount, 0),
    [repos],
  );

  const displayedRepos = useMemo(() => {
    const filtered = multiOnly
      ? repos.filter((r) => r.worktreeCount > 1)
      : repos;
    // Put multi-worktree repos first so the unified map highlights branching structure
    return [...filtered].sort((a, b) => {
      if (a.worktreeCount !== b.worktreeCount) {
        return b.worktreeCount - a.worktreeCount;
      }
      return 0;
    });
  }, [multiOnly, repos]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 bg-slate-950/60 px-4 py-2 text-[11px]">
        <div className="flex items-center gap-3 text-slate-400">
          <span>
            전체 워크트리{' '}
            <strong className="font-mono text-slate-200">
              {totalWorktrees}
            </strong>
            개
          </span>
          <span>·</span>
          <span>
            멀티 워크트리 프로젝트{' '}
            <strong className="font-mono text-fuchsia-300">{multiCount}</strong>
            개
          </span>
          {dirtyWorktrees > 0 && (
            <>
              <span>·</span>
              <span>
                WIP(더티){' '}
                <strong className="font-mono text-amber-300">
                  {dirtyWorktrees}
                </strong>
                개
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 text-[10px] text-slate-500 sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              MAIN
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-fuchsia-400" />
              WT
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full border border-dashed border-amber-400 bg-amber-500/30" />
              WIP
            </span>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-slate-300 select-none">
            <input
              type="checkbox"
              checked={multiOnly}
              onChange={(e) => setMultiOnly(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 accent-fuchsia-500"
            />
            <span>멀티 워크트리만</span>
          </label>
        </div>
      </div>

      {displayedRepos.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500">
          {multiOnly
            ? '현재 필터 조건에서 워크트리가 2개 이상인 프로젝트가 없습니다.'
            : '표시할 저장소가 없습니다.'}
        </div>
      ) : (
        <div className="flex-1 space-y-3 overflow-auto p-4">
          {displayedRepos.map((repo) => {
            const selected = repo.id === selectedRepoId;
            const remoteCheck = remoteChecks[repo.id];
            const mainWt =
              repo.worktrees.find((w) => w.isMain) ?? repo.worktrees[0];
            const linkedWts = mainWt
              ? repo.worktrees.filter((w) => w.path !== mainWt.path)
              : [];
            const rows: WorktreeInfo[] = mainWt
              ? [mainWt, ...linkedWts]
              : repo.worktrees;

            const ROW_H = 54;
            const ROW_GAP = 8;
            const STEP = ROW_H + ROW_GAP;
            const totalH = Math.max(ROW_H, rows.length * STEP - ROW_GAP);
            const SVG_W = 68;
            const MAIN_X = 16;
            const LINKED_X = 48;
            const mainY = ROW_H / 2;

            return (
              <div
                key={repo.id}
                onClick={() => onSelectRepo(repo)}
                className={`group cursor-pointer rounded-xl border p-3.5 transition ${
                  selected
                    ? 'border-sky-500/70 bg-sky-500/8'
                    : 'border-slate-800/90 bg-slate-900/45 hover:border-slate-700 hover:bg-slate-900/70'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-100">
                      {repo.name}
                    </span>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      WT {repo.worktreeCount}
                    </span>
                    {repo.stashes.length > 0 && (
                      <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                        Stash {repo.stashes.length}
                      </span>
                    )}
                    {repo.latestTag && (
                      <span className="hidden shrink-0 font-mono text-[10px] text-cyan-300 sm:inline">
                        {repo.latestTag.name}
                        {repo.latestTag.commitsSinceTag
                          ? ` +${repo.latestTag.commitsSinceTag}`
                          : ''}
                      </span>
                    )}
                    {remoteCheck?.hasRemoteUpdates && (
                      <span className="shrink-0 rounded bg-fuchsia-500/20 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-200">
                        원격변경
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[10px] text-slate-500">
                      {formatRelativeTime(repo.lastCommitDate)}
                    </span>
                    <button
                      type="button"
                      title="이 저장소를 스캔에서 제외"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExcludeRepo(repo);
                      }}
                      className="pointer-events-none inline-block rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 opacity-0 transition-opacity hover:border-rose-700/70 hover:bg-rose-950/60 hover:text-rose-200 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                    >
                      제외
                    </button>
                  </div>
                </div>

                <div className="relative flex" style={{ minHeight: totalH }}>
                  <svg
                    width={SVG_W}
                    height={totalH}
                    className="shrink-0 overflow-visible"
                  >
                    {rows.length > 1 && (
                      <line
                        x1={MAIN_X}
                        y1={mainY}
                        x2={MAIN_X}
                        y2={(rows.length - 1) * STEP + ROW_H / 2}
                        stroke="#38bdf8"
                        strokeWidth={2}
                        strokeOpacity={0.45}
                      />
                    )}

                    {/* Main node */}
                    {rows.length > 0 && (
                      <g>
                        {rows[0].dirty.isDirty && (
                          <circle
                            cx={MAIN_X}
                            cy={mainY}
                            r={8.5}
                            fill="none"
                            stroke="#f59e0b"
                            strokeWidth={1.5}
                            strokeDasharray="3 2"
                          />
                        )}
                        <circle
                          cx={MAIN_X}
                          cy={mainY}
                          r={5}
                          fill="#38bdf8"
                          stroke="#020617"
                          strokeWidth={1.6}
                        />
                        <line
                          x1={MAIN_X + 5}
                          y1={mainY}
                          x2={SVG_W}
                          y2={mainY}
                          stroke="#38bdf8"
                          strokeWidth={1.4}
                          strokeOpacity={0.55}
                        />
                      </g>
                    )}

                    {/* Linked worktree branches */}
                    {rows.slice(1).map((wt, idx) => {
                      const y = (idx + 1) * STEP + ROW_H / 2;
                      const forkY = Math.max(mainY + 12, y - 22);
                      const color = wtColor(idx, wt);
                      const d = `M ${MAIN_X} ${forkY} C ${MAIN_X} ${y}, ${LINKED_X - 16} ${y}, ${LINKED_X} ${y}`;
                      return (
                        <g key={wt.path}>
                          <circle
                            cx={MAIN_X}
                            cy={forkY}
                            r={2.8}
                            fill="#0f172a"
                            stroke="#38bdf8"
                            strokeWidth={1.4}
                          />
                          <path
                            d={d}
                            fill="none"
                            stroke={color}
                            strokeWidth={1.8}
                            strokeOpacity={0.85}
                          />
                          {wt.dirty.isDirty && (
                            <circle
                              cx={LINKED_X}
                              cy={y}
                              r={8}
                              fill="none"
                              stroke="#f59e0b"
                              strokeWidth={1.4}
                              strokeDasharray="3 2"
                            />
                          )}
                          <circle
                            cx={LINKED_X}
                            cy={y}
                            r={4.5}
                            fill={color}
                            stroke="#020617"
                            strokeWidth={1.5}
                          />
                          <line
                            x1={LINKED_X + 4.5}
                            y1={y}
                            x2={SVG_W}
                            y2={y}
                            stroke={color}
                            strokeWidth={1.3}
                            strokeOpacity={0.6}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  <div className="min-w-0 flex-1 space-y-2">
                    {rows.map((wt) => (
                      <div
                        key={wt.path}
                        style={{ height: ROW_H }}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                          wt.dirty.isDirty
                            ? 'border-amber-500/35 bg-amber-950/15'
                            : wt.isMain
                              ? 'border-sky-500/25 bg-slate-950/60'
                              : 'border-slate-800/90 bg-slate-950/50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 overflow-hidden">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                wt.isMain
                                  ? 'bg-sky-500/20 text-sky-200'
                                  : 'bg-fuchsia-500/20 text-fuchsia-200'
                              }`}
                            >
                              {wt.isMain ? 'MAIN' : 'WT'}
                            </span>
                            <span className="truncate font-medium text-slate-200">
                              {wt.name}
                            </span>
                            <span className="truncate rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                              {wt.detached
                                ? `detached@${wt.headOid?.slice(0, 7) ?? '?'}`
                                : wt.branch ?? '-'}
                            </span>
                            {wt.ahead > 0 && (
                              <span className="shrink-0 font-mono text-[10px] text-sky-300">
                                ↑{wt.ahead}
                              </span>
                            )}
                            {wt.behind > 0 && (
                              <span className="shrink-0 font-mono text-[10px] text-fuchsia-300">
                                ↓{wt.behind}
                              </span>
                            )}
                            {wt.upstreamGone && (
                              <span className="shrink-0 rounded bg-rose-500/20 px-1 font-mono text-[10px] text-rose-300">
                                gone
                              </span>
                            )}
                            {wt.dirty.isDirty ? (
                              <span className="shrink-0 rounded border border-dashed border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                                WIP +{wt.dirty.staged} ~{wt.dirty.unstaged} ?
                                {wt.dirty.untracked}
                              </span>
                            ) : (
                              <span className="shrink-0 font-mono text-[10px] text-emerald-400/80">
                                clean
                              </span>
                            )}
                            {wt.locked && (
                              <span className="shrink-0 rounded bg-amber-500/20 px-1 font-mono text-[10px] text-amber-200">
                                locked
                              </span>
                            )}
                            {(wt.prunable || wt.missing) && (
                              <span className="shrink-0 rounded bg-rose-500/20 px-1 font-mono text-[10px] text-rose-300">
                                prunable
                              </span>
                            )}
                          </div>
                          <div
                            className="mt-0.5 truncate font-mono text-[10px] text-slate-500"
                            title={wt.path}
                          >
                            {shortenPath(wt.path)}
                          </div>
                        </div>

                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFinder(wt.path)}
                            className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-white"
                          >
                            Finder
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenEditor(wt.path)}
                            className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-white"
                          >
                            에디터
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenTerminal(wt.path)}
                            className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-white"
                          >
                            터미널
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
