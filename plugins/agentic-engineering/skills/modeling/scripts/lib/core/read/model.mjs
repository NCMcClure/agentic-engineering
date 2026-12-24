// What every reader returns, and the one entry that picks a reader:
//   { format, unit, up, upDeclared, uvTop, sharesVertices, named, parts,
//     groups, unreadable, warnings }
//   parts   [{ name, path, body, positions, triangles, vertices, uv, normals,
//             polygons, origin }]. positions are in millimetres in the file's
//           own axes; uv and normals are per triangle corner or null; body
//           says which parts are one surface and weld together; path is the
//           names of the nodes above it; polygons { starts, corners } only
//           from a format that keeps them.
//   unreadable [{ part, why }]  geometry the file holds and this reader cannot
//           open. One entry makes every geometry check unmeasured: numbers for
//           half a model would read as numbers for the model.
// A file that is broken, not merely beyond the reader, is an MdlError.
import fs from "node:fs";
import path from "node:path";
import { MdlError } from "../args.mjs";
import { frameOf, mmPer } from "../units.mjs";
import { readGltf } from "./gltf.mjs";
import { readObj } from "./obj.mjs";
import { readPly } from "./ply.mjs";
import { readStl } from "./stl.mjs";

/** Past this a file is refused rather than read into memory. */
export const BYTES_CAP = 1 << 30;
/** What can be checked, by extension. */
export const READABLE = Object.freeze([".glb", ".gltf", ".stl", ".obj", ".ply"]);

const READERS = { ".glb": readGltf, ".gltf": readGltf, ".stl": readStl, ".obj": readObj, ".ply": readPly };

/** The bytes of a file one of the readers takes, and what its reader made of them: { ext, bytes, raw }, still in the file's own numbers. */
export function readRaw(file, readers = READERS) {
  const ext = path.extname(file).toLowerCase();
  if (!READABLE.includes(ext)) throw new MdlError(`cannot read ${file}: this checker reads ${READABLE.join(", ")}${[".step", ".stp", ".fbx", ".blend", ".3mf"].includes(ext) ? "; export a GLB or an STL from the tool" : ""}`);
  let bytes;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new MdlError(`${file} is not a file`);
    if (stat.size > BYTES_CAP) throw new MdlError(`${file} is ${(stat.size / 2 ** 30).toFixed(1)} GiB; this checker reads up to 1 GiB`);
    bytes = fs.readFileSync(file);
  } catch (e) {
    if (e instanceof MdlError) throw e;
    throw new MdlError(`cannot read ${file}: ${e.code === "ENOENT" ? "no such file" : e.message}`);
  }
  try {
    return { ext, bytes, raw: (readers[ext] ?? READERS[ext])(bytes, file) };
  } catch (e) {
    if (e instanceof MdlError) throw new MdlError(`${file} is not a sound ${ext.slice(1).toUpperCase()} file: ${e.message}`);
    // A shape nobody thought of in a hostile file ends here: said plainly, never as a stack trace.
    if (e instanceof RangeError || e instanceof TypeError) throw new MdlError(`${file} is not a sound ${ext.slice(1).toUpperCase()} file: it could not be parsed (${e.message})`);
    throw e;
  }
}

/**
 * Read a model file. `unit` and `up` are what the caller says of a file that does not say itself; a GLB is metres and
 * +Y up by its specification, so naming another there is refused. `assume` is the profile's answer when nobody says.
 */
export function readModel(file, { unit = null, up = null, assume = { unit: "mm", up: "+Z" } } = {}) {
  const { ext, bytes, raw } = readRaw(file);
  if (raw.cloud) throw new MdlError(`${file} is a point cloud, ${raw.cloud} points and no faces, and this checker measures surfaces; mdl.mjs scan places one, and mdl.mjs fit takes it as --against`);
  if (raw.unit && unit && unit !== raw.unit) throw new MdlError(`--unit ${unit}: a ${ext.slice(1).toUpperCase()} file is in metres by its specification; scale the export instead`);
  if (raw.up && up && up !== raw.up) throw new MdlError(`--up ${up}: a ${ext.slice(1).toUpperCase()} file is +Y up by its specification; turn the export instead`);
  const model = { warnings: [], unreadable: [], ...raw, unit: raw.unit ?? unit ?? assume.unit, up: raw.up ?? up ?? assume.up, upDeclared: Boolean(raw.up), unitDeclared: Boolean(raw.unit ?? unit), bytes };
  frameOf(model.up);
  const mm = mmPer(model.unit);
  for (const p of model.parts) {
    for (let i = 0; i < p.positions.length; i++) {
      if (!Number.isFinite(p.positions[i])) throw new MdlError(`${file}: part '${p.name}' has a vertex position that is not a finite number`);
      p.positions[i] *= mm;
    }
    p.origin = p.origin?.map((v) => v * mm) ?? null;
  }
  if (!model.parts.length && !model.unreadable.length) throw new MdlError(`${file} holds no triangles`);
  return model;
}
