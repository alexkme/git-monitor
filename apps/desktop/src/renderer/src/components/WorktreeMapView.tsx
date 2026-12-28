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
  selectedWorktreePath: string | null;
  remoteChecks: Record<string, RemoteCheckResult>;
  onSelectRepo: (repo: RepositorySummary) => void;
  onSelectWorktree: (repo: RepositorySummary, worktreePath: string) => void;
  onOpenFinder: (p: string) => void;
  onOpenEditor: (p: string) => void;
  onOpenTerminal: (p: string) => void;
  onExcludeRepo: (repo: RepositorySummary) => void;
}

const TRACK_COLORS = ['#c084fc', '#34d399', '#60a5fa', '#f472b6', '#a3e635'];

function trackColor(idx: number, wt: WorktreeInfo): string {
  if (wt.prunable || wt.missing) return '#fb7185';
  if (wt.dirty.isDirty) return '#f59e0b';
  return TRACK_COLORS[idx % TRACK_COLORS.length];
}

function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function formatWipLabel(wt: WorktreeInfo): string {
  const parts: string[] = [];
  if (wt.dirty.conflicted > 0) parts.push(`!${wt.dirty.conflicted}`);
  if (wt.dirty.staged > 0) parts.push(`+${wt.dirty.staged}`);
  if (wt.dirty.unstaged > 0) parts.push(`~${wt.dirty.unstaged}`);
  if (wt.dirty.untracked > 0) parts.push(`?${wt.dirty.untracked}`);
  return parts.length > 0 ? parts.join(' ') : 'dirty';
}

