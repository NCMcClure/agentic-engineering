// The tools an adapter exists for: a table, not a folder scan, so a stray
// directory never becomes a tool and a missing file is said by name.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MdlError } from "./args.mjs";
import { validateAdapter } from "./contract.mjs";

const LIB = path.join(import.meta.dirname, "..");
/** Tool name to its adapter file. A new tool is one line here and one file there. */
export const ADAPTERS = Object.freeze({
  blender: path.join(LIB, "blender", "adapter.mjs"),
  plasticity: path.join(LIB, "plasticity", "adapter.mjs"),
});

/** Load one adapter and hold it to the contract; exit 2 for an unknown tool or one whose file is not there. */
export async function loadAdapter(name, table = ADAPTERS) {
  if (!name) throw new MdlError(`name the tool: ${Object.keys(table).join(", ")}`);
  if (!Object.hasOwn(table, name)) throw new MdlError(`no adapter for '${name}'; there is one for ${Object.keys(table).join(", ")}`);
  if (!fs.existsSync(table[name])) throw new MdlError(`the ${name} adapter is not installed: scripts/lib/${name}/adapter.mjs is missing from this copy of the plugin`);
  const mod = await import(pathToFileURL(table[name]).href);
  return validateAdapter(mod.adapter, name);
}

/** The verb of an adapter, or exit 2 with the adapter's own reason. */
export function needVerb(adapter, verb) {
  const v = adapter.verbs[verb];
  if (v.unsupported) throw new MdlError(`${adapter.title} does not do '${verb}': ${v.unsupported}`);
  return v;
}
