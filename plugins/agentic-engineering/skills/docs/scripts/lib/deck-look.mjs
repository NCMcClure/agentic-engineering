// A deck's look as a .pptx needs it: concrete colours (hex, no '#') and font
// names. Pure: the deck's `look`, the repo's design pin, and the text of the
// pin's token files go in; colours, fonts, sizes and notes come out.
//
// A role is a literal ("#ff5a1f", "rgb(255 90 31)", "Inter, sans-serif") or a
// token, { "token": "--name" }. A token is looked up in the pin's token files
// (custom property declarations, following var() to another one); when the
// repo is not pinned, or the token is not found or is not a colour, the role
// takes the kit's default and a note says so. A file has no tokens of its own.
//
// Fonts are named as the deck asks: the first family in a stack that is not
// a generic keyword. LibreOffice substitutes a font it lacks, so its render
// can overstate or understate overflow; the notes always say so.

/** The kit's colours (kit.css, light and dark), by deck role. */
export const KIT_COLOURS = Object.freeze({
  light: Object.freeze({ bg: "F5F5F3", surface: "FFFFFF", ink: "171716", "ink-2": "5C5C58", "ink-3": "8E8E89", rule: "DCDCD7", line: "B4B4AE", accent: "FF5A1F", "accent-ink": "C2410C", "accent-soft": "FFE9DF" }),
  dark: Object.freeze({ bg: "0E0E0F", surface: "1E1E20", ink: "F1F1EE", "ink-2": "A3A39D", "ink-3": "74746F", rule: "262628", line: "47474A", accent: "FF6B2C", "accent-ink": "FF8A57", "accent-soft": "3A1C10" }),
});
/**
 * The fonts a .pptx uses when the deck names none. The kit's web fonts are
 * not on a machine that opens the file, so the defaults are ones Office ships
 * and LibreOffice renders at the same widths (Liberation Sans and Mono).
 */
export const KIT_FONTS = Object.freeze({ display: "Arial", body: "Arial", mono: "Courier New" });
export const COLOUR_ROLES = Object.freeze(Object.keys(KIT_COLOURS.light));
export const FONT_ROLES = Object.freeze(Object.keys(KIT_FONTS));
/** Families a stack may end with that name no font a file can carry. */
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont", "inherit", "initial"]);
const NAMED = Object.freeze({ white: "FFFFFF", black: "000000", transparent: null });

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();

/** A CSS colour as six hex digits, or null when it is not one this reads (hex, rgb(), white, black). */
export function hexOf(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (Object.hasOwn(NAMED, v)) return NAMED[v];
  let m = /^#([0-9a-f]{3,4})$/.exec(v);
  if (m) return m[1].slice(0, 3).split("").map((c) => c + c).join("").toUpperCase();
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^rgba?\(\s*([\d.]+)(%?)[\s,]+([\d.]+)(%?)[\s,]+([\d.]+)(%?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(v);
  if (m) return [[m[1], m[2]], [m[3], m[4]], [m[5], m[6]]].map(([n, pct]) => hex2(pct ? (Number(n) * 255) / 100 : Number(n))).join("");
  return null;
}

/** The first family of a font stack that a file can name, or null. */
export function familyOf(value) {
  if (typeof value !== "string") return null;
  for (const raw of value.split(",")) {
    const name = raw.trim().replace(/^["']|["']$/g, "").trim();
    if (name && !GENERIC.has(name.toLowerCase()) && !/^var\(/.test(name)) return name;
  }
  return null;
}

/**
 * Every custom property declared in the token files, first declaration
 * winning: { "--name": "raw value" }. Comments are dropped first.
 * @param {Record<string, string>} files repo path to text
 */
export function tokensIn(files) {
  const out = {};
  for (const text of Object.values(isObject(files) ? files : {})) {
    if (typeof text !== "string") continue;
    const plain = text.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of plain.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;}]+)/g)) if (!Object.hasOwn(out, m[1])) out[m[1]] = m[2].trim();
  }
  return out;
}

/** A token's value with var() followed to another token, at most a few steps; null when it ends nowhere. */
function follow(tokens, name, seen = new Set()) {
  if (seen.has(name) || seen.size > 8 || !Object.hasOwn(tokens, name)) return null;
  seen.add(name);
  const value = tokens[name];
  const m = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*(.+))?\)$/.exec(value);
  if (!m) return value;
  return follow(tokens, m[1], seen) ?? (m[2] ? m[2].trim() : null);
}

/**
 * The concrete look a .pptx is written with.
 * @param {object | undefined} look the deck's look
 * @param {{ pin?: object | null, pinProblem?: string | null, tokenFiles?: Record<string, string> }} [where]
 *   `tokenFiles` is the text of each file the pin's `tokens` names, read by the caller.
 * @returns {{ colours: Record<string, string>, fonts: Record<string, string>, scale: number, shape: string, titleSlide: string, dark: boolean, notes: string[] }}
 */
export function resolveLook(look, { pin = null, pinProblem = null, tokenFiles = {} } = {}) {
  const l = isObject(look) ? look : {};
  const roles = isObject(l.roles) ? l.roles : {};
  const dark = l.dark === true;
  const defaults = KIT_COLOURS[dark ? "dark" : "light"];
  const tokens = isObject(pin) ? tokensIn(tokenFiles) : {};
  const notes = [];
  if (pinProblem) notes.push(`the design pin could not be read (${pinProblem}): token roles take the kit's defaults`);

  /** A role's raw value: the literal, or the token's value, or null with a note saying why. */
  const raw = (role) => {
    const value = roles[role];
    if (value === undefined) return null;
    if (isObject(value)) {
      const name = value.token;
      if (!isObject(pin)) { notes.push(`look.roles.${role} names the token ${name}, and the repo is not pinned to a design system: the kit's default is used`); return null; }
      const found = follow(tokens, name);
      if (found === null) { notes.push(`look.roles.${role}: the token ${name} is not in the pin's token files (${Object.keys(tokenFiles).join(", ") || "none read"}): the kit's default is used`); return null; }
      return found;
    }
    return typeof value === "string" ? value : null;
  };

  const colours = {};
  for (const role of COLOUR_ROLES) {
    const value = raw(role);
    const hex = value === null ? null : hexOf(value);
    if (value !== null && hex === null) notes.push(`look.roles.${role} is ${JSON.stringify(value)}, not a colour a .pptx can hold (hex or rgb): the kit's default is used`);
    colours[role] = hex ?? defaults[role];
  }
  const fonts = {};
  for (const role of FONT_ROLES) {
    const value = raw(role);
    const family = value === null ? null : familyOf(value);
    if (value !== null && family === null) notes.push(`look.roles.${role} is ${JSON.stringify(value)}, which names no font a file can carry: ${KIT_FONTS[role]} is used`);
    fonts[role] = family ?? KIT_FONTS[role];
  }
  const named = [...new Set(Object.values(fonts))];
  notes.push(`fonts named in the file: ${named.join(", ")}. LibreOffice substitutes a font it lacks, so its render can overstate or understate overflow; the person's PowerPoint draws with what their machine has`);
  return {
    colours, fonts,
    scale: typeof l.scale === "number" && Number.isFinite(l.scale) && l.scale > 0 ? l.scale : 1,
    shape: typeof l.shape === "string" ? l.shape : "soft",
    titleSlide: typeof l.titleSlide === "string" ? l.titleSlide : "left",
    dark, notes,
  };
}
