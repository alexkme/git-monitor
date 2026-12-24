import os from 'node:os';
import type {
  DirtySummary,
  RemoteCheckResult,
  RepoGraphSummary,
  RepositorySummary,
  ScanResult,
  WatchedRoot,
} from '@git-monitor/core';

export interface FormatOptions {
  color?: boolean;
}

function useColor(opts?: FormatOptions): boolean {
  if (opts?.color !== undefined) return opts.color;
  if (process.env.NO_COLOR) return false;
  return Boolean(process.stdout.isTTY);
}

function makeAnsi(enabled: boolean) {
  const wrap = (code: string) => (text: string) =>
    enabled ? `\x1b[${code}m${text}\x1b[0m` : text;
  return {
    bold: wrap('1'),
    dim: wrap('2'),
    red: wrap('31'),
    green: wrap('32'),
    yellow: wrap('33'),
    blue: wrap('34'),
    magenta: wrap('35'),
    cyan: wrap('36'),
    gray: wrap('90'),
  };
}

const LANE_COLORS = ['36', '33', '35', '32', '34', '31'];

function colorLane(lane: number, text: string, enabled: boolean): string {
  if (!enabled) return text;
  const code = LANE_COLORS[lane % LANE_COLORS.length];
  return `\x1b[${code}m${text}\x1b[0m`;
}

// Strip ANSI codes for column alignment
export function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

function padEndVisible(str: string, width: number): string {
  const len = stripAnsi(str).length;
  if (len >= width) return str;
  return str + ' '.repeat(width - len);
}

export function shortenHome(p: string): string {
  const home = os.homedir();
  if (p === home) return '~';
  if (p.startsWith(`${home}/`)) return `~/${p.slice(home.length + 1)}`;
  return p;
}

export function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return '-';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMon = Math.floor(diffDay / 30);
  if (diffMon < 12) return `${diffMon}mo ago`;
  return `${Math.floor(diffMon / 12)}y ago`;
}

export function formatDirtyBadge(
  dirty: DirtySummary,
  enabled: boolean,
): string {
  const c = makeAnsi(enabled);
  if (!dirty.isDirty) return c.green('clean');
  const parts: string[] = [];
  if (dirty.conflicted > 0) parts.push(c.red(`!${dirty.conflicted}`));
  if (dirty.staged > 0) parts.push(c.green(`+${dirty.staged}`));
  if (dirty.unstaged > 0) parts.push(c.yellow(`~${dirty.unstaged}`));
  if (dirty.untracked > 0) parts.push(c.gray(`?${dirty.untracked}`));
  return parts.join(' ');
}

export function formatAheadBehind(
  ahead: number,
  behind: number,
  upstreamGone: boolean,
  hasUpstream: boolean,
  enabled: boolean,
): string {
  const c = makeAnsi(enabled);
  if (upstreamGone) return c.red('gone');
  const parts: string[] = [];
  if (ahead > 0) parts.push(c.cyan(`↑${ahead}`));
  if (behind > 0) parts.push(c.magenta(`↓${behind}`));
  if (parts.length > 0) return parts.join(' ');
  return hasUpstream ? c.gray('=') : c.gray('-');
}

function renderTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => {
    let max = stripAnsi(h).length;
    for (const row of rows) {
      const cellLen = stripAnsi(row[i] ?? '').length;
      if (cellLen > max) max = cellLen;
    }
    return max;
  });

  const formatRow = (cols: string[]) =>
    cols.map((col, i) => padEndVisible(col ?? '', widths[i])).join('  ');

  const lines = [
    formatRow(headers),
    widths.map((w) => '─'.repeat(w)).join('  '),
    ...rows.map(formatRow),
  ];
  return lines.join('\n');
}

export function formatRootsList(
  roots: WatchedRoot[],
  opts?: FormatOptions,
): string {
  const enabled = useColor(opts);
  const c = makeAnsi(enabled);
  if (roots.length === 0) {
    return c.dim(
      '등록된 감시 폴더가 없습니다. `gmon roots add <dir>` 로 폴더를 추가해 주세요.',
    );
  }

  const rows = roots.map((r) => [
    c.bold(r.label ?? '-'),
    shortenHome(r.path),
    r.id,
    r.maxDepth ? String(r.maxDepth) : 'default',
    r.enabled ? c.green('on') : c.gray('off'),
  ]);
  return renderTable(['LABEL', 'PATH', 'ID', 'DEPTH', 'ENABLED'], rows);
}

