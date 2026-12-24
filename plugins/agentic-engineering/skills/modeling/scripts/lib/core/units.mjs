// Units and axes. Everything is measured in millimetres and reported in
// millimetres, whatever the file or the brief is written in: one unit inside
// means no check can compare a metre with a millimetre.
import { MdlError } from "./args.mjs";

/** Millimetres in one of each unit a file or a brief may use. */
export const MM = Object.freeze({ mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 });
/** The up axes a file may have. */
export const UPS = Object.freeze(["+X", "-X", "+Y", "-Y", "+Z", "-Z"]);

export function mmPer(unit, who = "the unit") {
  if (!Object.hasOwn(MM, unit)) throw new MdlError(`${who} is '${unit}'; use one of ${Object.keys(MM).join(", ")}`);
  return MM[unit];
}

/**
 * Which coordinate is width, depth and height for an up axis. Width is X unless X is up, and depth is the axis left
 * over, so one brief describes the same chair in a Z-up STL and in a Y-up GLB.
 */
export function frameOf(up, who = "the up axis") {
  if (!UPS.includes(up)) throw new MdlError(`${who} is '${up}'; use one of ${UPS.join(", ")}`);
  const h = "XYZ".indexOf(up[1]);
  const [w, d] = h === 0 ? [1, 2] : h === 1 ? [0, 2] : [0, 1];
  return { up, h, w, d, sign: up[0] === "-" ? -1 : 1 };
}

const TO_Z_UP = {
  "+Z": (x, y, z) => [x, y, z], "-Z": (x, y, z) => [x, -y, -z], "+Y": (x, y, z) => [x, -z, y],
  "-Y": (x, y, z) => [x, z, -y], "+X": (x, y, z) => [y, z, x], "-X": (x, y, z) => [y, -z, -x],
};
/** The turn that brings a file's up axis to +Z, never a mirror: a GLB's (x, y, z) is a tool's (x, -z, y). */
export const toZUp = (up) => TO_Z_UP[frameOf(up).up];

/** A number for a report: six significant digits, no noise from the last bits, never -0. */
export function round(v) {
  return typeof v === "number" && Number.isFinite(v) ? Number(v.toPrecision(6)) + 0 : v;
}

/** A point as a report writes it. */
export const at = (p) => `${[p[0], p[1], p[2]].map((v) => Number(v.toFixed(3)) + 0).join(", ")} mm`;
