#!/usr/bin/env node
// source: keel@1.0.0
// Project-level report-only session hook (docs/design/keel-1.0.md, k10-06).
// Delegates to @keel_flow/cli's hub-session-main.js in `--report-only` mode:
// - Posts busy/idle/waiting/ended state transitions when the local Keel API is up.
// - Records names-only tool/use records (tool name + keel subcommand, never args/prompts/content).
// - Delivers NO messages and NEVER blocks Stop.
// - Zero dependency on user-level ~/.keel/hub.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, delimiter, dirname, join, resolve } from "node:path";

function isTrustedHookEntry(candidate) {
  if (typeof candidate !== "string" || candidate.trim() === "") return false;
  if (basename(candidate) !== "hub-session-main.js") return false;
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
      const sibling = join(dirname(realBin), "hub-session-main.js");
      if (isTrustedHookEntry(sibling)) return sibling;
    } catch {
      // Ignore unreadable PATH entries.
    }
  }
  return null;
}

function resolveHookEntry(cwd) {
  const override = process.env.KEEL_SESSION_HOOK_ENTRY;
  if (override) {
    return isTrustedHookEntry(override) ? override : null;
  }

  const candidates = [
    join(cwd, "node_modules", "@keel_flow", "cli", "dist", "hub-session-main.js"),
    join(cwd, "packages", "cli", "dist", "hub-session-main.js"),
  ];
  if (process.env.KEEL_HOME) {
    candidates.push(join(process.env.KEEL_HOME, "packages", "cli", "dist", "hub-session-main.js"));
    candidates.push(join(process.env.KEEL_HOME, "dist", "hub-session-main.js"));
  }
  for (const candidate of candidates) {
    if (isTrustedHookEntry(candidate)) return candidate;
  }

  try {
    const req = createRequire(join(cwd, "package.json"));
    const pkgPath = req.resolve("@keel_flow/cli/package.json");
    const distEntry = join(dirname(pkgPath), "dist", "hub-session-main.js");
    if (isTrustedHookEntry(distEntry)) return distEntry;
  } catch {
    // Not installed in local node_modules.
  }

  return resolveFromPathBinary();
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  let total = 0;
  const maxBytes = 16 * 1024 * 1024;
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > maxBytes) return "";
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

try {
  const raw = await readStdin();
  let cwd = process.cwd();
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.cwd === "string" && parsed.cwd.startsWith("/")) {
      cwd = resolve(parsed.cwd);
    }
  } catch {
    // Use process.cwd() fallback.
  }

  const entry = resolveHookEntry(cwd);
  if (entry) {
    spawnSync(process.execPath, [entry, "claude-code", "--report-only"], {
      input: raw,
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 4000,
    });
  }
} catch {
  // Report-only hooks always fail open and never disrupt the session.
}

process.exit(0);
