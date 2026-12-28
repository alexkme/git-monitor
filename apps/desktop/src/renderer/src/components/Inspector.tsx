import { useEffect, useState } from 'react';
import type {
  RemoteCheckResult,
  RepoGraphSummary,
  RepositorySummary,
} from '@git-monitor/core';
import { formatRelativeTime, shortenPath } from '../utils/format.js';
import { GraphView } from './GraphView.js';

type InspectorTab = 'graph' | 'worktrees' | 'changes' | 'refs';

interface InspectorProps {
  width: number;
  repo: RepositorySummary;
  detail: RepositorySummary | null;
  detailLoading: boolean;
  graph: RepoGraphSummary | null;
  graphLoading: boolean;
  graphActiveWorktreeOnly: boolean;
  graphLimit: number;
  selectedWorktreePath: string | null;
  onSelectWorktreePath: (wtPath: string | null) => void;
  remoteCheck?: RemoteCheckResult;
  checkingRemote: boolean;
  onClose: () => void;
  onRefreshRepo: () => void;
  onCheckRemote: () => void;
  onToggleGraphWorktreeOnly: (next: boolean) => void;
  onChangeGraphLimit: (limit: number) => void;
  onSelectCommit: (oid: string) => void;
  onOpenFinder: (p: string) => void;
  onOpenEditor: (p: string) => void;
  onOpenTerminal: (p: string) => void;
  onCopyText: (text: string) => void;
  onExcludeRepo: (repo: RepositorySummary) => void;
}

