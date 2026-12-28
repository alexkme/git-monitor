import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GitMonitorConfig,
  RemoteCheckResult,
  RepoGraphSummary,
  RepositorySummary,
} from '@git-monitor/core';
import { CommitDetailModal } from './components/CommitDetailModal.js';
import { Inspector } from './components/Inspector.js';
import { RepoList, type RepoViewMode } from './components/RepoList.js';
import { SettingsModal } from './components/SettingsModal.js';
import { Sidebar } from './components/Sidebar.js';
import { TopBar } from './components/TopBar.js';
import {
  computeClientStats,
  filterAndSortRepos,
  type SmartView,
  type SortKey,
  type StatusFilter,
} from './utils/format.js';

export function App() {
  const [config, setConfig] = useState<GitMonitorConfig | null>(null);
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [lastScannedAt, setLastScannedAt] = useState<string | undefined>();
  const [showingCached, setShowingCached] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [checkingAllRemotes, setCheckingAllRemotes] = useState(false);
  const [checkingSingleRemote, setCheckingSingleRemote] = useState(false);
  const [remoteChecks, setRemoteChecks] = useState<
    Record<string, RemoteCheckResult>
  >({});

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedRootId, setSelectedRootId] = useState<string | null>(null);
  const [smartView, setSmartView] = useState<SmartView>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('attention');
  const [viewMode, setViewMode] = useState<RepoViewMode>('table');

  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [selectedWorktreePath, setSelectedWorktreePath] = useState<
    string | null
  >(null);
  const [selectedDetail, setSelectedDetail] = useState<RepositorySummary | null>(
    null,
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const [graph, setGraph] = useState<RepoGraphSummary | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphActiveWorktreeOnly, setGraphActiveWorktreeOnly] = useState(false);
  const [graphLimit, setGraphLimit] = useState(200);
  const [selectedCommitOid, setSelectedCommitOid] = useState<string | null>(
    null,
  );

  const DEFAULT_INSPECTOR_WIDTH = 480;
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('gmon.inspectorWidth'));
      if (Number.isFinite(saved) && saved >= 320 && saved <= 1200) {
        return saved;
      }
    } catch {
      // ignore
    }
    return DEFAULT_INSPECTOR_WIDTH;
  });
  const [resizingInspector, setResizingInspector] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    undoPath?: string;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const detailCacheRef = useRef<Map<string, RepositorySummary>>(new Map());
  const graphCacheRef = useRef<Map<string, RepoGraphSummary>>(new Map());
  const selectionRequestIdRef = useRef(0);

  const graphCacheKey = (
    repoId: string,
    limit: number,
    activeWorktreeOnly: boolean,
    worktreePath?: string | null,
  ) =>
    `${repoId}:${limit}:${worktreePath ? `wt:${worktreePath}` : activeWorktreeOnly ? 'active-wt' : 'all'}`;

  const invalidateRepoMemoryCache = useCallback((repoId: string) => {
    detailCacheRef.current.delete(repoId);
    for (const key of graphCacheRef.current.keys()) {
      if (key.startsWith(`${repoId}:`)) {
        graphCacheRef.current.delete(key);
      }
    }
  }, []);

  const showToast = useCallback((message: string, undoPath?: string) => {
    setToast({ message, undoPath });
    setTimeout(
      () => {
        setToast((prev) => (prev?.message === message ? null : prev));
      },
      undoPath ? 5000 : 2400,
    );
  }, []);

  const runFullScan = useCallback(async () => {
    setScanning(true);
    try {
      const [cfg, res] = await Promise.all([
        window.gitMonitor.getConfig(),
        window.gitMonitor.scanAll(),
      ]);
      detailCacheRef.current.clear();
      graphCacheRef.current.clear();
      setConfig(cfg);
      setRepositories(res.repositories);
      setLastScannedAt(res.scannedAt);
      setShowingCached(false);
    } catch (err) {
      showToast(
        `스캔 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setScanning(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [cfg, cached] = await Promise.all([
          window.gitMonitor.getConfig(),
          window.gitMonitor.getCachedState(),
        ]);
        if (!active) return;
        setConfig(cfg);
        if (cfg.defaultGraphLimit) {
          setGraphLimit(cfg.defaultGraphLimit);
        }
        if (cached && cached.repositories.length > 0) {
          setRepositories(cached.repositories);
          setLastScannedAt(cached.scannedAt ?? cached.savedAt);
          if (cached.remoteChecks) {
            setRemoteChecks(cached.remoteChecks);
          }
          setShowingCached(true);
        }
      } catch {
        // Fallback directly to live scan
      }
      if (active) {
        void runFullScan();
      }
    })();
    return () => {
      active = false;
    };
  }, [runFullScan]);

  // Listen for incremental .git watcher updates and tray refresh events
  useEffect(() => {
    const offRepo = window.gitMonitor.onRepoUpdated((updated) => {
      invalidateRepoMemoryCache(updated.id);
      setRepositories((prev) => {
        const idx = prev.findIndex((r) => r.id === updated.id);
        const next =
          idx === -1
            ? [updated, ...prev]
            : prev.map((r) => (r.id === updated.id ? updated : r));
        void window.gitMonitor.updateTrayStats(computeClientStats(next));
        return next;
      });
      setLastScannedAt(updated.scannedAt);
      setShowingCached(false);
    });
    const offRefresh = window.gitMonitor.onRefreshRequested(() => {
      void runFullScan();
    });
    return () => {
      offRepo();
      offRefresh();
    };
  }, [invalidateRepoMemoryCache, runFullScan]);

  // Keyboard shortcuts: Cmd+K search, Cmd+R refresh, Escape close inspector/modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void runFullScan();
      } else if (e.key === 'Escape') {
        if (selectedCommitOid) setSelectedCommitOid(null);
        else if (settingsOpen) setSettingsOpen(false);
        else if (selectedRepoId) setSelectedRepoId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runFullScan, selectedCommitOid, settingsOpen, selectedRepoId]);

  // Drag-resize inspector panel
  useEffect(() => {
    if (!resizingInspector) return;
    const onMouseMove = (e: MouseEvent) => {
      const minInspector = 320;
      const minMainList = 320;
      const sidebarW = sidebarOpen ? 240 : 0;
      const maxInspector = Math.max(
        minInspector,
        window.innerWidth - sidebarW - minMainList,
      );
      const nextWidth = Math.min(
        maxInspector,
        Math.max(minInspector, window.innerWidth - e.clientX),
      );
      setInspectorWidth(nextWidth);
    };
    const onMouseUp = () => {
      setResizingInspector(false);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [resizingInspector, sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('gmon.inspectorWidth', String(inspectorWidth));
    } catch {
      // ignore
    }
  }, [inspectorWidth]);

  const selectedRepo = useMemo(
    () => repositories.find((r) => r.id === selectedRepoId) ?? null,
    [repositories, selectedRepoId],
  );

  const loadSelectedRepoData = useCallback(
    async (
      repo: RepositorySummary,
      opts?: {
        activeWorktreeOnly?: boolean;
        limit?: number;
        worktreePath?: string | null;
        force?: boolean;
      },
    ) => {
      const limit = opts?.limit ?? graphLimit;
      const activeWorktreeOnly =
        opts?.activeWorktreeOnly ?? graphActiveWorktreeOnly;
      const worktreePath =
        opts && 'worktreePath' in opts
          ? opts.worktreePath
          : selectedWorktreePath;
      const gKey = graphCacheKey(
        repo.id,
        limit,
        activeWorktreeOnly,
        worktreePath,
      );
      const cachedDetail = !opts?.force
        ? detailCacheRef.current.get(repo.id)
        : undefined;
      const cachedGraph = !opts?.force
        ? graphCacheRef.current.get(gKey)
        : undefined;

      if (cachedDetail) setSelectedDetail(cachedDetail);
      if (cachedGraph) setGraph(cachedGraph);

      const reqId = ++selectionRequestIdRef.current;
      setDetailLoading(!cachedDetail);
      setGraphLoading(!cachedGraph);

      try {
        const [detailRes, graphRes] = await Promise.all([
          cachedDetail
            ? Promise.resolve(cachedDetail)
            : window.gitMonitor.getRepoDetail(repo.mainPath, true),
          window.gitMonitor.getRepoGraph(repo.mainPath, {
            limit,
            activeWorktreeOnly,
            ...(worktreePath ? { worktreePath } : {}),
          }),
        ]);
        detailCacheRef.current.set(repo.id, detailRes);
        graphCacheRef.current.set(gKey, graphRes);
        if (selectionRequestIdRef.current !== reqId) return;
        setSelectedDetail(detailRes);
        setGraph(graphRes);
      } catch (err) {
        if (selectionRequestIdRef.current !== reqId) return;
        showToast(
          `상세 조회 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        if (selectionRequestIdRef.current === reqId) {
          setDetailLoading(false);
          setGraphLoading(false);
        }
      }
    },
    [graphActiveWorktreeOnly, graphLimit, selectedWorktreePath, showToast],
  );

  useEffect(() => {
    setSelectedCommitOid(null);
    if (!selectedRepo) {
      selectionRequestIdRef.current += 1;
      setSelectedDetail(null);
      setGraph(null);
      return;
    }
    void loadSelectedRepoData(selectedRepo, {
      worktreePath: selectedWorktreePath,
    });
  }, [selectedRepo?.id, selectedWorktreePath]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectRepo = useCallback((repo: RepositorySummary) => {
    setSelectedRepoId(repo.id);
    setSelectedWorktreePath(null);
  }, []);

  const handleSelectWorktree = useCallback(
    (repo: RepositorySummary, worktreePath: string) => {
      setSelectedRepoId(repo.id);
      setSelectedWorktreePath(worktreePath);
    },
    [],
  );

  const handleToggleGraphWorktreeOnly = async (next: boolean) => {
    setGraphActiveWorktreeOnly(next);
    if (!selectedRepo) return;
    const gKey = graphCacheKey(
      selectedRepo.id,
      graphLimit,
      next,
      selectedWorktreePath,
    );
    const cachedGraph = graphCacheRef.current.get(gKey);
    if (cachedGraph) {
      setGraph(cachedGraph);
    } else {
      setGraphLoading(true);
    }
    try {
      const g = await window.gitMonitor.getRepoGraph(selectedRepo.mainPath, {
        limit: graphLimit,
        activeWorktreeOnly: next,
        ...(selectedWorktreePath ? { worktreePath: selectedWorktreePath } : {}),
      });
      graphCacheRef.current.set(gKey, g);
      setGraph(g);
    } finally {
      setGraphLoading(false);
    }
  };

  const handleChangeGraphLimit = async (nextLimit: number) => {
    setGraphLimit(nextLimit);
    if (!selectedRepo) return;
    const gKey = graphCacheKey(
      selectedRepo.id,
      nextLimit,
      graphActiveWorktreeOnly,
      selectedWorktreePath,
    );
    const cachedGraph = graphCacheRef.current.get(gKey);
    if (cachedGraph) {
      setGraph(cachedGraph);
    } else {
      setGraphLoading(true);
    }
    try {
      const g = await window.gitMonitor.getRepoGraph(selectedRepo.mainPath, {
        limit: nextLimit,
        activeWorktreeOnly: graphActiveWorktreeOnly,
        ...(selectedWorktreePath ? { worktreePath: selectedWorktreePath } : {}),
      });
      graphCacheRef.current.set(gKey, g);
      setGraph(g);
    } finally {
      setGraphLoading(false);
    }
  };

  const handleAddRoot = async () => {
    const res = await window.gitMonitor.pickAndAddRoot();
    if (res.canceled) return;
    if (res.config) setConfig(res.config);
    showToast(`감시 폴더 추가됨: ${res.root?.label ?? ''}`);
    await runFullScan();
  };

  const handleRemoveRoot = async (rootId: string) => {
    const res = await window.gitMonitor.removeRoot(rootId);
    setConfig(res.config);
    if (selectedRootId === rootId) setSelectedRootId(null);
    showToast('감시 폴더가 제거되었습니다.');
    await runFullScan();
  };

  const handleExcludeRepo = async (repo: RepositorySummary) => {
    const res = await window.gitMonitor.addExcludedPath(repo.mainPath);
    setConfig(res.config);
    setRepositories((prev) => {
      const next = prev.filter((r) => r.id !== repo.id);
      void window.gitMonitor.updateTrayStats(computeClientStats(next));
      return next;
    });
    if (selectedRepoId === repo.id) {
      setSelectedRepoId(null);
    }
    showToast(`제외됨: ${repo.name}`, res.path);
  };

  const handlePickExcludedPath = async () => {
    const res = await window.gitMonitor.pickAndAddExcludedPath();
    if (res.canceled) return;
    if (res.config) setConfig(res.config);
    showToast('제외 경로가 추가되었습니다.');
    await runFullScan();
  };

  const handleRemoveExcludedPath = async (targetPath: string) => {
    const res = await window.gitMonitor.removeExcludedPath(targetPath);
    setConfig(res.config);
    setToast(null);
    showToast('제외 경로가 복원되었습니다.');
    await runFullScan();
  };

  const handleRemoteCheckAll = async () => {
    setCheckingAllRemotes(true);
    try {
      const results = await window.gitMonitor.checkAllRemotes(
        config?.remoteCheckMode,
      );
      const map: Record<string, RemoteCheckResult> = {};
      for (const item of results) {
        map[item.repoId] = item;
      }
      setRemoteChecks((prev) => ({ ...prev, ...map }));
      if (config?.remoteCheckMode === 'fetch') {
        setRepositories((prev) =>
          prev.map((r) => map[r.id]?.updatedSummary ?? r),
        );
      }
      const updatedCount = results.filter((r) => r.hasRemoteUpdates).length;
      showToast(
        updatedCount > 0
          ? `원격 체크 완료: ${updatedCount}개 저장소에서 원격 변경 감지`
          : '원격 체크 완료: 모든 저장소가 최신 상태입니다.',
      );
    } catch (err) {
      showToast(
        `원격 체크 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setCheckingAllRemotes(false);
    }
  };

  const handleCheckSingleRemote = async () => {
    if (!selectedRepo) return;
    setCheckingSingleRemote(true);
    try {
      const res = await window.gitMonitor.checkRemote(
        selectedRepo.mainPath,
        config?.remoteCheckMode,
      );
      setRemoteChecks((prev) => ({ ...prev, [res.repoId]: res }));
      if (res.updatedSummary) {
        const updated = res.updatedSummary;
        setRepositories((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r)),
        );
        setSelectedDetail(updated);
      }
    } catch (err) {
      showToast(
        `원격 체크 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setCheckingSingleRemote(false);
    }
  };

  const stats = useMemo(() => computeClientStats(repositories), [repositories]);
  const remoteUpdatesCount = useMemo(
    () => Object.values(remoteChecks).filter((r) => r.hasRemoteUpdates).length,
    [remoteChecks],
  );

  const visibleRepos = useMemo(
    () =>
      filterAndSortRepos(repositories, {
        selectedRootId,
        smartView,
        statusFilter,
        query,
        sortKey,
        remoteChecks,
      }),
    [
      repositories,
      selectedRootId,
      smartView,
      statusFilter,
      query,
      sortKey,
      remoteChecks,
    ],
  );

  const handleCopyText = async (text: string) => {
    await window.gitMonitor.copyText(text);
    showToast('클립보드에 복사되었습니다.');
  };

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <TopBar
        stats={stats}
        remoteUpdatesCount={remoteUpdatesCount}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        query={query}
        onQueryChange={setQuery}
        searchInputRef={searchInputRef}
        scanning={scanning}
        showingCached={showingCached}
        checkingRemote={checkingAllRemotes}
        remoteMode={config?.remoteCheckMode ?? 'ls-remote'}
        lastScannedAt={lastScannedAt}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onRefresh={() => void runFullScan()}
        onRemoteCheckAll={() => void handleRemoteCheckAll()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <Sidebar
            roots={config?.roots ?? []}
            repositories={repositories}
            stats={stats}
            selectedRootId={selectedRootId}
            smartView={smartView}
            onSelectRoot={setSelectedRootId}
            onSelectSmartView={setSmartView}
            onAddRoot={() => void handleAddRoot()}
            onRemoveRoot={(id) => void handleRemoveRoot(id)}
          />
        )}

        <RepoList
          repos={visibleRepos}
          totalCount={repositories.length}
          selectedRepoId={selectedRepoId}
          selectedWorktreePath={selectedWorktreePath}
          sortKey={sortKey}
          viewMode={viewMode}
          remoteChecks={remoteChecks}
          onSortChange={setSortKey}
          onViewModeChange={setViewMode}
          onSelectRepo={handleSelectRepo}
          onSelectWorktree={handleSelectWorktree}
          onOpenFinder={(p) => void window.gitMonitor.openInFinder(p)}
          onOpenEditor={(p) => void window.gitMonitor.openInEditor(p)}
          onOpenTerminal={(p) => void window.gitMonitor.openInTerminal(p)}
          onExcludeRepo={(repo) => void handleExcludeRepo(repo)}
          onAddRoot={() => void handleAddRoot()}
          hasRoots={(config?.roots.length ?? 0) > 0}
        />

        {selectedRepo && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              title="드래그하여 패널 크기 조절 (더블클릭 시 기본 너비로 복원)"
              onMouseDown={() => setResizingInspector(true)}
              onDoubleClick={() => setInspectorWidth(DEFAULT_INSPECTOR_WIDTH)}
              className={`w-1.5 shrink-0 cursor-col-resize border-l border-slate-800/90 transition-colors ${
                resizingInspector
                  ? 'bg-sky-500/70'
                  : 'bg-transparent hover:bg-sky-500/40'
              }`}
            />
            <Inspector
              width={inspectorWidth}
              repo={selectedRepo}
              detail={selectedDetail}
              detailLoading={detailLoading}
              graph={graph}
              graphLoading={graphLoading}
              graphActiveWorktreeOnly={graphActiveWorktreeOnly}
              graphLimit={graphLimit}
              selectedWorktreePath={selectedWorktreePath}
              onSelectWorktreePath={(wtPath) => setSelectedWorktreePath(wtPath)}
              remoteCheck={remoteChecks[selectedRepo.id]}
              checkingRemote={checkingSingleRemote}
              onClose={() => {
                setSelectedRepoId(null);
                setSelectedWorktreePath(null);
              }}
              onRefreshRepo={() =>
                void loadSelectedRepoData(selectedRepo, { force: true })
              }
              onCheckRemote={() => void handleCheckSingleRemote()}
              onToggleGraphWorktreeOnly={(next) =>
                void handleToggleGraphWorktreeOnly(next)
              }
              onChangeGraphLimit={(limit) => void handleChangeGraphLimit(limit)}
              onSelectCommit={(oid) => setSelectedCommitOid(oid)}
              onOpenFinder={(p) => void window.gitMonitor.openInFinder(p)}
              onOpenEditor={(p) => void window.gitMonitor.openInEditor(p)}
              onOpenTerminal={(p) => void window.gitMonitor.openInTerminal(p)}
              onCopyText={(t) => void handleCopyText(t)}
              onExcludeRepo={(repo) => void handleExcludeRepo(repo)}
            />
          </>
        )}
      </main>

      {selectedRepo && selectedCommitOid && (
        <CommitDetailModal
          repoName={selectedRepo.name}
          repoPath={selectedRepo.mainPath}
          initialOid={selectedCommitOid}
          graphCommits={graph?.commits ?? []}
          onClose={() => setSelectedCommitOid(null)}
          onCopyText={(t) => void handleCopyText(t)}
        />
      )}

      {settingsOpen && config && (
        <SettingsModal
          config={config}
          onClose={() => setSettingsOpen(false)}
          onSave={async (patch) => {
            const updated = await window.gitMonitor.updateConfig(patch);
            setConfig(updated);
            if (updated.defaultGraphLimit) {
              setGraphLimit(updated.defaultGraphLimit);
              if (selectedRepo) {
                void loadSelectedRepoData(selectedRepo, {
                  limit: updated.defaultGraphLimit,
                  force: true,
                });
              }
            }
            showToast('설정이 저장되었습니다.');
            await runFullScan();
          }}
          onAddRoot={handleAddRoot}
          onRemoveRoot={handleRemoveRoot}
          onPickExcludedPath={handlePickExcludedPath}
          onRemoveExcludedPath={handleRemoveExcludedPath}
          onCopyText={handleCopyText}
        />
      )}

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900/95 px-3.5 py-2 text-xs text-slate-100 shadow-lg">
          <span>{toast.message}</span>
          {toast.undoPath && (
            <button
              type="button"
              onClick={() => void handleRemoveExcludedPath(toast.undoPath!)}
              className="rounded bg-sky-600/25 px-2 py-0.5 font-medium text-sky-300 hover:bg-sky-600/40"
            >
              실행 취소
            </button>
          )}
        </div>
      )}
    </div>
  );
}
