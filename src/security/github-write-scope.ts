// Per-channel github write-scoping: extract the repository a single gh/git
// command would write to (from EXPLICIT argv targets only — no cwd/remote
// resolution), and test it against a channel's allowed-repo scope list.
//
// Used to let a Slack channel auto-allow mutating github operations against
// its own repos while everything else stays on the approval gate. Implicit
// targets (repo inferred from cwd, bare `git push`) return null on purpose so
// the caller falls back to approval rather than guessing.

const REPO_PATH_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const GH_REPO_FLAGS = new Set(["-R", "--repo"]);
const API_REPOS_RE = /(?:^|\/)repos\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/;
const GITHUB_URL_RE = /github\.com[/:]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:\/|$)/;

function normalizeRepo(value: string): string | null {
  const trimmed = value.trim().replace(/\.git$/, "");
  if (REPO_PATH_RE.test(trimmed)) {
    return trimmed;
  }
  const urlMatch = GITHUB_URL_RE.exec(trimmed);
  if (urlMatch) {
    return `${urlMatch[1]}/${urlMatch[2]}`;
  }
  return null;
}

function extractGhRepo(args: readonly string[]): string | null {
  // Explicit -R/--repo flag (owner/name or a github URL).
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (GH_REPO_FLAGS.has(arg) && i + 1 < args.length) {
      return normalizeRepo(args[i + 1]);
    }
    const eq = arg.startsWith("--repo=") ? arg.slice("--repo=".length) : null;
    if (eq !== null) {
      return normalizeRepo(eq);
    }
  }
  // `gh api /repos/<owner>/<name>/...` path argument.
  for (const arg of args) {
    if (arg.startsWith("-")) {
      continue;
    }
    const apiMatch = API_REPOS_RE.exec(arg);
    if (apiMatch) {
      return `${apiMatch[1]}/${apiMatch[2]}`;
    }
  }
  // `gh repo <verb> <owner/name>` positional (clone/create/delete/edit/...).
  if (args[0] === "repo") {
    for (const arg of args.slice(2)) {
      if (arg.startsWith("-")) {
        continue;
      }
      const repo = normalizeRepo(arg);
      if (repo) {
        return repo;
      }
    }
  }
  return null;
}

function extractGitRepo(args: readonly string[]): string | null {
  // Only an explicit github remote URL is resolvable without cwd context.
  for (const arg of args) {
    if (arg.startsWith("-")) {
      continue;
    }
    const repo = normalizeRepo(arg);
    if (repo && GITHUB_URL_RE.test(arg)) {
      return repo;
    }
  }
  return null;
}

/**
 * Extract the `owner/name` github repo an explicit `gh`/`git` invocation
 * targets, or null when the target is implicit / not a github command.
 * `argv` is the command tokens including the executable (e.g. `["gh", ...]`).
 */
export function extractGithubRepoTarget(argv: readonly string[]): string | null {
  if (argv.length === 0) {
    return null;
  }
  const bin = argv[0].split(/[\\/]/).at(-1) ?? argv[0];
  const args = argv.slice(1);
  let repo: string | null = null;
  if (bin === "gh") {
    repo = extractGhRepo(args);
  } else if (bin === "git") {
    repo = extractGitRepo(args);
  }
  return repo;
}

/**
 * True if `repo` (owner/name) is covered by one of `scopes`. A scope entry is
 * either an exact `owner/name` or an `owner/*` wildcard. Case-insensitive.
 */
export function matchesWriteScope(repo: string, scopes: readonly string[]): boolean {
  const target = repo.toLowerCase();
  const owner = target.split("/")[0];
  let matched = false;
  for (const scope of scopes) {
    const normalizedScope = scope.trim().toLowerCase();
    if (!normalizedScope) {
      continue;
    }
    if (normalizedScope.endsWith("/*")) {
      if (owner === normalizedScope.slice(0, -2)) {
        matched = true;
        break;
      }
      continue;
    }
    if (target === normalizedScope) {
      matched = true;
      break;
    }
  }
  return matched;
}
