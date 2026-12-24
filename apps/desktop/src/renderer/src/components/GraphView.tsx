import { useMemo, useState } from 'react';
import type {
  GraphCommitNode,
  GraphWorktreeRef,
  RepoGraphSummary,
  WorktreeTopologyEntry,
} from '@git-monitor/core';
import { formatRelativeTime, shortenPath } from '../utils/format.js';

interface GraphViewProps {
  graph: RepoGraphSummary | null;
  loading: boolean;
  activeWorktreeOnly: boolean;
  limit: number;
  onToggleActiveWorktreeOnly: (next: boolean) => void;
  onChangeLimit: (limit: number) => void;
  onSelectCommit: (commit: GraphCommitNode) => void;
  onSelectCommitOid?: (oid: string) => void;
  onOpenChangesTab?: () => void;
  onOpenFinder?: (p: string) => void;
  onOpenEditor?: (p: string) => void;
  onOpenTerminal?: (p: string) => void;
}

type GraphDisplayMode = 'commits' | 'worktrees';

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
const LANE_WIDTH = 14;
const LEFT_PAD = 12;

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length];
}

type RenderRow =
  | {
      kind: 'wip';
      id: string;
      wt: GraphWorktreeRef;
      parentOid: string;
      lane: number;
      parentLane: number;
    }
  | {
      kind: 'commit';
      id: string;
      commit: GraphCommitNode;
    };

function formatDirtyInline(wt: GraphWorktreeRef): string {
  const parts: string[] = [];
  if (wt.conflicted) parts.push(`!${wt.conflicted}`);
  if (wt.staged) parts.push(`+${wt.staged}`);
  if (wt.unstaged) parts.push(`~${wt.unstaged}`);
  if (wt.untracked) parts.push(`?${wt.untracked}`);
  return parts.length > 0 ? parts.join(' ') : 'dirty';
}

