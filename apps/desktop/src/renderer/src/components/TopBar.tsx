import React from 'react';
import type { RemoteCheckMode, ScanStats } from '@git-monitor/core';
import { formatClock, type StatusFilter } from '../utils/format.js';

interface TopBarProps {
  stats: ScanStats;
  remoteUpdatesCount: number;
  statusFilter: StatusFilter;
  onStatusFilterChange: (next: StatusFilter) => void;
  query: string;
  onQueryChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  scanning: boolean;
  showingCached?: boolean;
  checkingRemote: boolean;
  remoteMode: RemoteCheckMode;
  lastScannedAt?: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onRefresh: () => void;
  onRemoteCheckAll: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  stats,
  remoteUpdatesCount,
  statusFilter,
  onStatusFilterChange,
  query,
  onQueryChange,
  searchInputRef,
  scanning,
  showingCached = false,
  checkingRemote,
  remoteMode,
  lastScannedAt,
  sidebarOpen,
  onToggleSidebar,
  onRefresh,
  onRemoteCheckAll,
  onOpenSettings,
}: TopBarProps) {
  const pills: Array<{
    key: StatusFilter;
    label: string;
    count: number;
    activeClass: string;
    dotClass: string;
  }> = [
    {
      key: 'all',
      label: '전체',
      count: stats.totalRepositories,
      activeClass: 'bg-slate-700 text-white border-slate-500',
      dotClass: 'bg-slate-400',
    },
    {
      key: 'dirty',
      label: 'Dirty',
      count: stats.dirtyCount,
      activeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
      dotClass: 'bg-amber-400',
    },
    {
      key: 'unpushed',
      label: 'Unpushed',
      count: stats.unpushedCount,
      activeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/60',
      dotClass: 'bg-sky-400',
    },
    {
      key: 'behind',
      label: 'Behind/원격',
      count: Math.max(stats.behindCount, remoteUpdatesCount),
      activeClass: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/60',
      dotClass: 'bg-fuchsia-400',
    },
    {
      key: 'stashed',
      label: 'Stash',
      count: stats.stashedCount,
      activeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/60',
      dotClass: 'bg-indigo-400',
    },
    {
      key: 'conflicted',
      label: 'Conflict',
      count: stats.conflictedCount,
      activeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/60',
      dotClass: 'bg-rose-500',
    },
  ];

  return (
    <header className="app-drag flex h-13 shrink-0 items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/95 px-3 pl-20">
      <div className="app-no-drag flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarOpen ? '사이드바 접기' : '사이드바 펼치기'}
          className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-300 hover:border-slate-700 hover:text-white"
        >
          {sidebarOpen ? '◧' : '☰'}
        </button>

        <div className="flex items-center gap-1.5">
          {pills.map((p) => {
            const active = statusFilter === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() =>
                  onStatusFilterChange(active && p.key !== 'all' ? 'all' : p.key)
                }
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? p.activeClass
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${p.dotClass}`} />
                <span>{p.label}</span>
                <span className="font-mono text-[11px] opacity-85">
                  {p.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="app-no-drag flex shrink-0 items-center gap-2">
        <div className="relative">
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="검색: 프로젝트 · 브랜치 · 워크트리 · 태그 (⌘K)"
            className="w-64 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 pr-7 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/70 focus:ring-1 focus:ring-sky-500/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-white"
            >
              ✕
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={scanning}
          title="로컬 상태 새로고침 (⌘R)"
          className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-slate-700 hover:bg-slate-800 disabled:opacity-50"
        >
          {scanning ? (showingCached ? '갱신 중…' : '스캔 중…') : '새로고침'}
        </button>

        <button
          type="button"
          onClick={onRemoteCheckAll}
          disabled={checkingRemote || stats.totalRepositories === 0}
          title={`전체 원격 체크 (${remoteMode === 'ls-remote' ? '읽기 전용 ls-remote' : 'fetch'})`}
          className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-sky-300 hover:border-sky-700/70 hover:bg-sky-950/50 disabled:opacity-50"
        >
          {checkingRemote
            ? '원격 확인 중…'
            : remoteMode === 'fetch'
              ? '원격 Fetch'
              : '원격 체크'}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="설정 및 MCP 연동"
          className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-700 hover:text-white"
        >
          설정
        </button>

        <span
          className="hidden text-[11px] font-mono text-slate-500 xl:inline"
          title={
            showingCached
              ? '캐시된 마지막 스캔 시각 (백그라운드 갱신 중)'
              : '마지막 스캔 시각'
          }
        >
          {showingCached ? '캐시 · ' : ''}
          {formatClock(lastScannedAt)}
        </span>
      </div>
    </header>
  );
}