export function formatStatusTable(
  result: ScanResult,
  repos: RepositorySummary[],
  opts?: FormatOptions,
): string {
  const enabled = useColor(opts);
  const c = makeAnsi(enabled);
  const s = result.stats;

  const summaryHeader = [
    c.bold(`Repos: ${repos.length}/${s.totalRepositories}`),
    `Worktrees: ${s.totalWorktrees}`,
    s.dirtyCount > 0 ? c.yellow(`Dirty: ${s.dirtyCount}`) : `Dirty: 0`,
    s.unpushedCount > 0 ? c.cyan(`Unpushed: ${s.unpushedCount}`) : `Unpushed: 0`,
    s.behindCount > 0 ? c.magenta(`Behind: ${s.behindCount}`) : `Behind: 0`,
    s.stashedCount > 0 ? c.blue(`Stash: ${s.stashedCount}`) : `Stash: 0`,
    c.gray(`(${result.durationMs}ms)`),
  ].join('  ');

  if (repos.length === 0) {
    return `${summaryHeader}\n${c.dim('조건에 맞는 저장소가 없습니다.')}`;
  }

  const rows = repos.map((repo) => {
    const branchLabel = repo.detached
      ? c.yellow(`detached@${repo.headOid?.slice(0, 7) ?? '?'}`)
      : repo.currentBranch
        ? c.bold(repo.currentBranch)
        : c.gray('(empty)');

    const wtCell =
      repo.worktreeCount > 1
        ? `${repo.worktreeCount}${repo.dirtyWorktreeCount > 0 ? c.yellow(` (${repo.dirtyWorktreeCount}*)`) : ''}`
        : String(repo.worktreeCount);

    const remoteCell = formatAheadBehind(
      repo.totalAhead,
      repo.totalBehind,
      repo.upstreamGone,
      Boolean(repo.upstream || repo.branches.some((b) => b.upstream)),
      enabled,
    );

    const stashCell =
      repo.stashes.length > 0 ? c.blue(String(repo.stashes.length)) : c.gray('0');

    const tagCell = repo.latestTag
      ? repo.latestTag.commitsSinceTag !== undefined &&
        repo.latestTag.commitsSinceTag > 0
        ? `${repo.latestTag.name} ${c.gray(`+${repo.latestTag.commitsSinceTag}`)}`
        : repo.latestTag.name
      : c.gray('-');

    return [
      repo.needsAttention ? c.bold(repo.name) : repo.name,
      branchLabel,
      wtCell,
      formatDirtyBadge(repo.dirty, enabled),
      remoteCell,
      stashCell,
      tagCell,
      c.gray(formatRelativeTime(repo.lastCommitDate)),
    ];
  });

  const table = renderTable(
    ['REPO', 'BRANCH', 'WT', 'DIRTY', 'REMOTE', 'STASH', 'LAST TAG', 'UPDATED'],
    rows,
  );

  const errorBlock =
    result.errors.length > 0
      ? `\n\n${c.red(`Errors (${result.errors.length}):`)}\n${result.errors
          .map((e) => `  - ${shortenHome(e.path)}: ${e.message}`)
          .join('\n')}`
      : '';

  return `${summaryHeader}\n\n${table}${errorBlock}`;
}

