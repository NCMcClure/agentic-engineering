// One modeling task in the running app, from the first look to the end. The
// app takes one task at a time and holds it for five idle minutes, so whatever
// happens inside, an error, a timeout or Ctrl-C, the task is ended.
import { MdlError } from "../core/args.mjs";
import { connect, DEFAULT_URL, Lost, loopback, URL_VARIABLE } from "./client.mjs";

/** Time kept for ending the task after the run's own time is spent. */
const LAST_CALLS_MS = 5000;

export const addressOf = (url) => url ?? process.env[URL_VARIABLE] ?? DEFAULT_URL;
export const howToStart = (address) => `Plasticity is not listening at ${address}. Open it, and switch on Preferences, Network, MCP Server`;

/** What keeps the app from taking a job now, or null. */
export function busy(status) {
  if (status.activeCommand) return `a command is active in Plasticity (${status.activeCommand}); finish or cancel it, then run again`;
  if (status.queued) return `Plasticity has ${status.queued} other request(s) queued; run again when it is idle`;
  return null;
}

/**
 * Connect, look, begin a task, do `work(task)`, and end the task. `work` returns the verb's result; a call that was lost
 * in it becomes ran:false. The task has `first` (the status everything was judged on), `status()`, `execute()` and `warnings`.
 */
export async function withTask({ url, timeoutMs, tool }, title, work) {
  const address = addressOf(url), stopper = new AbortController(), until = Date.now() + timeoutMs, warnings = [];
  loopback(address);
  const left = () => ({ timeoutMs: Math.max(1, until - Date.now()), signal: stopper.signal });
  const stop = () => stopper.abort();
  // `once`: a second Ctrl-C ends the process the usual way, should the app not answer the last calls.
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let app = null, taskId = null, asked = false;
  try {
    let first;
    try {
      app = await connect(address, { ...left(), timeoutMs: Math.min(10_000, timeoutMs) });
      first = await app.call("status", {}, left());
      if (first.failed || !first.revision) throw new MdlError(`Plasticity did not give its status: ${first.error ?? "no revision in the reply"}`);
      const why = busy(first);
      if (why) throw new MdlError(why);
      asked = true;
      const begun = await app.call("beginTask", { title }, left());
      if (begun.failed || !begun.taskId) {
        asked = false;
        throw new MdlError(`Plasticity did not begin a task: ${begun.error ?? "no task id in the reply"} One task runs at a time; nothing was done`);
      }
      taskId = begun.taskId;
    } catch (e) {
      if (!(e instanceof Lost)) throw e;
      throw new MdlError(e.why === "refused" ? howToStart(address) : `${e.message}. Nothing was run${asked ? "; a task may have begun, and the app drops it after five idle minutes" : ""}`);
    }
    const task = {
      first, warnings,
      status: () => app.call("status", {}, left()),
      /** Run code; `preview` has to be said each time, since the app commits when it is left out. */
      execute(code, { preview, expectedRevision, description }) {
        if (typeof preview !== "boolean" || !expectedRevision) throw new Error("execute needs preview and expectedRevision");
        return app.call("execute", { taskId, code, preview, expectedRevision, description }, left());
      },
      /** The status on a new connection, for after one was lost; null when there is none. */
      async statusAgain() {
        let fresh = null;
        try {
          fresh = await connect(address, { timeoutMs: LAST_CALLS_MS });
          const s = await fresh.call("status", {}, { timeoutMs: LAST_CALLS_MS });
          return s.failed ? null : s;
        } catch { return null; } finally { await fresh?.close(); }
      },
    };
    try {
      const result = await work(task);
      warnings.push(...(result.warnings ?? []));
      // The same list, not a copy: ending the task below may still add to it.
      return { ...result, tool, warnings };
    } catch (e) {
      if (!(e instanceof Lost)) throw e;
      return { tool, warnings, ran: false, error: `${e.message}. It was a preview, which the app rolls back, so the document is not changed by it${e.why === "timeout" ? "; the app cannot be told to stop, and may still be working" : ""}` };
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    if (taskId) {
      const last = { timeoutMs: LAST_CALLS_MS }, end = async (c) => { const r = await c.call("endTask", { taskId }, last); if (r.failed) throw new Error(r.error); };
      let ended = await end(app).then(() => true, () => false);
      if (!ended) {
        // The session may have gone with the connection; the task id is good in a new one.
        const fresh = await connect(address, last).catch(() => null);
        if (fresh) { ended = await end(fresh).then(() => true, () => false); await fresh.close(); }
      }
      if (!ended) warnings.push("Plasticity did not confirm that the task has ended; it ends one by itself after five idle minutes");
    }
    await app?.close();
  }
}
