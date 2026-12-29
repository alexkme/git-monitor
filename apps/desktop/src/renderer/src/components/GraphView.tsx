import { useEffect, useMemo, useState } from 'react';
import type {
  CondensedCommitSpan,
  GraphCommitNode,
  GraphEdge,
  GraphWorktreeRef,
  RepoGraphSummary,
  WorktreeInfo,
} from '@git-monitor/core';
import { formatRelativeTime } from '../utils/format.js';

interface GraphViewProps {
  graph: RepoGraphSummary | null;
  loading: boolean;
  activeWorktreeOnly: boolean;
  limit: number;
  worktrees?: WorktreeInfo[];
  selectedWorktreePath?: string | null;
  onSelectWorktreePath?: (wtPath: string | null) => void;
  onToggleActiveWorktreeOnly: (next: boolean) => void;
  onChangeLimit: (limit: number) => void;
  onSelectCommit: (commit: GraphCommitNode) => void;
  onSelectCommitOid?: (oid: string) => void;
  onOpenChangesTab?: () => void;
  onOpenFinder?: (p: string) => void;
  onOpenEditor?: (p: string) => void;
  onOpenTerminal?: (p: string) => void;
}

type GraphDisplayMode = 'condensed' | 'full';

const LANE_COLORS = [
  '#38bdf8', // sky-400
  '#f59e0b', // amber-500
  '#c084fc', // purple-400
  '#34d399', // emerald-400
  '#fb7185', // rose-400
  '#60a5fa', // blue-400
  '#a3e635', // lime-400
];

const ROW_HEIGHT = 40;
const LANE_WIDTH = 16;
const LEFT_PAD = 14;

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length];
}

function formatDirtyInline(wt: GraphWorktreeRef): string {
  const parts: string[] = [];
  if (wt.conflicted) parts.push(`!${wt.conflicted}`);
  if (wt.staged) parts.push(`+${wt.staged}`);
  if (wt.unstaged) parts.push(`~${wt.unstaged}`);
  if (wt.untracked) parts.push(`?${wt.untracked}`);
  return parts.length > 0 ? parts.join(' ') : 'dirty';
}

type RenderRow =
  | {
      kind: 'wip';
      id: string;
      wt: GraphWorktreeRef;
      parentOid: string;
      lane: number;
    }
  | {
      kind: 'commit';
      id: string;
      commit: GraphCommitNode;
      outgoingSpans?: CondensedCommitSpan[];
      isExpandedSpanCommit?: boolean;
      isExpandedMergeSpan?: boolean;
      isMerge?: boolean;
    };