export function formatInspect(
  repo: RepositorySummary,
  opts?: FormatOptions,
): string {
  const enabled = useColor(opts);
  const c = makeAnsi(enabled);
  const lines: string[] = [];

  lines.push(
    `${c.bold(repo.name)}  ${c.gray(shortenHome(repo.mainPath))}  ${c.gray(`[${repo.id}]`)}`,
  );
  const headText = repo.detached
    ? c.yellow(`detached@${repo.headOid?.slice(0, 7) ?? '?'}`)
    : repo.currentBranch ?? '(empty)';
  lines.push(
    `Branch: ${c.bold(headText)}  Dirty: ${formatDirtyBadge(repo.dirty, enabled)}  Remote: ${formatAheadBehind(repo.totalAhead, repo.totalBehind, repo.upstreamGone, Boolean(repo.upstream), enabled)}  Updated: ${formatRelativeTime(repo.lastCommitDate)}`,
  );
  if (repo.latestTag) {
    const since =
      repo.latestTag.commitsSinceTag !== undefined
        ? ` (+${repo.latestTag.commitsSinceTag} commits)`
        : '';
    lines.push(`Latest Tag: ${c.cyan(repo.latestTag.name)}${c.gray(since)}`);
  }
  if (repo.attentionReasons.length > 0) {
    lines.push(`Attention: ${c.yellow(repo.attentionReasons.join(', '))}`);
  }

  lines.push('');
  lines.push(c.bold(`Worktrees (${repo.worktrees.length})`));
  const wtRows = repo.worktrees.map((wt) => {
    const flags: string[] = [];
    if (wt.isMain) flags.push('main');
    if (wt.locked) flags.push(c.yellow('locked'));
    if (wt.prunable || wt.missing) flags.push(c.red('prunable'));
    return [
      wt.name,
      wt.detached
        ? c.yellow(`detached@${wt.headOid?.slice(0, 7) ?? '?'}`)
        : wt.branch ?? '-',
      formatDirtyBadge(wt.dirty, enabled),
      formatAheadBehind(
        wt.ahead,
        wt.behind,
        wt.upstreamGone,
        Boolean(wt.upstream),
        enabled,
      ),
      flags.join(',') || '-',
      c.gray(shortenHome(wt.path)),
    ];
  });
  lines.push(
    renderTable(['NAME', 'BRANCH', 'DIRTY', 'REMOTE', 'FLAGS', 'PATH'], wtRows),
  );

  // Changed files if included
  const wtWithFiles = repo.worktrees.filter(
    (wt) => wt.dirty.files && wt.dirty.files.length > 0,
  );
  if (wtWithFiles.length > 0) {
    lines.push('');
    lines.push(c.bold('Changed Files'));
    for (const wt of wtWithFiles) {
      lines.push(`  ${c.cyan(wt.name)} (${shortenHome(wt.path)}):`);
      for (const f of wt.dirty.files ?? []) {
        const status = `${f.indexStatus}${f.worktreeStatus}`;
        const orig = f.origPath ? ` <- ${f.origPath}` : '';
        lines.push(`    ${c.yellow(status)}  ${f.path}${orig}`);
      }
    }
  }

  lines.push('');
  lines.push(c.bold(`Branches (${repo.branches.length})`));
  if (repo.branches.length === 0) {
    lines.push(c.dim('  (no local branches)'));
  } else {
    const brRows = repo.branches.slice(0, 20).map((b) => [
      b.isCurrent ? c.green(`* ${b.name}`) : `  ${b.name}`,
      b.upstream ?? c.gray('-'),
      formatAheadBehind(b.ahead, b.behind, b.upstreamGone, Boolean(b.upstream), enabled),
      c.gray(formatRelativeTime(b.lastCommitDate)),
      b.lastCommitSubject ?? '',
    ]);
    lines.push(
      renderTable(['BRANCH', 'UPSTREAM', 'SYNC', 'UPDATED', 'SUBJECT'], brRows),
    );
    if (repo.branches.length > 20) {
      lines.push(c.dim(`  ... +${repo.branches.length - 20} more branches`));
    }
  }

  if (repo.stashes.length > 0) {
    lines.push('');
    lines.push(c.bold(`Stashes (${repo.stashes.length})`));
    for (const st of repo.stashes) {
      lines.push(
        `  ${c.blue(st.ref)}  ${c.gray(formatRelativeTime(st.date))}  ${st.message}`,
      );
    }
  }

  if (repo.tags.length > 0) {
    lines.push('');
    lines.push(c.bold(`Recent Tags (${repo.tags.length})`));
    for (const tag of repo.tags.slice(0, 10)) {
      lines.push(
        `  ${c.cyan(tag.name)}  ${c.gray(formatRelativeTime(tag.date))}  ${tag.subject ?? ''}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatGraph(
  graph: RepoGraphSummary,
  opts?: FormatOptions,
): string {
  const enabled = useColor(opts);
  const c = makeAnsi(enabled);
  if (graph.commits.length === 0) {
    return c.dim('표시할 커밋이 없습니다.');
  }

  const laneWidth = Math.max(1, graph.maxLane + 1);
  const lines: string[] = [];
  lines.push(
    `${c.bold('Graph')}  ${c.gray(shortenHome(graph.mainPath))}  ${c.gray(`(${graph.commits.length} commits${graph.truncated ? '+' : ''}${graph.activeWorktreeOnly ? ', active worktrees only' : ''})`)}`,
  );
  lines.push('');

  for (const commit of graph.commits) {
    const gutterCells: string[] = [];
    for (let l = 0; l < laneWidth; l++) {
      if (l === commit.lane) {
        gutterCells.push(colorLane(l, '●', enabled));
      } else {
        gutterCells.push(c.gray('│'));
      }
    }
    const gutter = gutterCells.join(' ');

    const badges: string[] = [];
    for (const wt of commit.worktrees) {
      const label = `WT:${wt.name}${wt.isDirty ? '*' : ''}`;
      badges.push(wt.isDirty ? c.yellow(`[${label}]`) : c.magenta(`[${label}]`));
    }
    for (const br of commit.localBranches) {
      badges.push(c.green(`(${br})`));
    }
    for (const rbr of commit.remoteBranches) {
      badges.push(c.cyan(`(${rbr})`));
    }
    for (const tag of commit.tags) {
      badges.push(c.blue(`#${tag}`));
    }

    const badgeStr = badges.length > 0 ? ` ${badges.join(' ')}` : '';
    lines.push(
      `${gutter}  ${c.yellow(commit.shortOid)}${badgeStr} ${commit.subject} ${c.gray(`— ${commit.authorName}, ${formatRelativeTime(commit.authorDate)}`)}`,
    );
  }

  return lines.join('\n');
}

export function formatRemoteChecks(
  results: RemoteCheckResult[],
  opts?: FormatOptions,
): string {
  const enabled = useColor(opts);
  const c = makeAnsi(enabled);
  if (results.length === 0) {
    return c.dim('원격 체크 대상 저장소가 없습니다.');
  }

  const lines: string[] = [];
  for (const res of results) {
    const statusBadge = res.hasRemoteUpdates
      ? c.magenta('UPDATES')
      : res.entries.some((e) => !e.reachable)
        ? c.red('UNREACHABLE')
        : c.green('UP-TO-DATE');
    lines.push(
      `${c.bold(shortenHome(res.mainPath))}  ${statusBadge}  ${c.gray(`[${res.mode}, ${res.durationMs}ms]`)}`,
    );

    if (res.entries.length === 0) {
      lines.push(`  ${c.dim('(configured remotes: none)')}`);
      continue;
    }

    for (const entry of res.entries) {
      if (!entry.reachable) {
        lines.push(
          `  ${c.red('✗')} ${entry.remote} (${entry.url}): ${entry.error ?? 'unreachable'}`,
        );
        continue;
      }
      if (entry.diffs.length === 0) {
        lines.push(`  ${c.green('✓')} ${entry.remote}: up-to-date`);
      } else {
        lines.push(
          `  ${c.magenta('!')} ${entry.remote}: ${entry.diffs.length} remote change(s)`,
        );
        for (const diff of entry.diffs.slice(0, 10)) {
          const tag =
            diff.status === 'remote-gone'
              ? c.red('gone')
              : diff.status === 'remote-only'
                ? c.cyan('new')
                : c.yellow('changed');
          lines.push(`      ${tag}  ${diff.remoteRef}`);
        }
        if (entry.diffs.length > 10) {
          lines.push(c.dim(`      ... +${entry.diffs.length - 10} more`));
        }
      }
    }
  }
  return lines.join('\n');
}
