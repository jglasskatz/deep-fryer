#!/usr/bin/env node
// source: keel@1.0.0
// Project-level SessionStart digest hook (docs/design/keel-1.0.md, k10-02 & k10-05).
// Prints the session's UI link (when the local API responds within 300 ms) and turn-1 pointers.
// Never starts the server, never runs inside subagents, and always exits 0.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

const UI_HEALTH_TIMEOUT_MS = 300;
const DIGEST_TIMEOUT_MS = 2000;
const MAX_STDIN_BYTES = 16 * 1024 * 1024;
const UI_NOT_RUNNING_LINE = "Keel UI is not running: keel up (or keel service install, macOS)";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > MAX_STDIN_BYTES) return "";
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isTrustedCliEntry(candidate) {
  if (typeof candidate !== "string" || candidate.trim() === "") return false;
  if (basename(candidate) !== "index.js") return false;
  try {
    const st = lstatSync(candidate);
    return st.isFile() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

function resolveFromPathBinary() {
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    const bin = join(dir, process.platform === "win32" ? "keel.cmd" : "keel");
    if (!existsSync(bin)) continue;
    try {
      const realBin = realpathSync(bin);
      if (isTrustedCliEntry(realBin)) return realBin;
      const sibling = join(dirname(realBin), "index.js");
      if (isTrustedCliEntry(sibling)) return sibling;
    } catch {
      // Ignore unreadable PATH entries.
    }
  }
  return null;
}

function resolveCliEntry(cwd) {
  const candidates = [
    join(cwd, "node_modules", "@keel_flow", "cli", "dist", "index.js"),
    join(cwd, "packages", "cli", "dist", "index.js"),
  ];
  if (process.env.KEEL_HOME) {
    candidates.push(join(process.env.KEEL_HOME, "packages", "cli", "dist", "index.js"));
    candidates.push(join(process.env.KEEL_HOME, "dist", "index.js"));
  }
  for (const candidate of candidates) {
    if (isTrustedCliEntry(candidate)) return candidate;
  }

  try {
    const req = createRequire(join(cwd, "package.json"));
    const pkgPath = req.resolve("@keel_flow/cli/package.json");
    const distEntry = join(dirname(pkgPath), "dist", "index.js");
    if (isTrustedCliEntry(distEntry)) return distEntry;
  } catch {
    // Not installed in local node_modules.
  }

  return resolveFromPathBinary();
}

function readPriorWorkDigest(cwd) {
  const cliEntry = resolveCliEntry(cwd);
  if (!cliEntry) return null;
  const run = spawnSync(process.execPath, [cliEntry, "prior-work", "digest", "--cwd", cwd, "--max-lines", "25"], {
    encoding: "utf8",
    timeout: DIGEST_TIMEOUT_MS,
    maxBuffer: 256 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (run.status !== 0 || typeof run.stdout !== "string") return null;
  const trimmed = run.stdout.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseLoopbackOrigin(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

async function resolveUiLine(sessionId) {
  const port = Number(process.env.KEEL_API_PORT ?? "3001");
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3001;
  const lockPath = join(homedir(), ".keel", `up-${safePort}.json`);
  try {
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    const apiUrl = parseLoopbackOrigin(lock.apiUrl);
    const uiUrl = parseLoopbackOrigin(lock.uiUrl);
    if (!apiUrl || !uiUrl) return UI_NOT_RUNNING_LINE;
    const res = await fetch(`${apiUrl}/health`, { signal: AbortSignal.timeout(UI_HEALTH_TIMEOUT_MS) });
    if (!res.ok) return UI_NOT_RUNNING_LINE;
    return `Keel: ${uiUrl}/sessions/${encodeURIComponent(sessionId)}`;
  } catch {
    return UI_NOT_RUNNING_LINE;
  }
}

try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : {};
  const agentId = payload.agent_id ?? payload.agentId;
  if (typeof agentId === "string" && agentId.trim() !== "") {
    process.exit(0);
  }
  const sessionId =
    typeof payload.session_id === "string" && UUID_RE.test(payload.session_id)
      ? payload.session_id.toLowerCase()
      : null;
  const cwd = typeof payload.cwd === "string" && payload.cwd.startsWith("/") ? resolve(payload.cwd) : process.cwd();
  const lines = [];
  if (sessionId) {
    lines.push(await resolveUiLine(sessionId));
  }
  if (existsSync(join(cwd, ".keel", "local-skill.md"))) {
    lines.push("Project rulebook: read `.keel/local-skill.md` first.");
  }
  const priorWork = readPriorWorkDigest(cwd);
  if (priorWork) {
    lines.push(priorWork);
  }
  lines.push("Keel turn-1: check `keel memory list`, active cards in `docs/design/`, and run `keel verify` before done.");

  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: lines.join("\n"),
      },
    })}\n`,
  );
} catch {
  // Always fail open.
}

process.exit(0);