export function GraphView({
  graph,
  loading,
  activeWorktreeOnly,
  limit,
  worktrees = [],
  selectedWorktreePath = null,
  onSelectWorktreePath,
  onToggleActiveWorktreeOnly,
  onChangeLimit,
  onSelectCommit,
  onOpenChangesTab,
}: GraphViewProps) {
  const [displayMode, setDisplayMode] = useState<GraphDisplayMode>('condensed');
  const [expandedSpans, setExpandedSpans] = useState<Set<string>>(new Set());

  // Reset expanded spans when switching repositories or worktree scope
  useEffect(() => {
    setExpandedSpans(new Set());
  }, [graph?.repoId, graph?.worktreePath]);

  const focusedWorktree = useMemo(
    () =>
      selectedWorktreePath
        ? (worktrees.find((w) => w.path === selectedWorktreePath) ?? null)
        : null,
    [selectedWorktreePath, worktrees],
  );

  const condensed = graph?.condensed ?? null;

  const toggleSpan = (spanId: string) => {
    setExpandedSpans((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });
  };

  const { rows, edges, maxLane } = useMemo(() => {
    if (!graph) {
      return { rows: [] as RenderRow[], edges: [] as GraphEdge[], maxLane: 0 };
    }

    if (displayMode === 'full' || !condensed) {
      const built: RenderRow[] = [];
      for (const commit of graph.commits) {
        for (const wt of commit.worktrees.filter((w) => w.isDirty)) {
          built.push({
            kind: 'wip',
            id: `wip:${wt.path}`,
            wt,
            parentOid: commit.oid,
            lane: commit.lane,
          });
        }
        built.push({
          kind: 'commit',
          id: commit.oid,
          commit,
          isMerge: commit.parents.length > 1,
        });
      }
      return { rows: built, edges: graph.edges, maxLane: graph.maxLane };
    }

    // Condensed mode: attach collapsible spans inline to their parent anchor commit
    const spansByFrom = new Map<string, CondensedCommitSpan[]>();
    for (const span of condensed.spans) {
      const list = spansByFrom.get(span.fromOid);
      if (list) list.push(span);
      else spansByFrom.set(span.fromOid, [span]);
    }

    const built: RenderRow[] = [];
    for (const commit of condensed.commits) {
      for (const wt of commit.worktrees.filter((w) => w.isDirty)) {
        built.push({
          kind: 'wip',
          id: `wip:${wt.path}`,
          wt,
          parentOid: commit.oid,
          lane: commit.lane,
        });
      }

      const outgoingSpans = spansByFrom.get(commit.oid);
      built.push({
        kind: 'commit',
        id: commit.oid,
        commit,
        outgoingSpans,
        isMerge: commit.parents.length > 1,
      });

      if (outgoingSpans) {
        for (const span of outgoingSpans) {
          if (expandedSpans.has(span.id)) {
            for (const hiddenCommit of span.commits) {
              built.push({
                kind: 'commit',
                id: hiddenCommit.oid,
                commit: hiddenCommit,
                isExpandedSpanCommit: true,
                isExpandedMergeSpan: Boolean(span.isMergeEdge),
              });
            }
          }
        }
      }
    }

    return {
      rows: built,
      edges: condensed.edges,
      maxLane: condensed.maxLane,
    };
  }, [condensed, displayMode, expandedSpans, graph]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-slate-800 bg-slate-900 text-[11px]">
            <button
              type="button"
              onClick={() => setDisplayMode('condensed')}
              title="분기·병합·브랜치·워크트리·태그 핵심 노드만 남기고 직선 커밋은 (+N)으로 압축"
              className={`px-2 py-1 ${
                displayMode === 'condensed'
                  ? 'bg-slate-800 font-medium text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              함축
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('full')}
              title="최근 커밋 전체 표시"
              className={`px-2 py-1 ${
                displayMode === 'full'
                  ? 'bg-slate-800 font-medium text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              전체
            </button>
          </div>

          {displayMode === 'condensed' && condensed && (
            <span className="font-mono text-[10px] text-slate-500">
              핵심 {condensed.anchorCount}
              {condensed.hiddenCommitCount > 0
                ? ` · 압축 ${condensed.hiddenCommitCount}`
                : ''}
            </span>
          )}

          {displayMode === 'condensed' && expandedSpans.size > 0 && (
            <button
              type="button"
              onClick={() => setExpandedSpans(new Set())}
              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-white"
            >
              모두 접기
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {worktrees.length > 0 && onSelectWorktreePath && (
            <div className="flex items-center gap-1">
              <select
                value={selectedWorktreePath ?? ''}
                onChange={(e) =>
                  onSelectWorktreePath(e.target.value ? e.target.value : null)
                }
                title="특정 워크트리 전용 그래프로 전환"
                className={`max-w-[160px] truncate rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                  selectedWorktreePath
                    ? 'border-sky-500/60 bg-sky-950/50 text-sky-200'
                    : 'border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                <option value="">전체 저장소</option>
                {worktrees.map((wt) => (
                  <option key={wt.path} value={wt.path}>
                    {wt.isMain ? 'MAIN' : 'WT'}: {wt.name}
                    {wt.branch ? ` (${wt.branch})` : ''}
                  </option>
                ))}
              </select>
              {selectedWorktreePath && (
                <button
                  type="button"
                  onClick={() => onSelectWorktreePath(null)}
                  title="워크트리 포커스 해제 (전체 그래프 보기)"
                  className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/30"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {!selectedWorktreePath && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300 select-none">
              <input
                type="checkbox"
                checked={activeWorktreeOnly}
                onChange={(e) => onToggleActiveWorktreeOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 accent-sky-500"
              />
              <span>활성 워크트리만</span>
            </label>
          )}

          <div className="flex items-center gap-1">
            <span className="text-[11px] text-slate-500">범위</span>
            <select
              value={limit}
              onChange={(e) => onChangeLimit(Number(e.target.value))}
              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
            >
              {[50, 100, 200, 500, 1000, 2000]
                .concat(
                  [50, 100, 200, 500, 1000, 2000].includes(limit) ? [] : [limit],
                )
                .sort((a, b) => a - b)
                .map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </div>

      {focusedWorktree && onSelectWorktreePath && (
        <div className="flex items-center justify-between gap-2 border-b border-sky-500/25 bg-sky-950/30 px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 font-mono">
            <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
              {focusedWorktree.isMain ? 'MAIN' : 'WT'}
            </span>
            <span className="truncate font-semibold text-sky-100">
              {focusedWorktree.name}
            </span>
            <span className="truncate text-sky-300/80">
              {focusedWorktree.detached
                ? `detached@${focusedWorktree.headOid?.slice(0, 7) ?? '?'}`
                : focusedWorktree.branch ?? ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectWorktreePath(null)}
            className="shrink-0 rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/25"
          >
            전체 그래프
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
          커밋 그래프 불러오는 중…
        </div>
      ) : !graph || graph.commits.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
          표시할 커밋이 없습니다.
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-2">
          {(() => {
            const laneCount = Math.max(1, maxLane + 1);
            const svgWidth = LEFT_PAD * 2 + laneCount * LANE_WIDTH;
            const totalHeight = rows.length * ROW_HEIGHT;
            const yByOid = new Map<string, number>();
            rows.forEach((row, idx) => {
              if (row.kind === 'commit') {
                yByOid.set(row.commit.oid, idx * ROW_HEIGHT + ROW_HEIGHT / 2);
              }
            });

            return (
              <div className="relative flex" style={{ minHeight: totalHeight }}>
                <svg
                  width={svgWidth}
                  height={totalHeight}
                  className="shrink-0 overflow-visible"
                >
                  {/* Commit & condensed edges */}
                  {edges.map((edge, edgeIdx) => {
                    const y1 = yByOid.get(edge.fromOid);
                    const y2 = yByOid.get(edge.toOid);
                    if (y1 === undefined || y2 === undefined) {
                      return null;
                    }
                    const x1 = LEFT_PAD + edge.fromLane * LANE_WIDTH;
                    const x2 = LEFT_PAD + edge.toLane * LANE_WIDTH;
                    const midY = (y1 + y2) / 2;
                    const isSameLaneMergeArc = edge.isMergeEdge && x1 === x2;
                    const arcX = x1 + LANE_WIDTH * 0.75;
                    const d = isSameLaneMergeArc
                      ? `M ${x1} ${y1} C ${arcX} ${y1 + (y2 - y1) * 0.25}, ${arcX} ${y1 + (y2 - y1) * 0.75}, ${x2} ${y2}`
                      : x1 === x2
                        ? `M ${x1} ${y1} L ${x2} ${y2}`
                        : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
                    const color = isSameLaneMergeArc
                      ? '#c084fc'
                      : laneColor(
                          edge.isMergeEdge ? edge.toLane : edge.fromLane,
                        );
                    const isCondensed =
                      (edge.collapsedCount ?? 0) > 0 &&
                      edge.spanId &&
                      !expandedSpans.has(edge.spanId);

                    return (
                      <path
                        key={`${edge.fromOid}-${edge.toOid}-${edge.isMergeEdge ? 'm' : 'p'}-${edgeIdx}`}
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={edge.isMergeEdge ? 1.5 : 2}
                        strokeDasharray={
                          edge.isMergeEdge
                            ? '3 3'
                            : isCondensed
                              ? '4 3'
                              : undefined
                        }
                        strokeOpacity={0.85}
                      />
                    );
                  })}

                  {/* WIP dashed edges */}
                  {rows.map((row, idx) => {
                    if (row.kind !== 'wip') return null;
                    const y2 = yByOid.get(row.parentOid);
                    if (y2 === undefined) return null;
                    const x = LEFT_PAD + row.lane * LANE_WIDTH;
                    const y1 = idx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    return (
                      <line
                        key={`edge-${row.id}`}
                        x1={x}
                        y1={y1}
                        x2={x}
                        y2={y2}
                        stroke="#f59e0b"
                        strokeWidth={2}
                        strokeDasharray="3 3"
                        strokeOpacity={0.9}
                      />
                    );
                  })}

                  {/* Nodes */}
                  {rows.map((row, idx) => {
                    const cy = idx * ROW_HEIGHT + ROW_HEIGHT / 2;

                    if (row.kind === 'wip') {
                      const cx = LEFT_PAD + row.lane * LANE_WIDTH;
                      return (
                        <g key={row.id}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={6.5}
                            fill="#451a03"
                            stroke="#f59e0b"
                            strokeWidth={1.8}
                            strokeDasharray="2.5 2"
                          />
                          <circle cx={cx} cy={cy} r={2.2} fill="#fbbf24" />
                        </g>
                      );
                    }

                    const commit = row.commit;
                    const cx = LEFT_PAD + commit.lane * LANE_WIDTH;
                    const color = laneColor(commit.lane);
                    const hasWorktree = commit.worktrees.length > 0;
                    const hasDirtyWt = commit.worktrees.some((w) => w.isDirty);

                    if (row.isExpandedSpanCommit) {
                      return (
                        <circle
                          key={commit.oid}
                          cx={cx}
                          cy={cy}
                          r={3.2}
                          fill="#0f172a"
                          stroke={color}
                          strokeWidth={1.6}
                        />
                      );
                    }

                    return (
                      <g key={commit.oid}>
                        {hasWorktree && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={7.5}
                            fill="none"
                            stroke={hasDirtyWt ? '#f59e0b' : '#e879f9'}
                            strokeWidth={1.6}
                          />
                        )}
                        {row.isMerge ? (
                          <rect
                            x={cx - 4}
                            y={cy - 4}
                            width={8}
                            height={8}
                            rx={1.5}
                            transform={`rotate(45 ${cx} ${cy})`}
                            fill={color}
                            stroke="#020617"
                            strokeWidth={1.4}
                          />
                        ) : (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={4.3}
                            fill={color}
                            stroke="#020617"
                            strokeWidth={1.5}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>

                <div className="min-w-0 flex-1">
                  {rows.map((row) => {
                    if (row.kind === 'wip') {
                      return (
                        <div
                          key={row.id}
                          role="button"
                          tabIndex={0}
                          title={`미커밋 작업 (${row.wt.path}) — 클릭하여 변경 파일 보기`}
                          onClick={() => onOpenChangesTab?.()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onOpenChangesTab?.();
                            }
                          }}
                          style={{ height: ROW_HEIGHT }}
                          className="flex cursor-pointer flex-col justify-center rounded px-1.5 transition hover:bg-amber-950/30 focus:bg-amber-950/40 focus:outline-none"
                        >
                          <div className="flex items-center gap-1.5 overflow-hidden">
                            <span className="shrink-0 rounded border border-dashed border-amber-400/70 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                              WIP
                            </span>
                            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                              WT:{row.wt.name}
                            </span>
                            <span className="truncate font-mono text-[11px] text-amber-300/90">
                              {formatDirtyInline(row.wt)}
                            </span>
                          </div>
                          <div className="truncate text-[10px] text-amber-400/70">
                            미커밋 변경 사항 (클릭하여 변경 파일 확인)
                          </div>
                        </div>
                      );
                    }

                    const commit = row.commit;
                    const visibleTags = commit.tags.slice(0, 2);
                    const hiddenTagCount = commit.tags.length - visibleTags.length;

                    return (
                      <div
                        key={commit.oid}
                        role="button"
                        tabIndex={0}
                        title="클릭하여 커밋 상세·변경 파일 보기"
                        onClick={() => onSelectCommit(commit)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectCommit(commit);
                          }
                        }}
                        style={{ height: ROW_HEIGHT }}
                        className={`flex cursor-pointer flex-col justify-center rounded px-1.5 transition hover:bg-slate-900/90 focus:bg-slate-900 focus:outline-none ${
                          row.isExpandedMergeSpan
                            ? 'border-l border-fuchsia-500/40 pl-2.5 opacity-85'
                            : row.isExpandedSpanCommit
                              ? 'opacity-80'
                              : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 overflow-hidden">
                          {row.isExpandedMergeSpan && (
                            <span
                              title="병합된 가지(2번 부모) 커밋"
                              className="shrink-0 font-mono text-[10px] text-fuchsia-400"
                            >
                              ↱
                            </span>
                          )}
                          {row.outgoingSpans?.map((span) => {
                            const isExpanded = expandedSpans.has(span.id);
                            const isMergeBranch = Boolean(span.isMergeEdge);
                            const hasMultipleSpans =
                              (row.outgoingSpans?.length ?? 0) > 1;
                            const branchPrefix = isMergeBranch
                              ? '병합된 가지(2번 부모) '
                              : hasMultipleSpans
                                ? '본선(1번 부모) '
                                : '';
                            return (
                              <button
                                key={span.id}
                                type="button"
                                title={
                                  isExpanded
                                    ? `${branchPrefix}${span.commits.length}개 커밋 접기`
                                    : `${branchPrefix}${span.commits.length}개 커밋 펼치기`
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSpan(span.id);
                                }}
                                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                                  isMergeBranch
                                    ? isExpanded
                                      ? 'border-fuchsia-400/70 bg-fuchsia-500/25 text-fuchsia-100 hover:bg-fuchsia-500/35'
                                      : 'border-dashed border-fuchsia-500/60 bg-fuchsia-950/35 text-fuchsia-200 hover:border-fuchsia-400 hover:bg-fuchsia-950/60'
                                    : isExpanded
                                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
                                      : 'border-dashed border-slate-600 bg-slate-900 text-slate-300 hover:border-sky-500/70 hover:bg-slate-800 hover:text-sky-200'
                                }`}
                              >
                                {isMergeBranch ? '↱' : ''}
                                {isExpanded
                                  ? `−${span.commits.length}`
                                  : `+${span.commits.length}`}
                              </button>
                            );
                          })}

                          <span className="shrink-0 font-mono text-[10px] text-amber-300/90">
                            {commit.shortOid}
                          </span>

                          {commit.worktrees.map((wt) => (
                            <span
                              key={wt.path}
                              title={`Worktree: ${wt.path}`}
                              className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                wt.isDirty
                                  ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                                  : 'bg-fuchsia-500/20 text-fuchsia-200 ring-1 ring-fuchsia-400/40'
                              }`}
                            >
                              <span>WT:{wt.name}</span>
                              {wt.isDirty && (
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                              )}
                            </span>
                          ))}

                          {commit.localBranches.map((br) => (
                            <span
                              key={`l-${br}`}
                              className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300"
                            >
                              {br}
                            </span>
                          ))}

                          {commit.remoteBranches.slice(0, 2).map((rbr) => (
                            <span
                              key={`r-${rbr}`}
                              className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300"
                            >
                              {rbr}
                            </span>
                          ))}

                          {visibleTags.map((tag) => (
                            <span
                              key={`t-${tag}`}
                              title={`#${tag}`}
                              className="max-w-[140px] shrink-0 truncate rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                            >
                              #{tag}
                            </span>
                          ))}

                          {hiddenTagCount > 0 && (
                            <span
                              title={commit.tags.map((t) => `#${t}`).join('\n')}
                              className="shrink-0 rounded bg-cyan-500/10 px-1 py-0.5 font-mono text-[10px] text-cyan-300/80"
                            >
                              +{hiddenTagCount}
                            </span>
                          )}

                          <span className="truncate text-xs text-slate-200">
                            {commit.subject}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[10px] text-slate-500">
                          <span className="truncate">{commit.authorName}</span>
                          <span>·</span>
                          <span className="shrink-0">
                            {formatRelativeTime(commit.authorDate)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {graph.truncated && (
            <div className="mt-3 flex items-center justify-center gap-2.5 pb-2 text-[11px] text-slate-500">
              <span>최근 {graph.limit}개 커밋 기준으로 표시 중</span>
              {graph.limit < 2000 && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeLimit(Math.min(2000, graph.limit + 200))
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-sky-300 transition hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-200"
                >
                  + {Math.min(200, 2000 - graph.limit)}개 더 불러오기
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
