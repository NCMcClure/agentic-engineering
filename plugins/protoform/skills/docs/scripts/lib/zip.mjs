// A small ZIP reader, Node standard library only: enough to read back a
// .pptx the builder wrote. It finds the end of central directory record,
// walks the central directory, and reads each entry from its local header:
// a stored entry (method 0) as it is, a deflated one (method 8) through
// zlib.inflateRawSync. ZIP64, encryption and spanned archives are refused
// with a message, never guessed at.
import zlib from "node:zlib";

const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
/** The end record is 22 bytes, and a comment after it at most 65535. */
const EOCD_MIN = 22, COMMENT_MAX = 0xffff;

export class ZipError extends Error {
  constructor(message) { super(message); this.name = "ZipError"; }
}

/**
 * Read an archive held in a Buffer.
 * @param {Buffer} buf
 * @returns {{ names: string[], has: (name: string) => boolean, read: (name: string) => Buffer, text: (name: string) => string }}
 */
export function readZip(buf) {
  if (!Buffer.isBuffer(buf)) throw new ZipError("readZip wants a Buffer");
  let end = -1;
  for (let i = buf.length - EOCD_MIN; i >= Math.max(0, buf.length - EOCD_MIN - COMMENT_MAX); i--) {
    if (buf.readUInt32LE(i) === EOCD) { end = i; break; }
  }
  if (end < 0) throw new ZipError("not a ZIP archive: no end of central directory record");
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const offset = buf.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff || size === 0xffffffff) throw new ZipError("a ZIP64 archive: not read here");
  if (offset + size > end) throw new ZipError("the central directory runs past the end record");

  const entries = new Map();
  let at = offset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== CENTRAL) throw new ZipError(`central directory entry ${n + 1} is not where the directory says`);
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const uncompressed = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString(flags & 0x800 ? "utf8" : "latin1", at + 46, at + 46 + nameLength);
    entries.set(name, { name, flags, method, compressed, uncompressed, local });
    at += 46 + nameLength + extraLength + commentLength;
  }

  const read = (name) => {
    const e = entries.get(name);
    if (!e) throw new ZipError(`no entry '${name}' in the archive`);
    if (e.flags & 0x1) throw new ZipError(`entry '${name}' is encrypted`);
    if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== LOCAL) throw new ZipError(`entry '${name}' has no local header where the directory says`);
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.compressed);
    if (data.length !== e.compressed) throw new ZipError(`entry '${name}' runs past the end of the archive`);
    if (e.method === 0) return Buffer.from(data);
    if (e.method === 8) return zlib.inflateRawSync(data);
    throw new ZipError(`entry '${name}' uses compression method ${e.method}: only stored (0) and deflated (8) are read`);
  };
  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    read,
    text: (name) => read(name).toString("utf8"),
  };
}
