// A small client for the MCP server inside Plasticity: streamable HTTP, one
// session header, and replies that are plain JSON or a server-sent event.
//
// It talks to this machine and nothing else. The app runs any script it is
// sent, so an address that is not loopback is refused before a byte leaves,
// and a redirect is never followed.
//
// node:http and not fetch: fetch gives up on a reply's headers after five
// minutes whatever it is told, and a long script answers later than that.
import http from "node:http";
import { MdlError } from "../core/args.mjs";

export const DEFAULT_URL = "http://127.0.0.1:8982";
export const URL_VARIABLE = "MDL_PLASTICITY_URL";
const SERVER = "plasticity-codemode", PROTOCOL = "2025-06-18";
/** The most a reply may weigh: a string in Node ends at about 512 MB, and a mesh under the triangle cap is far below this. */
const MOST_BYTES = 256 * 1024 * 1024;

/**
 * The call did not come back with an answer. `why` is "refused" (nothing listened, so nothing was sent), "dropped",
 * "timeout" or "stopped"; after any but the first, whether the app did the work is unknown.
 */
export class Lost extends Error {
  constructor(why, message) {
    super(message);
    this.name = "Lost";
    this.why = why;
  }
}

/** The server's address, held to loopback; exit 2 for any other. */
export function loopback(address = DEFAULT_URL) {
  let url;
  try { url = new URL(address); } catch { throw new MdlError(`${URL_VARIABLE} is not an address: '${address}'`); }
  if (url.protocol !== "http:") throw new MdlError(`Plasticity's server speaks plain http on this machine, got '${address}'`);
  if (!["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) throw new MdlError(`'${url.hostname}' is not this machine: Plasticity runs any script it is sent, so only 127.0.0.1, ::1 and localhost are used`);
  if (url.username || url.password) throw new MdlError("the address must hold no user name or password");
  return url;
}

function post(url, headers, text, { timeoutMs, signal, method = "POST", wanted = null }) {
  return new Promise((resolve, reject) => {
    let done = false, timer = null, req = null;
    const settle = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      req?.destroy();
      fn(value);
    };
    const lose = (why, message) => settle(reject, new Lost(why, message));
    const stop = () => lose("stopped", "the run was stopped");
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop);
    timer = setTimeout(() => lose("timeout", `Plasticity did not answer within ${Math.round(timeoutMs / 100) / 10} s`), Math.max(1, timeoutMs));
    req = http.request({ host: url.hostname.replace(/^\[|\]$/g, ""), port: url.port || 80, path: url.pathname + url.search, method, agent: false,
      headers: { accept: "application/json, text/event-stream", ...(text === null ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(text) }), ...headers } });
    req.on("error", (e) => (e.code === "ECONNREFUSED" ? lose("refused", `nothing is listening at ${url.origin}`) : lose("dropped", `the connection to Plasticity broke: ${e.message || e.code}`)));
    req.on("response", (res) => {
      const chunks = [], events = /text\/event-stream/i.test(res.headers["content-type"] ?? "");
      let bytes = 0, seen = "";
      const finish = (body) => settle(resolve, { status: res.statusCode, headers: res.headers, body });
      if (events) res.setEncoding("utf8");
      res.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > MOST_BYTES) return lose("dropped", `the reply is over ${MOST_BYTES / 1024 / 1024} MB; ask for fewer triangles`);
        if (!events) return void chunks.push(chunk);
        // An event stream may stay open after the answer, so each whole event is looked at as it lands.
        seen += chunk;
        const parts = seen.split(/\r?\n\r?\n/);
        seen = parts.pop();
        for (const part of parts) { const found = eventOf(part, wanted); if (found) return finish(found); }
      });
      res.on("end", () => finish(events ? eventOf(seen, wanted) : Buffer.concat(chunks).toString("utf8")));
      res.on("error", (e) => lose("dropped", `the connection to Plasticity broke while it answered: ${e.message}`));
      res.on("aborted", () => lose("dropped", "the connection to Plasticity broke while it answered"));
    });
    req.end(text ?? undefined);
  });
}

/** The JSON-RPC answer to `wanted` inside one event, as text, or null: a progress note is an event too. */
function eventOf(event, wanted) {
  const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
  if (!data) return null;
  try { return JSON.parse(data).id === wanted ? data : null; } catch { return null; }
}

/** Open a session with the app. Returns { call(tool, args, { timeoutMs, signal }), close(), server }. */
export async function connect(address, { timeoutMs = 10_000, signal } = {}) {
  const url = loopback(address);
  let session = null, id = 0;
  const send = async (method, params, options, notify = false) => {
    const mine = notify ? null : ++id;
    const reply = await post(url, { "mcp-protocol-version": PROTOCOL, ...(session ? { "mcp-session-id": session } : {}) }, JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id: mine }), method, params }), { ...options, wanted: mine });
    if (reply.status >= 300 && reply.status < 400) throw new MdlError(`the server at ${url.origin} answered with a redirect, which is not followed`);
    session = reply.headers["mcp-session-id"] ?? session;
    if (notify) return null;
    let message = null;
    try { message = JSON.parse(reply.body); } catch { /* said below, with the status */ }
    if (message?.error) throw new Lost("dropped", `Plasticity's server refused '${method}': ${message.error.message ?? JSON.stringify(message.error)}`);
    if (reply.status !== 200 || message?.result === undefined) throw new Lost("dropped", `Plasticity's server gave no answer to '${method}' (HTTP ${reply.status})`);
    return message.result;
  };
  const hello = await send("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "agentic-engineering-modeling", version: "1" } }, { timeoutMs, signal });
  if (hello.serverInfo?.name !== SERVER) throw new MdlError(`the server at ${url.origin} calls itself '${hello.serverInfo?.name ?? "nothing"}', not '${SERVER}', so it is left alone`);
  await send("notifications/initialized", {}, { timeoutMs, signal }, true);
  return {
    server: { name: hello.serverInfo.name, version: hello.serverInfo.version ?? null },
    /** One tool call: the reply's JSON, its pictures as buffers, and `failed`. An error the tool reports is data, not a throw. */
    async call(name, args, options) {
      const result = await send("tools/call", { name, arguments: args }, options), content = result.content ?? [];
      const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
      let reply;
      try { reply = JSON.parse(text); } catch { reply = { error: text.trim().slice(0, 2000) || `'${name}' answered with nothing` }; }
      return { ...reply, failed: result.isError === true || reply.error !== undefined, images: content.filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64")) };
    },
    /** Let the server forget the session. A courtesy: it expires by itself. */
    async close() {
      if (session) await post(url, { "mcp-session-id": session }, null, { timeoutMs: 2000, method: "DELETE" }).catch(() => {});
    },
  };
}