function WorktreeTopologyGraph({
  graph,
  onSelectCommitOid,
  onOpenChangesTab,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
}: {
  graph: RepoGraphSummary;
  onSelectCommitOid?: (oid: string) => void;
  onOpenChangesTab?: () => void;
  onOpenFinder?: (p: string) => void;
  onOpenEditor?: (p: string) => void;
  onOpenTerminal?: (p: string) => void;
}) {
  const topology = graph.topology;
  const worktrees = topology?.worktrees ?? [];

  if (worktrees.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-slate-500">
        워크트리 정보를 찾을 수 없습니다.
      </div>
    );
  }

  const mainWt = worktrees.find((w) => w.isMain) ?? worktrees[0];
  const linkedWts = worktrees.filter((w) => w.path !== mainWt.path);
  const allItems: WorktreeTopologyEntry[] = [mainWt, ...linkedWts];

  const CARD_HEIGHT = 94;
  const CARD_GAP = 12;
  const STEP = CARD_HEIGHT + CARD_GAP;
  const SVG_WIDTH = 86;
  const MAIN_X = 20;
  const LINKED_X = 62;
  const totalHeight = Math.max(
    CARD_HEIGHT,
    allItems.length * STEP - CARD_GAP,
  );

  // Assign distinct fork Y positions along the main trunk for linked worktrees
  const mainCenterY = CARD_HEIGHT / 2;

  return (
    <div className="flex-1 overflow-auto p-3">
      <div className="mb-3 flex items-center justify-between rounded-md border border-slate-800/90 bg-slate-900/50 px-2.5 py-1.5 text-[11px] text-slate-400">
        <span>
          워크트리 <strong className="font-mono text-slate-200">{worktrees.length}</strong>개
          {linkedWts.length > 0
            ? ` · 메인(${mainWt.branch ?? 'HEAD'}) 기준 분기점 요약`
            : ' · 단일 메인 워크트리'}
        </span>
        {worktrees.some((w) => w.dirty.isDirty) && (
          <span className="font-mono text-amber-300">
            WIP {worktrees.filter((w) => w.dirty.isDirty).length}개
          </span>
        )}
      </div>

      <div className="relative flex" style={{ minHeight: totalHeight }}>
        <svg
          width={SVG_WIDTH}
          height={totalHeight}
          className="shrink-0 overflow-visible"
        >
          {/* Main vertical trunk */}
          {allItems.length > 1 && (
            <line
              x1={MAIN_X}
              y1={mainCenterY}
              x2={MAIN_X}
              y2={(allItems.length - 1) * STEP + CARD_HEIGHT / 2}
              stroke="#38bdf8"
              strokeWidth={2.2}
              strokeOpacity={0.55}
            />
          )}

          {/* Main node */}
          <g>
            {mainWt.dirty.isDirty && (
              <circle
                cx={MAIN_X}
                cy={mainCenterY}
                r={10}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={1.6}
                strokeDasharray="3 2"
              />
            )}
            <circle
              cx={MAIN_X}
              cy={mainCenterY}
              r={6}
              fill="#38bdf8"
              stroke="#020617"
              strokeWidth={2}
            />
            <line
              x1={MAIN_X + 6}
              y1={mainCenterY}
              x2={SVG_WIDTH}
              y2={mainCenterY}
              stroke="#38bdf8"
              strokeWidth={1.6}
              strokeOpacity={0.6}
            />
          </g>

          {/* Linked worktree branches */}
          {linkedWts.map((wt, idx) => {
            const rowIdx = idx + 1;
            const y = rowIdx * STEP + CARD_HEIGHT / 2;
            const forkY = Math.max(mainCenterY + 18, y - 28);
            const color = wt.prunable || wt.missing
              ? '#fb7185'
              : wt.dirty.isDirty
                ? '#f59e0b'
                : laneColor(idx + 2);
            const d = `M ${MAIN_X} ${forkY} C ${MAIN_X} ${y}, ${LINKED_X - 20} ${y}, ${LINKED_X} ${y}`;

            return (
              <g key={wt.path}>
                {/* Merge-base fork marker on main trunk */}
                <circle
                  cx={MAIN_X}
                  cy={forkY}
                  r={3.5}
                  fill="#0f172a"
                  stroke="#38bdf8"
                  strokeWidth={1.6}
                />
                {/* Branch curve */}
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={2}
                  strokeOpacity={0.85}
                />
                {/* Linked node */}
                {wt.dirty.isDirty && (
                  <circle
                    cx={LINKED_X}
                    cy={y}
                    r={9.5}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={1.5}
                    strokeDasharray="3 2"
                  />
                )}
                <circle
                  cx={LINKED_X}
                  cy={y}
                  r={5.2}
                  fill={color}
                  stroke="#020617"
                  strokeWidth={1.8}
                />
                <line
                  x1={LINKED_X + 5}
                  y1={y}
                  x2={SVG_WIDTH}
                  y2={y}
                  stroke={color}
                  strokeWidth={1.4}
                  strokeOpacity={0.65}
                />
              </g>
            );
          })}
        </svg>

        <div className="min-w-0 flex-1 space-y-3">
          {allItems.map((wt) => (
            <div
              key={wt.path}
              style={{ height: CARD_HEIGHT }}
              className={`flex flex-col justify-between rounded-lg border px-3 py-2 text-xs transition ${
                wt.dirty.isDirty
                  ? 'border-amber-500/40 bg-amber-950/15'
                  : wt.isMain
                    ? 'border-sky-500/35 bg-sky-950/15'
                    : 'border-slate-800 bg-slate-900/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      wt.isMain
                        ? 'bg-sky-500/20 text-sky-200'
                        : 'bg-fuchsia-500/20 text-fuchsia-200'
                    }`}
                  >
                    {wt.isMain ? 'MAIN' : 'WT'}
                  </span>
                  <span className="truncate font-semibold text-slate-100">
                    {wt.name}
                  </span>
                  <span className="truncate rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                    {wt.detached
                      ? `detached@${wt.shortHeadOid ?? '?'}`
                      : wt.branch ?? '-'}
                  </span>
                </div>

                {wt.headOid && onSelectCommitOid && (
                  <button
                    type="button"
                    onClick={() => onSelectCommitOid(wt.headOid!)}
                    title="HEAD 커밋 상세 보기"
                    className="shrink-0 rounded border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:border-sky-500/60 hover:text-sky-200"
                  >
                    {wt.shortHeadOid}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                {!wt.isMain && (
                  <>
                    {wt.mergeBaseOid && (
                      <button
                        type="button"
                        onClick={() =>
                          wt.mergeBaseOid && onSelectCommitOid?.(wt.mergeBaseOid)
                        }
                        title={
                          wt.mergeBaseSubject
                            ? `공통 분기점: ${wt.mergeBaseSubject}`
                            : '공통 분기점 커밋 보기'
                        }
                        className="rounded bg-slate-800/90 px-1.5 py-0.5 text-slate-300 hover:bg-slate-700 hover:text-white"
                      >
                        base:{wt.mergeBaseShortOid}
                      </button>
                    )}
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                      main 대비 +{wt.aheadOfMain} / -{wt.behindMain}
                    </span>
                  </>
                )}

                {wt.ahead > 0 && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                    ↑{wt.ahead}
                  </span>
                )}
                {wt.behind > 0 && (
                  <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-300">
                    ↓{wt.behind}
                  </span>
                )}

                {wt.dirty.isDirty ? (
                  <button
                    type="button"
                    onClick={() => onOpenChangesTab?.()}
                    title="변경 파일 탭으로 이동"
                    className="inline-flex items-center gap-1 rounded border border-dashed border-amber-400/70 bg-amber-500/15 px-1.5 py-0.5 text-amber-200 hover:bg-amber-500/25"
                  >
                    <span>WIP</span>
                    <span>
                      +{wt.dirty.staged} ~{wt.dirty.unstaged} ?
                      {wt.dirty.untracked}
                      {wt.dirty.conflicted > 0 ? ` !${wt.dirty.conflicted}` : ''}
                    </span>
                  </button>
                ) : (
                  <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-400">
                    clean
                  </span>
                )}

                {wt.locked && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">
                    locked
                  </span>
                )}
                {(wt.prunable || wt.missing) && (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                    prunable
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span className="truncate font-mono" title={wt.path}>
                  {shortenPath(wt.path)}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {onOpenFinder && (
                    <button
                      type="button"
                      onClick={() => onOpenFinder(wt.path)}
                      className="rounded border border-slate-800 px-1.5 py-0.5 text-slate-400 hover:border-slate-700 hover:text-white"
                    >
                      Finder
                    </button>
                  )}
                  {onOpenEditor && (
                    <button
                      type="button"
                      onClick={() => onOpenEditor(wt.path)}
                      className="rounded border border-slate-800 px-1.5 py-0.5 text-slate-400 hover:border-slate-700 hover:text-white"
                    >
                      에디터
                    </button>
                  )}
                  {onOpenTerminal && (
                    <button
                      type="button"
                      onClick={() => onOpenTerminal(wt.path)}
                      className="rounded border border-slate-800 px-1.5 py-0.5 text-slate-400 hover:border-slate-700 hover:text-white"
                    >
                      터미널
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GraphView({
  graph,
  loading,
  activeWorktreeOnly,
  limit,
  onToggleActiveWorktreeOnly,
  onChangeLimit,
  onSelectCommit,
  onSelectCommitOid,
  onOpenChangesTab,
  onOpenFinder,
  onOpenEditor,
  onOpenTerminal,
}: GraphViewProps) {
  const [displayMode, setDisplayMode] = useState<GraphDisplayMode>('commits');

  const commitRows = useMemo((): RenderRow[] => {
    if (!graph) return [];
    const rows: RenderRow[] = [];
    for (const commit of graph.commits) {
      const dirtyWts = commit.worktrees.filter((w) => w.isDirty);
      for (const wt of dirtyWts) {
        rows.push({
          kind: 'wip',
          id: `wip:${wt.path}`,
          wt,
          parentOid: commit.oid,
          lane: commit.lane,
          parentLane: commit.lane,
        });
      }
      rows.push({
        kind: 'commit',
        id: commit.oid,
        commit,
      });
    }
    return rows;
  }, [graph]);

  const worktreeCount = graph?.topology?.worktrees.length ?? 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2 text-xs">
        <div className="inline-flex overflow-hidden rounded-md border border-slate-800 bg-slate-900 text-[11px]">
          <button
            type="button"
            onClick={() => setDisplayMode('commits')}
            className={`px-2 py-1 ${
              displayMode === 'commits'
                ? 'bg-slate-800 font-medium text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            커밋 그래프
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('worktrees')}
            className={`px-2 py-1 ${
              displayMode === 'worktrees'
                ? 'bg-slate-800 font-medium text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            워크트리 통합{worktreeCount > 1 ? ` (${worktreeCount})` : ''}
          </button>
        </div>

        {displayMode === 'commits' && (
          <div className="flex items-center gap-2.5">
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300 select-none">
              <input
                type="checkbox"
                checked={activeWorktreeOnly}
                onChange={(e) => onToggleActiveWorktreeOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 accent-sky-500"
              />
              <span>활성 워크트리만</span>
            </label>

            <div className="flex items-center gap-1">
              <span className="text-[11px] text-slate-500">커밋</span>
              <select
                value={limit}
                onChange={(e) => onChangeLimit(Number(e.target.value))}
                className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
              >
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
          커밋 그래프 불러오는 중…
        </div>
      ) : !graph ? (
        <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
          표시할 그래프가 없습니다.
        </div>
      ) : displayMode === 'worktrees' ? (
        <WorktreeTopologyGraph
          graph={graph}
          onSelectCommitOid={onSelectCommitOid}
          onOpenChangesTab={onOpenChangesTab}
          onOpenFinder={onOpenFinder}
          onOpenEditor={onOpenEditor}
          onOpenTerminal={onOpenTerminal}
        />
      ) : graph.commits.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
          표시할 커밋이 없습니다.
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-2">
          {(() => {
            const laneCount = Math.max(1, graph.maxLane + 1);
            const svgWidth = LEFT_PAD * 2 + laneCount * LANE_WIDTH;
            const totalHeight = commitRows.length * ROW_HEIGHT;
            const rowIndexByOid = new Map<string, number>();
            commitRows.forEach((row, idx) => {
              if (row.kind === 'commit') {
                rowIndexByOid.set(row.commit.oid, idx);
              }
            });

            return (
              <div className="relative flex" style={{ minHeight: totalHeight }}>
                <svg
                  width={svgWidth}
                  height={totalHeight}
                  className="shrink-0 overflow-visible"
                >
                  {/* Commit edges */}
                  {graph.edges.map((edge) => {
                    const fromIdx = rowIndexByOid.get(edge.fromOid);
                    const toIdx = rowIndexByOid.get(edge.toOid);
                    if (fromIdx === undefined || toIdx === undefined) {
                      return null;
                    }
                    const x1 = LEFT_PAD + edge.fromLane * LANE_WIDTH;
                    const y1 = fromIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const x2 = LEFT_PAD + edge.toLane * LANE_WIDTH;
                    const y2 = toIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const midY = (y1 + y2) / 2;
                    const d =
                      x1 === x2
                        ? `M ${x1} ${y1} L ${x2} ${y2}`
                        : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
                    const color = laneColor(
                      edge.isMergeEdge ? edge.toLane : edge.fromLane,
                    );
                    return (
                      <path
                        key={`${edge.fromOid}-${edge.toOid}`}
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth={edge.isMergeEdge ? 1.5 : 2}
                        strokeDasharray={edge.isMergeEdge ? '3 3' : undefined}
                        strokeOpacity={0.75}
                      />
                    );
                  })}

                  {/* WIP dashed edges */}
                  {commitRows.map((row, idx) => {
                    if (row.kind !== 'wip') return null;
                    const parentIdx = rowIndexByOid.get(row.parentOid);
                    if (parentIdx === undefined) return null;
                    const x = LEFT_PAD + row.lane * LANE_WIDTH;
                    const y1 = idx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const y2 = parentIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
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
                  {commitRows.map((row, idx) => {
                    if (row.kind === 'wip') {
                      const cx = LEFT_PAD + row.lane * LANE_WIDTH;
                      const cy = idx * ROW_HEIGHT + ROW_HEIGHT / 2;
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
                    const cy = idx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const color = laneColor(commit.lane);
                    const hasWorktree = commit.worktrees.length > 0;
                    const hasDirtyWt = commit.worktrees.some((w) => w.isDirty);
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
                        <circle
                          cx={cx}
                          cy={cy}
                          r={4.2}
                          fill={color}
                          stroke="#020617"
                          strokeWidth={1.5}
                        />
                      </g>
                    );
                  })}
                </svg>

                <div className="min-w-0 flex-1">
                  {commitRows.map((row) => {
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
                        className="flex cursor-pointer flex-col justify-center rounded px-1.5 transition hover:bg-slate-900/90 focus:bg-slate-900 focus:outline-none"
                      >
                        <div className="flex items-center gap-1.5 overflow-hidden">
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

                          {commit.tags.map((tag) => (
                            <span
                              key={`t-${tag}`}
                              className="shrink-0 rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                            >
                              #{tag}
                            </span>
                          ))}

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
            <div className="mt-2 text-center text-[11px] text-slate-500">
              최근 {graph.limit}개 커밋만 표시 중입니다.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
