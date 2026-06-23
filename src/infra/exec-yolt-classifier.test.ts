import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  classifyExecCommandWithYolt,
  resetYoltClassificationCacheForTests,
} from "./exec-yolt-classifier.js";

function hasPython3(): boolean {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const python3Available = hasPython3();

// Fixture classifier: echoes a decision keyed off the passed command so we can
// exercise parsing without depending on the real voitta-yolt rules.
const FIXTURE_SCRIPT = [
  "import json, sys",
  "cmd = sys.argv[1] if len(sys.argv) > 1 else ''",
  "decision = 'unsafe' if 'push' in cmd else 'safe'",
  "print(json.dumps({'decision': decision, 'reason': cmd + ': fixture'}))",
].join("\n");

describe("classifyExecCommandWithYolt", () => {
  let repoPath: string;

  beforeEach(() => {
    resetYoltClassificationCacheForTests();
    repoPath = fs.mkdtempSync(path.join(os.tmpdir(), "yolt-fixture-"));
    const hooksDir = path.join(repoPath, "hooks");
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(path.join(hooksDir, "grammar_classifier.py"), FIXTURE_SCRIPT);
  });

  afterEach(() => {
    fs.rmSync(repoPath, { recursive: true, force: true });
  });

  it.runIf(python3Available)("returns safe for a read-only command", async () => {
    const result = await classifyExecCommandWithYolt({ command: "git status", repoPath });
    expect(result.decision).toBe("safe");
    expect(result.reason).toContain("git status");
  });

  it.runIf(python3Available)("returns unsafe for a mutating command", async () => {
    const result = await classifyExecCommandWithYolt({ command: "git push", repoPath });
    expect(result.decision).toBe("unsafe");
  });

  it("fails closed to unknown when the classifier path is missing", async () => {
    const result = await classifyExecCommandWithYolt({
      command: "git status",
      repoPath: path.join(repoPath, "does-not-exist"),
    });
    expect(result.decision).toBe("unknown");
    expect(result.reason).toContain("yolt classifier error");
  });

  it("fails closed to unknown when the interpreter is missing", async () => {
    const result = await classifyExecCommandWithYolt({
      command: "git status",
      repoPath,
      pythonBin: "definitely-not-a-real-python-binary-xyz",
    });
    expect(result.decision).toBe("unknown");
  });
});
