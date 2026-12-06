// LibreOffice and pdftoppm, for looking at a .pptx: soffice converts it to a
// PDF headless, with a profile folder of its own so a running LibreOffice is
// never disturbed, and pdftoppm (Poppler) turns the pages into PNGs. Both are
// run as an argv, never through a shell, under a timeout. Every lookup and
// every run goes through functions the caller may replace, so a machine
// without either can still test what is decided here.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findOnPath } from "./studio.mjs";

export const SOFFICE_TIMEOUT_MS = 180000;
export const PDFTOPPM_TIMEOUT_MS = 120000;

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/**
 * Where soffice is, in this order: PT_SOFFICE, PATH (soffice, libreoffice),
 * the macOS application bundle, the Windows program folders.
 * @returns {{ path: string | null, via: string | null, looked: string[] }}
 *   `looked` is every place tried, for the message when none answered.
 */
export function findSoffice({ env = process.env, platform = process.platform, exists = isFile, onPath = (name) => findOnPath(name, env, platform), home = os.homedir() } = {}) {
  const looked = [];
  const pick = (p, via) => { looked.push(p); return p && exists(p) ? { path: p, via, looked } : null; };
  if (env.PT_SOFFICE && env.PT_SOFFICE.trim()) {
    const hit = pick(env.PT_SOFFICE.trim(), "PT_SOFFICE");
    if (hit) return hit;
  }
  for (const name of ["soffice", "libreoffice"]) {
    looked.push(`${name} on PATH`);
    const found = onPath(name);
    if (found) return { path: found, via: "PATH", looked };
  }
  if (platform === "darwin") {
    for (const root of ["/Applications", path.posix.join(home, "Applications")]) {
      const hit = pick(path.posix.join(root, "LibreOffice.app", "Contents", "MacOS", "soffice"), "the LibreOffice application bundle");
      if (hit) return hit;
    }
  }
  if (platform === "win32") {
    const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramW6432, "C:\\Program Files", "C:\\Program Files (x86)"].filter(Boolean);
    for (const root of [...new Set(roots)]) {
      const hit = pick(path.win32.join(root, "LibreOffice", "program", "soffice.exe"), "the LibreOffice program folder");
      if (hit) return hit;
    }
  }
  return { path: null, via: null, looked };
}

/** pdftoppm on PATH, or null. */
export const findPdftoppm = ({ env = process.env, platform = process.platform, onPath = (name) => findOnPath(name, env, platform) } = {}) => onPath("pdftoppm");

/**
 * Run a program as an argv with a timeout; resolves to { status, stdout, stderr, timedOut }.
 * Output is collected, not shown: these tools are chatty and their words are not the result.
 */
export function runTool(command, args, { cwd, env = process.env, timeoutMs = SOFFICE_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let stdout = "", stderr = "", timedOut = false;
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const timer = setTimeout(() => { timedOut = true; try { child.kill("SIGKILL"); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => { clearTimeout(timer); resolve({ status: 127, stdout, stderr: stderr + e.message, timedOut }); });
    child.on("exit", (code) => { clearTimeout(timer); resolve({ status: code ?? 1, stdout, stderr, timedOut }); });
  });
}

/** The argv soffice is run with: headless, a private profile, PDF into `outDir`. */
export function sofficeArgs(file, outDir, profileDir) {
  return ["--headless", "--norestore", "--nolockcheck", `-env:UserInstallation=${pathUrl(profileDir)}`, "--convert-to", "pdf", "--outdir", outDir, file];
}

/** A folder as a file: URL, the way LibreOffice reads -env:UserInstallation. */
export function pathUrl(dir) {
  const abs = path.resolve(dir).replaceAll("\\", "/");
  return `file://${abs.startsWith("/") ? "" : "/"}${encodeURI(abs)}`;
}

/** The argv pdftoppm is run with: PNG pages at `dpi`, named <prefix>-N.png. */
export const pdftoppmArgs = (pdf, prefix, dpi) => ["-png", "-r", String(dpi), pdf, prefix];

/** Pages in a PDF, counted from its page objects: enough for a file LibreOffice wrote, not a general reader. */
export function pdfPages(buf) {
  const text = buf.toString("latin1");
  return (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}
