import { useEffect, useState } from 'react';
import type { CommitDetail, GraphCommitNode } from '@git-monitor/core';
import { formatRelativeTime } from '../utils/format.js';

interface CommitDetailModalProps {
  repoName: string;
  repoPath: string;
  initialOid: string;
  graphCommits: GraphCommitNode[];
  onClose: () => void;
  onCopyText: (text: string) => void;
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'A':
      return 'bg-emerald-500/20 text-emerald-300';
    case 'D':
      return 'bg-rose-500/20 text-rose-300';
    case 'R':
    case 'C':
      return 'bg-sky-500/20 text-sky-300';
    default:
      return 'bg-amber-500/20 text-amber-300';
  }
}

function formatFullDate(isoDate: string): string {
  if (!isoDate) return '-';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function CommitDetailModal({
  repoName,
  repoPath,
  initialOid,
  graphCommits,
  onClose,
  onCopyText,
}: CommitDetailModalProps) {
  const [oid, setOid] = useState(initialOid);
  const [showDiff, setShowDiff] = useState(false);
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOid(initialOid);
    setShowDiff(false);
  }, [initialOid]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.gitMonitor
      .getCommitDetail(repoPath, oid, { includeDiff: showDiff })
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, oid, showDiff]);

  const graphNode = graphCommits.find((c) => c.oid === oid);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
              {detail?.shortOid ?? oid.slice(0, 7)}
            </span>
            <span className="truncate text-xs text-slate-400">{repoName}</span>
            <button
              type="button"
              onClick={() => onCopyText(detail?.oid ?? oid)}
              className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
            >
              SHA 복사
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
            title="닫기 (Esc)"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 text-xs">
          {loading && !detail ? (
            <div className="py-12 text-center text-slate-500">
              커밋 정보를 불러오는 중…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-900/70 bg-rose-950/30 p-4 text-rose-300">
              {error}
            </div>
          ) : detail ? (
            <div className="space-y-4">
              {/* Subject & Ref Badges */}
              <div>
                {graphNode &&
                  (graphNode.worktrees.length > 0 ||
                    graphNode.localBranches.length > 0 ||
                    graphNode.remoteBranches.length > 0 ||
                    graphNode.tags.length > 0) && (
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                      {graphNode.worktrees.map((wt) => (
                        <span
                          key={wt.path}
                          className={`rounded px-1.5 py-0.5 ${
                            wt.isDirty
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-fuchsia-500/20 text-fuchsia-200'
                          }`}
                        >
                          WT:{wt.name}
                        </span>
                      ))}
                      {graphNode.localBranches.map((br) => (
                        <span
                          key={`l-${br}`}
                          className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300"
                        >
                          {br}
                        </span>
                      ))}
                      {graphNode.remoteBranches.map((rbr) => (
                        <span
                          key={`r-${rbr}`}
                          className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300"
                        >
                          {rbr}
                        </span>
                      ))}
                      {graphNode.tags.map((tag) => (
                        <span
                          key={`t-${tag}`}
                          className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-200"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                <h3 className="text-sm font-semibold leading-snug text-white">
                  {detail.subject}
                </h3>

                {detail.body && (
                  <pre className="mt-2.5 whitespace-pre-wrap rounded-lg border border-slate-800/90 bg-slate-900/50 p-3 font-sans text-xs leading-relaxed text-slate-300">
                    {detail.body}
                  </pre>
                )}
              </div>

              {/* Metadata */}
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-800/80 bg-slate-900/40 p-3 text-[11px] sm:grid-cols-2">
                <div>
                  <span className="text-slate-500">작성자: </span>
                  <span className="text-slate-200">{detail.authorName}</span>
                  {detail.authorEmail && (
                    <span className="ml-1 font-mono text-slate-500">
                      &lt;{detail.authorEmail}&gt;
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-500">작성 시각: </span>
                  <span className="font-mono text-slate-300">
                    {formatFullDate(detail.authorDate)} (
                    {formatRelativeTime(detail.authorDate)})
                  </span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500">전체 해시: </span>
                  <span className="font-mono text-slate-300">{detail.oid}</span>
                </div>
                {detail.parents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                    <span className="text-slate-500">부모 커밋:</span>
                    {detail.parents.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setOid(p);
                          setShowDiff(false);
                        }}
                        className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 hover:border-sky-600 hover:bg-sky-950/50"
                      >
                        {p.slice(0, 8)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Changed Files */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-slate-200">
                      변경된 파일 ({detail.files.length})
                    </h4>
                    <span className="font-mono text-[11px] text-emerald-400">
                      +{detail.totalAdditions}
                    </span>
                    <span className="font-mono text-[11px] text-rose-400">
                      -{detail.totalDeletions}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDiff((v) => !v)}
                    className={`rounded border px-2.5 py-1 text-[11px] font-medium transition ${
                      showDiff
                        ? 'border-sky-600 bg-sky-950/60 text-sky-200'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {showDiff ? 'Diff 숨기기' : 'Diff 미리보기'}
                  </button>
                </div>

                {detail.files.length === 0 ? (
                  <div className="rounded border border-slate-800/80 bg-slate-900/40 p-3 text-slate-500">
                    변경된 파일이 없습니다 (빈 커밋 또는 병합 커밋).
                  </div>
                ) : (
                  <div className="max-h-56 divide-y divide-slate-800/60 overflow-auto rounded-lg border border-slate-800 bg-slate-900/40">
                    {detail.files.map((f) => (
                      <div
                        key={`${f.status}-${f.path}`}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`w-5 shrink-0 rounded py-0.5 text-center text-[10px] font-semibold ${statusPillClass(f.status)}`}
                          >
                            {f.status}
                          </span>
                          <span className="truncate text-slate-200" title={f.path}>
                            {f.origPath ? `${f.origPath} → ${f.path}` : f.path}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                          {f.additions === null && f.deletions === null ? (
                            <span className="text-slate-500">binary</span>
                          ) : (
                            <>
                              {f.additions !== null && f.additions > 0 && (
                                <span className="text-emerald-400">
                                  +{f.additions}
                                </span>
                              )}
                              {f.deletions !== null && f.deletions > 0 && (
                                <span className="text-rose-400">
                                  -{f.deletions}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Diff Viewer */}
              {showDiff && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <h4 className="font-semibold text-slate-200">Patch Diff</h4>
                    {detail.diffTruncated && (
                      <span className="text-[11px] text-amber-300">
                        대용량 Diff — 앞 64KB만 표시됩니다.
                      </span>
                    )}
                  </div>
                  {loading ? (
                    <div className="rounded border border-slate-800 bg-slate-900/50 p-4 text-center text-slate-500">
                      Diff 불러오는 중…
                    </div>
                  ) : (
                    <div className="max-h-96 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed">
                      {(detail.diff ?? '').split('\n').map((line, i) => {
                        let cls = 'text-slate-300';
                        if (line.startsWith('diff --git')) {
                          cls = 'mt-2 font-semibold text-sky-300';
                        } else if (line.startsWith('@@')) {
                          cls = 'text-cyan-400';
                        } else if (
                          line.startsWith('+') &&
                          !line.startsWith('+++')
                        ) {
                          cls = 'bg-emerald-500/10 text-emerald-300';
                        } else if (
                          line.startsWith('-') &&
                          !line.startsWith('---')
                        ) {
                          cls = 'bg-rose-500/10 text-rose-300';
                        } else if (
                          line.startsWith('---') ||
                          line.startsWith('+++') ||
                          line.startsWith('index ')
                        ) {
                          cls = 'text-slate-500';
                        }
                        return (
                          <div key={i} className={`whitespace-pre ${cls}`}>
                            {line || ' '}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
