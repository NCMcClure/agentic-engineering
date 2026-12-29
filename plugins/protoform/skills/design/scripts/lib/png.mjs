// PNG decode and encode: lib/png.mjs at the plugin's root, shared with the
// other areas. Here its error becomes this area's, so the CLI still ends in one
// sentence and exit 2.
import * as png from "../../../../lib/png.mjs";
import { PlError } from "./args.mjs";

export { crc32, isPng } from "../../../../lib/png.mjs";

const asPl = (fn) => (...args) => {
  try { return fn(...args); } catch (e) { throw e instanceof png.PngError ? new PlError(e.message) : e; }
};
export const decodePng = asPl(png.decodePng);
export const encodePng = asPl(png.encodePng);