export function Inspector({
  width,
  repo,
  detail,
  detailLoading,
  graph,
  graphLoading,
  graphActiveWorktreeOnly,
  graphLimit,
  selectedWorktreePath,
  onSelectWorktreePath,
  remoteCheck,
  checkingRemote,
  onClose,
  onRefreshRepo,
  onCheckRemote,
  onToggleGraphWorktreeOnly,
  onChangeGraphLimit,
  onSelectCommit,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
  onCopyText,
  onExcludeRepo,
}: InspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('graph');
  const active = detail && detail.id === repo.id ? detail : repo;

  useEffect(() => {
    if (selectedWorktreePath) {
      setTab('graph');
    }
  }, [selectedWorktreePath]);

  const tabs: Array<{ key: InspectorTab; label: string }> = [
    { key: 'graph', label: '그래프' },
    { key: 'worktrees', label: `워크트리 (${active.worktrees.length})` },
    {
      key: 'changes',
      label: `변경·스태시 (${active.dirty.total}/${active.stashes.length})`,
    },
    {
      key: 'refs',
      label: `브랜치·태그 (${active.branches.length}/${active.tags.length})`,
    },
  ];

  return (
    <aside
      style={{ width }}
      className="flex shrink-0 flex-col bg-slate-950/90"
    >
      <div className="border-b border-slate-800/90 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">
              {active.name}
            </h2>
            <p className="truncate font-mono text-[11px] text-slate-400">
              {shortenPath(active.mainPath)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
            title="인스펙터 닫기"
          >
            ✕
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenFinder(active.mainPath)}
            className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            Finder
          </button>
          <button
            type="button"
            onClick={() => onOpenEditor(active.mainPath)}
            className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            에디터
          </button>
          <button
            type="button"
            onClick={() => onOpenTerminal(active.mainPath)}
            className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            터미널
          </button>
          <button
            type="button"
            onClick={() => onCopyText(active.mainPath)}
            className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            경로 복사
          </button>
          <button
            type="button"
            onClick={onRefreshRepo}
            disabled={detailLoading}
            className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-50"
          >
            갱신
          </button>
          <button
            type="button"
            onClick={onCheckRemote}
            disabled={checkingRemote}
            className="rounded border border-sky-800/70 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-900/50 disabled:opacity-50"
          >
            {checkingRemote ? '확인 중…' : '원격 체크'}
          </button>
          <button
            type="button"
            onClick={() => onExcludeRepo(active)}
            title="이 저장소를 감시 목록에서 제외 (설정에서 복원 가능)"
            className="rounded border border-rose-900/70 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/70"
          >
            제외
          </button>
        </div>

        {remoteCheck && (
          <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-300">
                원격 체크 ({remoteCheck.mode})
              </span>
              <span
                className={
                  remoteCheck.hasRemoteUpdates
                    ? 'font-medium text-fuchsia-300'
                    : 'text-emerald-400'
                }
              >
                {remoteCheck.hasRemoteUpdates ? '원격 변경 감지' : '최신 상태'}
              </span>
            </div>
            {remoteCheck.entries.map((entry) => (
              <div
                key={entry.remote}
                className="mt-1 font-mono text-[10px] text-slate-400"
              >
                {entry.reachable ? (
                  entry.diffs.length === 0 ? (
                    <span>✓ {entry.remote}: 변경 없음</span>
                  ) : (
                    <div>
                      <span className="text-fuchsia-300">
                        ! {entry.remote}: {entry.diffs.length}건 변경
                      </span>
                      <div className="mt-0.5 space-y-0.5 pl-2">
                        {entry.diffs.slice(0, 5).map((d) => (
                          <div key={d.remoteRef}>
                            [{d.status}] {d.remoteRef}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                ) : (
                  <span className="text-rose-300">
                    ✗ {entry.remote}: {entry.error ?? '연결 실패'}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex border-b border-slate-800/90 px-2 pt-1 text-xs">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`border-b-2 px-2.5 py-2 font-medium transition ${
              tab === t.key
                ? 'border-sky-400 text-sky-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'graph' && (
          <GraphView
            graph={graph}
            loading={graphLoading}
            activeWorktreeOnly={graphActiveWorktreeOnly}
            limit={graphLimit}
            worktrees={active.worktrees}
            selectedWorktreePath={selectedWorktreePath}
            onSelectWorktreePath={onSelectWorktreePath}
            onToggleActiveWorktreeOnly={onToggleGraphWorktreeOnly}
            onChangeLimit={onChangeGraphLimit}
            onSelectCommit={(c) => onSelectCommit(c.oid)}
            onSelectCommitOid={onSelectCommit}
            onOpenChangesTab={() => setTab('changes')}
            onOpenFinder={onOpenFinder}
            onOpenEditor={onOpenEditor}
            onOpenTerminal={onOpenTerminal}
          />
        )}

        {tab === 'worktrees' && (
          <div className="h-full space-y-2 overflow-auto p-3 text-xs">
            {active.worktrees.map((wt) => {
              const isFocused = selectedWorktreePath === wt.path;
              return (
              <div
                key={wt.path}
                className={`rounded-lg border p-3 transition ${
                  isFocused
                    ? 'border-sky-500/60 bg-sky-950/20'
                    : 'border-slate-800 bg-slate-900/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {wt.isMain ? 'MAIN' : 'LINKED'}
                    </span>
                    <span className="font-semibold text-slate-100">
                      {wt.name}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-300">
                    {wt.detached
                      ? `detached@${wt.headOid?.slice(0, 7) ?? '?'}`
                      : wt.branch ?? '-'}
                  </span>
                </div>

                <div className="mt-1 truncate font-mono text-[10px] text-slate-500">
                  {shortenPath(wt.path)}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  {wt.dirty.isDirty ? (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                      dirty {wt.dirty.total} (+{wt.dirty.staged} ~
                      {wt.dirty.unstaged} ?{wt.dirty.untracked})
                    </span>
                  ) : (
                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-400">
                      clean
                    </span>
                  )}
                  {wt.ahead > 0 && (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                      ↑{wt.ahead}
                    </span>
                  )}
                  {wt.behind > 0 && (
                    <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-300">
                      ↓{wt.behind}
                    </span>
                  )}
                  {wt.upstreamGone && (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                      upstream gone
                    </span>
                  )}
                  {wt.locked && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                      locked{wt.lockReason ? `: ${wt.lockReason}` : ''}
                    </span>
                  )}
                  {(wt.prunable || wt.missing) && (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                      prunable{wt.pruneReason ? `: ${wt.pruneReason}` : ''}
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectWorktreePath(wt.path);
                      setTab('graph');
                    }}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                      isFocused
                        ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                        : 'border-sky-500/35 bg-sky-500/10 text-sky-300 hover:border-sky-400/60 hover:bg-sky-500/20'
                    }`}
                  >
                    그래프 보기
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenFinder(wt.path)}
                    className="rounded border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
                  >
                    Finder
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEditor(wt.path)}
                    className="rounded border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
                  >
                    에디터
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTerminal(wt.path)}
                    className="rounded border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
                  >
                    터미널
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(wt.path)}
                    className="rounded border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
                  >
                    경로 복사
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        )}

        {tab === 'changes' && (
          <div className="h-full space-y-4 overflow-auto p-3 text-xs">
            <div>
              <h3 className="mb-2 font-semibold text-slate-200">
                변경된 파일 (읽기 전용)
              </h3>
              {detailLoading ? (
                <div className="text-slate-500">변경 파일 불러오는 중…</div>
              ) : active.worktrees.every(
                  (w) => !w.dirty.files || w.dirty.files.length === 0,
                ) ? (
                <div className="rounded border border-slate-800/80 bg-slate-900/40 p-3 text-slate-500">
                  변경된 파일이 없습니다 (Clean).
                </div>
              ) : (
                <div className="space-y-3">
                  {active.worktrees
                    .filter((w) => w.dirty.files && w.dirty.files.length > 0)
                    .map((wt) => (
                      <div
                        key={wt.path}
                        className="rounded-lg border border-slate-800 bg-slate-900/40 p-2.5"
                      >
                        <div className="mb-1.5 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-sky-300">
                            {wt.name}
                          </span>
                          <span className="font-mono text-slate-500">
                            {wt.dirty.files?.length} files
                          </span>
                        </div>
                        <div className="space-y-1 font-mono text-[11px]">
                          {wt.dirty.files?.map((f) => (
                            <div
                              key={`${f.indexStatus}${f.worktreeStatus}-${f.path}`}
                              className="flex items-center gap-2"
                            >
                              <span
                                className={`w-6 shrink-0 text-center font-semibold ${
                                  f.category === 'conflicted'
                                    ? 'text-rose-400'
                                    : f.category === 'staged'
                                      ? 'text-emerald-400'
                                      : f.category === 'untracked'
                                        ? 'text-slate-400'
                                        : 'text-amber-300'
                                }`}
                              >
                                {f.indexStatus}
                                {f.worktreeStatus}
                              </span>
                              <span className="truncate text-slate-200">
                                {f.path}
                                {f.origPath ? ` ← ${f.origPath}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 font-semibold text-slate-200">
                스태시 ({active.stashes.length})
              </h3>
              {active.stashes.length === 0 ? (
                <div className="rounded border border-slate-800/80 bg-slate-900/40 p-3 text-slate-500">
                  저장된 스태시가 없습니다.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {active.stashes.map((st) => (
                    <div
                      key={st.ref}
                      className="rounded border border-slate-800 bg-slate-900/50 p-2"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-indigo-300">{st.ref}</span>
                        <span className="text-slate-500">
                          {formatRelativeTime(st.date)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-slate-200">{st.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'refs' && (
          <div className="h-full space-y-4 overflow-auto p-3 text-xs">
            <div>
              <h3 className="mb-2 font-semibold text-slate-200">
                로컬 브랜치 ({active.branches.length})
              </h3>
              <div className="space-y-1">
                {active.branches.map((br) => (
                  <div
                    key={br.name}
                    className="rounded border border-slate-800/80 bg-slate-900/40 px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                        <span
                          className={
                            br.isCurrent
                              ? 'font-semibold text-emerald-300'
                              : 'text-slate-200'
                          }
                        >
                          {br.isCurrent ? `* ${br.name}` : br.name}
                        </span>
                        {br.worktreePath && (
                          <span className="rounded bg-fuchsia-500/15 px-1 text-[10px] text-fuchsia-300">
                            WT
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                        {br.upstreamGone && (
                          <span className="rounded bg-rose-500/20 px-1 text-rose-300">
                            gone
                          </span>
                        )}
                        {br.ahead > 0 && (
                          <span className="text-sky-300">↑{br.ahead}</span>
                        )}
                        {br.behind > 0 && (
                          <span className="text-fuchsia-300">↓{br.behind}</span>
                        )}
                        <span className="text-slate-500">
                          {formatRelativeTime(br.lastCommitDate)}
                        </span>
                      </div>
                    </div>
                    {br.upstream && (
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                        ↳ {br.upstream}
                      </div>
                    )}
                    {br.lastCommitSubject && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {br.lastCommitSubject}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-semibold text-slate-200">
                최근 태그 ({active.tags.length})
              </h3>
              {active.tags.length === 0 ? (
                <div className="rounded border border-slate-800/80 bg-slate-900/40 p-3 text-slate-500">
                  태그가 없습니다.
                </div>
              ) : (
                <div className="space-y-1">
                  {active.tags.map((tag) => (
                    <div
                      key={tag.name}
                      className="flex items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-900/40 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-cyan-300">
                          {tag.name}
                        </span>
                        {tag.subject && (
                          <span className="ml-2 truncate text-[11px] text-slate-400">
                            {tag.subject}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        {formatRelativeTime(tag.date)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
