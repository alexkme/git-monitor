import React, { useState } from 'react';
import type {
  DirtySummary,
  RemoteCheckResult,
  RepositorySummary,
} from '@git-monitor/core';
import {
  formatRelativeTime,
  shortenPath,
  type SortKey,
} from '../utils/format.js';
import { WorktreeMapView } from './WorktreeMapView.js';

export type RepoViewMode = 'table' | 'cards' | 'worktree-map';

interface RepoListProps {
  repos: RepositorySummary[];
  totalCount: number;
  selectedRepoId: string | null;
  selectedWorktreePath: string | null;
  sortKey: SortKey;
  viewMode: RepoViewMode;
  remoteChecks: Record<string, RemoteCheckResult>;
  onSortChange: (sort: SortKey) => void;
  onViewModeChange: (mode: RepoViewMode) => void;
  onSelectRepo: (repo: RepositorySummary) => void;
  onSelectWorktree: (repo: RepositorySummary, worktreePath: string) => void;
  onOpenFinder: (p: string) => void;
  onOpenEditor: (p: string) => void;
  onOpenTerminal: (p: string) => void;
  onExcludeRepo: (repo: RepositorySummary) => void;
  onAddRoot: () => void;
  hasRoots: boolean;
}

function DirtyChips({ dirty }: { dirty: DirtySummary }) {
  if (!dirty.isDirty) {
    return (
      <span className="inline-flex rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] text-emerald-400">
        clean
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[11px]">
      {dirty.conflicted > 0 && (
        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
          !{dirty.conflicted}
        </span>
      )}
      {dirty.staged > 0 && (
        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
          +{dirty.staged}
        </span>
      )}
      {dirty.unstaged > 0 && (
        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
          ~{dirty.unstaged}
        </span>
      )}
      {dirty.untracked > 0 && (
        <span className="rounded bg-slate-700/70 px-1.5 py-0.5 text-slate-300">
          ?{dirty.untracked}
        </span>
      )}
    </span>
  );
}

function RemoteBadge({
  ahead,
  behind,
  upstreamGone,
  hasUpstream,
  remoteCheck,
}: {
  ahead: number;
  behind: number;
  upstreamGone: boolean;
  hasUpstream: boolean;
  remoteCheck?: RemoteCheckResult;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[11px]">
      {upstreamGone && (
        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
          gone
        </span>
      )}
      {ahead > 0 && (
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
          ↑{ahead}
        </span>
      )}
      {behind > 0 && (
        <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-300">
          ↓{behind}
        </span>
      )}
      {remoteCheck?.hasRemoteUpdates && (
        <span
          className="rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-fuchsia-200"
          title="원격 브랜치 변경 감지됨"
        >
          원격변경
        </span>
      )}
      {!upstreamGone &&
        ahead === 0 &&
        behind === 0 &&
        !remoteCheck?.hasRemoteUpdates && (
          <span className="text-slate-500">{hasUpstream ? '=' : '-'}</span>
        )}
    </span>
  );
}

export function RepoList({
  repos,
  totalCount,
  selectedRepoId,
  selectedWorktreePath,
  sortKey,
  viewMode,
  remoteChecks,
  onSortChange,
  onViewModeChange,
  onSelectRepo,
  onSelectWorktree,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
  onExcludeRepo,
  onAddRoot,
  hasRoots,
}: RepoListProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2">
        <div className="text-xs text-slate-400">
          표시 중 <span className="font-mono font-semibold text-slate-200">{repos.length}</span>
          <span className="mx-1 text-slate-600">/</span>
          <span className="font-mono">{totalCount}</span> 저장소
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sortKey}
            onChange={(e) => onSortChange(e.target.value as SortKey)}
            className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-200 outline-none focus:border-sky-500/60"
          >
            <option value="attention">정렬: 주의 필요순</option>
            <option value="recent">정렬: 최근 활동순</option>
            <option value="name">정렬: 이름순</option>
          </select>

          <div className="inline-flex overflow-hidden rounded-md border border-slate-800 bg-slate-900 text-xs">
            <button
              type="button"
              onClick={() => onViewModeChange('table')}
              className={`px-2.5 py-1 ${
                viewMode === 'table'
                  ? 'bg-slate-800 font-medium text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              테이블
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('cards')}
              className={`px-2.5 py-1 ${
                viewMode === 'cards'
                  ? 'bg-slate-800 font-medium text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              카드
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('worktree-map')}
              className={`px-2.5 py-1 ${
                viewMode === 'worktree-map'
                  ? 'bg-slate-800 font-medium text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              워크트리 그래프
            </button>
          </div>
        </div>
      </div>

      {!hasRoots ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <h2 className="text-base font-semibold text-slate-100">
              감시할 프로젝트 폴더를 추가해 보세요
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              루트 폴더를 등록하면 하위 <code>.git</code> 저장소와 링크드 워크트리를 자동으로 그룹핑해
              브랜치, 더티, 원격, 스태시, 태그, 커밋 그래프를 한눈에 보여줍니다.
            </p>
            <button
              type="button"
              onClick={onAddRoot}
              className="mt-4 rounded-md bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
            >
              + 감시 폴더 추가
            </button>
          </div>
        </div>
      ) : repos.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500">
          현재 필터 조건에 해당하는 저장소가 없습니다.
        </div>
      ) : viewMode === 'worktree-map' ? (
        <WorktreeMapView
          repos={repos}
          selectedRepoId={selectedRepoId}
          selectedWorktreePath={selectedWorktreePath}
          remoteChecks={remoteChecks}
          onSelectRepo={onSelectRepo}
          onSelectWorktree={onSelectWorktree}
          onOpenFinder={onOpenFinder}
          onOpenEditor={onOpenEditor}
          onOpenTerminal={onOpenTerminal}
          onExcludeRepo={onExcludeRepo}
        />
      ) : viewMode === 'table' ? (
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/95 text-[11px] font-medium whitespace-nowrap text-slate-400 uppercase backdrop-blur">
              <tr>
                <th className="py-2 pl-4 pr-2">프로젝트</th>
                <th className="px-2 py-2">브랜치</th>
                <th className="px-2 py-2">워크트리</th>
                <th className="px-2 py-2">더티</th>
                <th className="px-2 py-2">원격</th>
                <th className="px-2 py-2">스태시</th>
                <th className="px-2 py-2">마지막 태그</th>
                <th className="py-2 pl-2 pr-2 text-right">최근 커밋</th>
                <th className="w-12 py-2 pr-3" aria-label="작업" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {repos.map((repo) => {
                const selected = repo.id === selectedRepoId;
                const expanded = expandedIds.has(repo.id);
                const hasMultiWt = repo.worktreeCount > 1;
                const remoteCheck = remoteChecks[repo.id];
                const hasAnyUpstream = Boolean(
                  repo.upstream || repo.branches.some((b) => b.upstream),
                );

                return (
                  <React.Fragment key={repo.id}>
                    <tr
                      onClick={() => onSelectRepo(repo)}
                      className={`group cursor-pointer transition ${
                        selected
                          ? 'bg-sky-500/12'
                          : 'hover:bg-slate-900/80'
                      }`}
                    >
                      <td className="max-w-[260px] py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-1.5">
                          {hasMultiWt ? (
                            <button
                              type="button"
                              onClick={(e) => toggleExpand(repo.id, e)}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
                              title="하위 워크트리 펼치기"
                            >
                              {expanded ? '▾' : '▸'}
                            </button>
                          ) : (
                            <span className="inline-block w-5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                title={repo.name}
                                className={`truncate font-medium ${
                                  repo.needsAttention
                                    ? 'text-slate-100'
                                    : 'text-slate-300'
                                }`}
                              >
                                {repo.name}
                              </span>
                            </div>
                            <div
                              title={repo.mainPath}
                              className="truncate font-mono text-[10px] text-slate-500"
                            >
                              {shortenPath(repo.mainPath)}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="max-w-[180px] px-2 py-2.5 font-mono text-[11px]">
                        {repo.detached ? (
                          <span className="inline-block max-w-full truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                            detached@{repo.headOid?.slice(0, 7) ?? '?'}
                          </span>
                        ) : (
                          <span
                            title={repo.currentBranch ?? '(empty)'}
                            className="block truncate text-slate-200"
                          >
                            {repo.currentBranch ?? '(empty)'}
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-2 py-2.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300">
                          <span>{repo.worktreeCount}</span>
                          {repo.dirtyWorktreeCount > 0 && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-amber-400"
                              title={`더티 워크트리 ${repo.dirtyWorktreeCount}개`}
                            />
                          )}
                          {repo.worktrees.some((w) => w.prunable || w.missing) && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-rose-500"
                              title="prunable/유실 워크트리 존재"
                            />
                          )}
                        </span>
                      </td>

                      <td className="px-2 py-2.5">
                        <DirtyChips dirty={repo.dirty} />
                      </td>

                      <td className="px-2 py-2.5">
                        <RemoteBadge
                          ahead={repo.totalAhead}
                          behind={repo.totalBehind}
                          upstreamGone={repo.upstreamGone}
                          hasUpstream={hasAnyUpstream}
                          remoteCheck={remoteCheck}
                        />
                      </td>

                      <td className="px-2 py-2.5 font-mono text-[11px]">
                        {repo.stashes.length > 0 ? (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-300">
                            {repo.stashes.length}
                          </span>
                        ) : (
                          <span className="text-slate-600">0</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-2 py-2.5 font-mono text-[11px]">
                        {repo.latestTag ? (
                          <span className="text-cyan-300">
                            {repo.latestTag.name}
                            {repo.latestTag.commitsSinceTag !== undefined &&
                              repo.latestTag.commitsSinceTag > 0 && (
                                <span className="ml-1 text-slate-500">
                                  +{repo.latestTag.commitsSinceTag}
                                </span>
                              )}
                          </span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap py-2.5 pl-2 pr-2 text-right font-mono text-[11px] text-slate-400">
                        {formatRelativeTime(repo.lastCommitDate)}
                      </td>

                      <td className="w-12 whitespace-nowrap py-2.5 pl-1 pr-3 text-right">
                        <button
                          type="button"
                          title="이 저장소를 스캔에서 제외"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExcludeRepo(repo);
                          }}
                          className="pointer-events-none inline-block rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-sans text-[10px] text-slate-400 opacity-0 transition-opacity hover:border-rose-700/70 hover:bg-rose-950/60 hover:text-rose-200 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"
                        >
                          제외
                        </button>
                      </td>
                    </tr>

                    {expanded &&
                      repo.worktrees.map((wt) => {
                        const wtSelected =
                          selected && selectedWorktreePath === wt.path;
                        return (
                        <tr
                          key={wt.path}
                          onClick={() => onSelectWorktree(repo, wt.path)}
                          className={`cursor-pointer text-[11px] transition ${
                            wtSelected
                              ? 'bg-sky-950/60 ring-1 ring-inset ring-sky-500/40'
                              : 'bg-slate-900/45 hover:bg-slate-900/90'
                          }`}
                        >
                          <td className="py-1.5 pl-10 pr-2">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-400">
                                {wt.isMain ? 'MAIN' : 'WT'}
                              </span>
                              <span className="font-medium text-slate-300">
                                {wt.name}
                              </span>
                              {wt.locked && (
                                <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-300">
                                  locked
                                </span>
                              )}
                              {(wt.prunable || wt.missing) && (
                                <span className="rounded bg-rose-500/20 px-1 text-[10px] text-rose-300">
                                  prunable
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-slate-500">
                              {shortenPath(wt.path)}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 font-mono text-slate-300">
                            {wt.detached
                              ? `detached@${wt.headOid?.slice(0, 7) ?? '?'}`
                              : wt.branch ?? '-'}
                          </td>
                          <td className="px-2 py-1.5 text-slate-500">—</td>
                          <td className="px-2 py-1.5">
                            <DirtyChips dirty={wt.dirty} />
                          </td>
                          <td className="px-2 py-1.5">
                            <RemoteBadge
                              ahead={wt.ahead}
                              behind={wt.behind}
                              upstreamGone={wt.upstreamGone}
                              hasUpstream={Boolean(wt.upstream)}
                            />
                          </td>
                          <td colSpan={4} className="py-1.5 pr-4 text-right">
                            <div
                              className="inline-flex items-center gap-1"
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
                          </td>
                        </tr>
                        );
                      })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-auto p-4 md:grid-cols-2 xl:grid-cols-3">
          {repos.map((repo) => {
            const selected = repo.id === selectedRepoId;
            const remoteCheck = remoteChecks[repo.id];
            return (
              <div
                key={repo.id}
                onClick={() => onSelectRepo(repo)}
                className={`group cursor-pointer rounded-lg border p-3.5 transition ${
                  selected
                    ? 'border-sky-500/70 bg-sky-500/10'
                    : 'border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-100">
                      {repo.name}
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-500">
                      {shortenPath(repo.mainPath)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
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
                    <span className="font-mono text-[10px] text-slate-400">
                      {formatRelativeTime(repo.lastCommitDate)}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                    {repo.detached
                      ? `detached@${repo.headOid?.slice(0, 7) ?? '?'}`
                      : repo.currentBranch ?? '(empty)'}
                  </span>
                  <DirtyChips dirty={repo.dirty} />
                  <RemoteBadge
                    ahead={repo.totalAhead}
                    behind={repo.totalBehind}
                    upstreamGone={repo.upstreamGone}
                    hasUpstream={Boolean(repo.upstream)}
                    remoteCheck={remoteCheck}
                  />
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-800/70 pt-2 font-mono text-[11px] text-slate-400">
                  <span>WT {repo.worktreeCount}</span>
                  <span>Stash {repo.stashes.length}</span>
                  <span className="truncate text-cyan-300">
                    {repo.latestTag
                      ? `${repo.latestTag.name}${
                          repo.latestTag.commitsSinceTag
                            ? ` +${repo.latestTag.commitsSinceTag}`
                            : ''
                        }`
                      : '-'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
