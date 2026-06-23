import { describe, expect, it } from "vitest";
import { extractGithubRepoTarget, matchesWriteScope } from "./github-write-scope.js";

describe("extractGithubRepoTarget", () => {
  it("extracts gh -R / --repo flag", () => {
    expect(extractGithubRepoTarget(["gh", "pr", "merge", "-R", "acme/widgets"])).toBe(
      "acme/widgets",
    );
    expect(extractGithubRepoTarget(["gh", "issue", "create", "--repo", "acme/widgets"])).toBe(
      "acme/widgets",
    );
    expect(extractGithubRepoTarget(["gh", "pr", "merge", "--repo=acme/widgets"])).toBe(
      "acme/widgets",
    );
  });

  it("extracts gh -R as a github URL", () => {
    expect(
      extractGithubRepoTarget(["gh", "pr", "merge", "-R", "https://github.com/acme/widgets"]),
    ).toBe("acme/widgets");
  });

  it("extracts repo from gh api /repos/<owner>/<name> path", () => {
    expect(extractGithubRepoTarget(["gh", "api", "-X", "POST", "/repos/acme/widgets/issues"])).toBe(
      "acme/widgets",
    );
  });

  it("extracts repo from gh repo <verb> <owner/name> positional", () => {
    expect(extractGithubRepoTarget(["gh", "repo", "delete", "acme/widgets"])).toBe("acme/widgets");
  });

  it("extracts repo from an explicit git github remote URL", () => {
    expect(
      extractGithubRepoTarget(["git", "push", "https://github.com/acme/widgets.git", "main"]),
    ).toBe("acme/widgets");
  });

  it("returns null for implicit targets (bare git push, no -R)", () => {
    expect(extractGithubRepoTarget(["git", "push", "origin", "main"])).toBeNull();
    expect(extractGithubRepoTarget(["gh", "pr", "merge", "123"])).toBeNull();
  });

  it("returns null for non-github commands and empty argv", () => {
    expect(extractGithubRepoTarget(["aws", "s3", "rm", "s3://b/k"])).toBeNull();
    expect(extractGithubRepoTarget([])).toBeNull();
  });

  it("resolves gh from an absolute path basename", () => {
    expect(extractGithubRepoTarget(["/opt/homebrew/bin/gh", "pr", "merge", "-R", "acme/x"])).toBe(
      "acme/x",
    );
  });
});

describe("matchesWriteScope", () => {
  it("matches exact owner/name (case-insensitive)", () => {
    expect(matchesWriteScope("acme/widgets", ["acme/widgets"])).toBe(true);
    expect(matchesWriteScope("Acme/Widgets", ["acme/widgets"])).toBe(true);
  });

  it("matches owner/* wildcard", () => {
    expect(matchesWriteScope("acme/anything", ["acme/*"])).toBe(true);
    expect(matchesWriteScope("acme/anything", ["other/*", "acme/*"])).toBe(true);
  });

  it("does not match a different owner or repo", () => {
    expect(matchesWriteScope("acme/widgets", ["other/widgets"])).toBe(false);
    expect(matchesWriteScope("acme/widgets", ["other/*"])).toBe(false);
    expect(matchesWriteScope("acme/widgets", [])).toBe(false);
  });

  it("wildcard does not leak across owners", () => {
    expect(matchesWriteScope("acmeevil/widgets", ["acme/*"])).toBe(false);
  });
});
