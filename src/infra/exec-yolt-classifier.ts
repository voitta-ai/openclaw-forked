import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { logDebug } from "../logger.js";

const execFileAsync = promisify(execFile);

const DEFAULT_PYTHON_BIN = "python3";
const DEFAULT_TIMEOUT_MS = 5000;
const CLASSIFIER_REL_PATH = "hooks/grammar_classifier.py";
const CACHE_LIMIT = 1024;

/** Read/write verdict from the YOLT static classifier. */
export type YoltDecision = "safe" | "unsafe" | "unknown";

export type YoltClassification = {
  decision: YoltDecision;
  reason: string;
};

export type ClassifyExecCommandParams = {
  command: string;
  repoPath: string;
  pythonBin?: string;
  timeoutMs?: number;
};

// Deterministic per (repoPath rules, command), so a process-local memo is safe.
const classificationCache = new Map<string, YoltClassification>();

function cacheKey(repoPath: string, command: string): string {
  return `${repoPath}\0${command}`;
}

function rememberClassification(key: string, value: YoltClassification): void {
  if (classificationCache.size >= CACHE_LIMIT) {
    const oldest = classificationCache.keys().next().value;
    if (oldest !== undefined) {
      classificationCache.delete(oldest);
    }
  }
  classificationCache.set(key, value);
}

function isYoltDecision(value: unknown): value is YoltDecision {
  return value === "safe" || value === "unsafe" || value === "unknown";
}

function parseClassifierStdout(stdout: string): YoltClassification | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const decision = (parsed as { decision?: unknown }).decision;
  if (!isYoltDecision(decision)) {
    return null;
  }
  const rawReason = (parsed as { reason?: unknown }).reason;
  const reason = typeof rawReason === "string" ? rawReason : "";
  const result: YoltClassification = { decision, reason };
  return result;
}

/**
 * Classify a shell command as read-only (`safe`), mutating (`unsafe`), or
 * unclassifiable (`unknown`) via the voitta-yolt grammar classifier.
 *
 * Fails closed: any spawn/parse error returns `unknown` so the caller routes
 * the command to its normal approval path rather than silently allowing it.
 */
export async function classifyExecCommandWithYolt(
  params: ClassifyExecCommandParams,
): Promise<YoltClassification> {
  const pythonBin = params.pythonBin ?? DEFAULT_PYTHON_BIN;
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const scriptPath = path.join(params.repoPath, CLASSIFIER_REL_PATH);
  const key = cacheKey(params.repoPath, params.command);

  const cached = classificationCache.get(key);
  if (cached) {
    return cached;
  }

  let result: YoltClassification;
  try {
    const { stdout } = await execFileAsync(pythonBin, [scriptPath, params.command], {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
    });
    const parsed = parseClassifierStdout(stdout);
    result = parsed ?? {
      decision: "unknown",
      reason: "yolt classifier: unparseable output",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logDebug(`yolt classifier failed for command; routing to approval: ${message}`);
    result = { decision: "unknown", reason: `yolt classifier error: ${message}` };
  }

  rememberClassification(key, result);
  return result;
}

/** Test-only: clear the process-local classification memo. */
export function resetYoltClassificationCacheForTests(): void {
  classificationCache.clear();
}