function RepoMetroGraph({
  repo,
  selected,
  remoteCheck,
  activeWtPath,
  onSelectRepo,
  onSelectWorktree,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
  onExcludeRepo,
}: {
  repo: RepositorySummary;
  selected: boolean;
  remoteCheck?: RemoteCheckResult;
  activeWtPath: string | null;
  onSelectRepo: () => void;
  onSelectWorktree: (wtPath: string) => void;
  onOpenFinder: (p: string) => void;
  onOpenEditor: (p: string) => void;
  onOpenTerminal: (p: string) => void;
  onExcludeRepo: () => void;
}) {
  const mainWt = repo.worktrees.find((w) => w.isMain) ?? repo.worktrees[0];
  const linkedWts = mainWt
    ? repo.worktrees.filter((w) => w.path !== mainWt.path)
    : [];
  const tracks: WorktreeInfo[] = mainWt ? [mainWt, ...linkedWts] : [];

  const activeWt =
    tracks.find((w) => w.path === activeWtPath) ?? mainWt ?? null;

  // Horizontal Metro-Map geometry
  const TRACK_H = 54;
  const TOP_PAD = 24;
  const BOTTOM_PAD = 18;
  const SVG_H = TOP_PAD + tracks.length * TRACK_H + BOTTOM_PAD;
  const ORIGIN_X = 28;
  const FORK_X = 110;
  const HEAD_X = 260;
  const WIP_X = 430;
  const SVG_W = 580;

  const mainY = TOP_PAD + TRACK_H / 2;

  return (
    <div
      onClick={onSelectRepo}
      className={`group cursor-pointer rounded-xl border transition ${
        selected
          ? 'border-sky-500/70 bg-sky-950/15'
          : 'border-slate-800/90 bg-slate-900/40 hover:border-slate-700/90 hover:bg-slate-900/65'
      }`}
    >
      {/* Slim header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-slate-100">
            {repo.name}
          </span>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${
              repo.worktreeCount > 1
                ? 'bg-fuchsia-500/20 text-fuchsia-200'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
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
              onExcludeRepo();
            }}
            className="pointer-events-none inline-block rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 opacity-0 transition-opacity hover:border-rose-700/70 hover:bg-rose-950/60 hover:text-rose-200 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
          >
            제외
          </button>
        </div>
      </div>

      {/* Pure Metro-Map SVG Canvas */}
      <div className="overflow-x-auto px-2 py-1">
        <svg
          width={SVG_W}
          height={SVG_H}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="block max-w-full"
        >
          {/* Subtle horizontal guide lines */}
          {tracks.map((wt, idx) => {
            const y = TOP_PAD + idx * TRACK_H + TRACK_H / 2;
            const isSelectedWt = activeWt?.path === wt.path && selected;
            return (
              <rect
                key={`bg-${wt.path}`}
                x={8}
                y={y - TRACK_H / 2 + 4}
                width={SVG_W - 16}
                height={TRACK_H - 8}
                rx={8}
                fill={isSelectedWt ? 'rgba(56, 189, 248, 0.08)' : 'transparent'}
              />
            );
          })}

          {/* Origin dot & Main Track */}
          {mainWt && (
            <g>
              {/* Main trunk from origin to HEAD */}
              <line
                x1={ORIGIN_X}
                y1={mainY}
                x2={HEAD_X}
                y2={mainY}
                stroke="#38bdf8"
                strokeWidth={3}
                strokeLinecap="round"
                strokeOpacity={0.85}
              />
              {/* Origin node */}
              <circle
                cx={ORIGIN_X}
                cy={mainY}
                r={4}
                fill="#0f172a"
                stroke="#38bdf8"
                strokeWidth={2}
              />
              <text
                x={ORIGIN_X}
                y={mainY + 17}
                textAnchor="middle"
                fill="#64748b"
                fontSize={9}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                repo
              </text>

              {/* Fork hub dot when linked worktrees exist */}
              {linkedWts.length > 0 && (
                <circle
                  cx={FORK_X}
                  cy={mainY}
                  r={4.5}
                  fill="#0f172a"
                  stroke="#38bdf8"
                  strokeWidth={2.2}
                />
              )}
            </g>
          )}

          {/* Linked Worktree Metro Curves */}
          {linkedWts.map((wt, idx) => {
            const y = TOP_PAD + (idx + 1) * TRACK_H + TRACK_H / 2;
            const color = trackColor(idx, wt);
            const curveMidX = (FORK_X + HEAD_X) / 2;
            const d = `M ${FORK_X} ${mainY} C ${curveMidX} ${mainY}, ${FORK_X + 24} ${y}, ${HEAD_X} ${y}`;
            return (
              <path
                key={`curve-${wt.path}`}
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeOpacity={0.85}
              />
            );
          })}

          {/* Track Nodes (HEAD + WIP + labels) */}
          {tracks.map((wt, idx) => {
            const y = TOP_PAD + idx * TRACK_H + TRACK_H / 2;
            const isMain = idx === 0;
            const color = isMain
              ? wt.dirty.isDirty
                ? '#38bdf8'
                : '#38bdf8'
              : trackColor(idx - 1, wt);
            const branchLabel = wt.detached
              ? `detached@${wt.headOid?.slice(0, 7) ?? '?'}`
              : wt.branch ?? '(empty)';
            const syncParts: string[] = [];
            if (wt.ahead > 0) syncParts.push(`↑${wt.ahead}`);
            if (wt.behind > 0) syncParts.push(`↓${wt.behind}`);
            if (wt.upstreamGone) syncParts.push('gone');
            if (wt.locked) syncParts.push('locked');
            if (wt.prunable || wt.missing) syncParts.push('prunable');
            const syncText = syncParts.join(' ');

            return (
              <g
                key={`node-${wt.path}`}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRepo();
                  onSelectWorktree(wt.path);
                }}
              >
                {/* WIP dashed branch & diamond node */}
                {wt.dirty.isDirty && (
                  <>
                    <line
                      x1={HEAD_X + 8}
                      y1={y}
                      x2={WIP_X - 8}
                      y2={y}
                      stroke="#f59e0b"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                      strokeOpacity={0.9}
                    />
                    <rect
                      x={WIP_X - 6}
                      y={y - 6}
                      width={12}
                      height={12}
                      rx={2}
                      transform={`rotate(45 ${WIP_X} ${y})`}
                      fill="#451a03"
                      stroke="#f59e0b"
                      strokeWidth={2}
                    />
                    <text
                      x={WIP_X + 14}
                      y={y - 2}
                      fill="#fde68a"
                      fontSize={10.5}
                      fontWeight={600}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      WIP {formatWipLabel(wt)}
                    </text>
                    <text
                      x={WIP_X + 14}
                      y={y + 11}
                      fill="#b45309"
                      fontSize={9}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      uncommitted
                    </text>
                  </>
                )}

                {/* HEAD node ring + core */}
                <circle
                  cx={HEAD_X}
                  cy={y}
                  r={10}
                  fill="#020617"
                  stroke={color}
                  strokeWidth={2}
                  strokeOpacity={0.4}
                />
                <circle
                  cx={HEAD_X}
                  cy={y}
                  r={6}
                  fill={color}
                  stroke="#020617"
                  strokeWidth={1.8}
                />

                {/* Branch & WT name above node */}
                <text
                  x={HEAD_X}
                  y={y - 14}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize={11}
                  fontWeight={600}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {isMain ? 'MAIN' : truncateLabel(wt.name, 16)} ·{' '}
                  {truncateLabel(branchLabel, 22)}
                </text>

                {/* Sync / status line below node */}
                <text
                  x={HEAD_X}
                  y={y + 20}
                  textAnchor="middle"
                  fill={
                    wt.prunable || wt.missing || wt.upstreamGone
                      ? '#fda4af'
                      : syncText
                        ? '#7dd3fc'
                        : '#64748b'
                  }
                  fontSize={9.5}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {wt.headOid ? wt.headOid.slice(0, 7) : 'empty'}
                  {syncText ? ` · ${syncText}` : wt.dirty.isDirty ? '' : ' · clean'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact action footer for selected worktree (keeps SVG graph clean) */}
      {selected && activeWt && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-950/50 px-3.5 py-1.5 text-[11px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] text-slate-400">
            <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
              {activeWt.isMain ? 'MAIN' : activeWt.name}
            </span>
            <span className="truncate" title={activeWt.path}>
              {shortenPath(activeWt.path)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenFinder(activeWt.path)}
              className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-700 hover:text-white"
            >
              Finder
            </button>
            <button
              type="button"
              onClick={() => onOpenEditor(activeWt.path)}
              className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-700 hover:text-white"
            >
              에디터
            </button>
            <button
              type="button"
              onClick={() => onOpenTerminal(activeWt.path)}
              className="rounded border border-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-700 hover:text-white"
            >
              터미널
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function WorktreeMapView({
  repos,
  selectedRepoId,
  selectedWorktreePath,
  remoteChecks,
  onSelectRepo,
  onSelectWorktree,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
  onExcludeRepo,
}: WorktreeMapViewProps) {
  const [multiOnly, setMultiOnly] = useState(false);
  const [activeWtByRepo, setActiveWtByRepo] = useState<Record<string, string>>(
    {},
  );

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
            멀티 워크트리{' '}
            <strong className="font-mono text-fuchsia-300">{multiCount}</strong>
            개
          </span>
          {dirtyWorktrees > 0 && (
            <>
              <span>·</span>
              <span>
                WIP{' '}
                <strong className="font-mono text-amber-300">
                  {dirtyWorktrees}
                </strong>
                개
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2.5 text-[10px] text-slate-500 sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              MAIN
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-fuchsia-400" />
              WT
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rotate-45 border border-amber-400 bg-amber-950" />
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
          {displayedRepos.map((repo) => (
            <RepoMetroGraph
              key={repo.id}
              repo={repo}
              selected={repo.id === selectedRepoId}
              remoteCheck={remoteChecks[repo.id]}
              activeWtPath={
                repo.id === selectedRepoId && selectedWorktreePath
                  ? selectedWorktreePath
                  : (activeWtByRepo[repo.id] ?? null)
              }
              onSelectRepo={() => onSelectRepo(repo)}
              onSelectWorktree={(wtPath) => {
                setActiveWtByRepo((prev) => ({ ...prev, [repo.id]: wtPath }));
                onSelectWorktree(repo, wtPath);
              }}
              onOpenFinder={onOpenFinder}
              onOpenEditor={onOpenEditor}
              onOpenTerminal={onOpenTerminal}
              onExcludeRepo={() => onExcludeRepo(repo)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
