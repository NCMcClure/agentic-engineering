// A deck's look as a .pptx needs it: concrete colours (hex, no '#') and font
// names. Pure: the deck's `look`, the repo's design pin, and the text of the
// pin's token files go in; colours, fonts, sizes and notes come out.
//
// A role is a literal ("#ff5a1f", "rgb(255 90 31)", "Inter, sans-serif") or a
// token, { "token": "--name" }. A token is looked up in the pin's token files
// (custom property declarations, following var() to another one); when the
// repo is not pinned, or the token is not found or is not a colour, the role
// takes the kit's default and a note says so. A file has no tokens of its own.
// A dark deck takes a token's dark declaration (one inside a rule or a media
// query that says dark) when the token files have one, and a light deck
// never does.
//
// `shape` is the web deck's alone: a .pptx has square corners, and a note
// says so when the look asks for others.
//
// `family`, `ground`, `titling` and `mark` are the web deck's too: they choose
// among the kit's layouts, and a .pptx keeps its own, dressed in the look's
// colours and fonts. A note says so when the look sets one.
//
// In a pinned repo the look starts as the system's: the roles its tokens
// name, and the ones mixed from those (app/src/system-look.mjs, which the
// studio's deck page runs too), under whatever the deck's own look sets. A
// .pptx carries a colour as a value, so a token is resolved to hex here; it
// carries a font as a name only, so the system's face is drawn where the
// machine that opens the file has it.
//
// Fonts are named as the deck asks: the first family in a stack that is not
// a generic keyword. LibreOffice substitutes a font it lacks, so its render
// can overstate or understate overflow; the notes always say so.

import { follow, fontFacesIn, systemLook, tokensIn } from "../../app/src/system-look.mjs";

export { follow, fontFacesIn, systemLook, tokensIn };

/** The kit's colours (kit.css, light and dark), by deck role. */
export const KIT_COLOURS = Object.freeze({
  light: Object.freeze({ bg: "F5F5F3", surface: "FFFFFF", ink: "171716", "ink-2": "5C5C58", "ink-3": "8E8E89", rule: "DCDCD7", line: "B4B4AE", accent: "F6571E", "accent-ink": "BE400C", "accent-soft": "FFE9DF" }),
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
/** How a title slide may be set. Left out or not one of these, it is the first: the kit's stylesheet centres a title slide. */
export const TITLE_SLIDES = Object.freeze(["center", "left", "band"]);
/** The keys of a look that choose among the web deck's layouts, grounds, titles and marks. */
export const KIND_KEYS = Object.freeze(["family", "ground", "titling", "mark"]);
/** Families a stack may end with that name no font a file can carry. */
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont", "inherit", "initial"]);
const NAMED = Object.freeze({ white: "FFFFFF", black: "000000", transparent: null });

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();

/** A CSS colour as six hex digits, or null when it is not one this reads (hex, rgb(), hsl(), white, black). */
export function hexOf(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (Object.hasOwn(NAMED, v)) return NAMED[v];
  let m = /^#([0-9a-f]{3,4})$/.exec(v);
  if (m) return m[1].slice(0, 3).split("").map((c) => c + c).join("").toUpperCase();
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(v);
  if (m) {
    const h = ((Number(m[1]) % 360) + 360) % 360, sat = Math.min(1, Number(m[2]) / 100), l = Math.min(1, Number(m[3]) / 100);
    const a = sat * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; return hex2(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return f(0) + f(8) + f(4);
  }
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
 * A candidate look over a deck's own: its keys win, and its roles join the
 * deck's roles. The same merge the studio's deck page makes (app/src/deck.tsx),
 * so a look dresses both targets alike. Neither argument is changed.
 */
export function mergeLook(base, over) {
  const b = isObject(base) ? base : {};
  if (!isObject(over)) return b;
  return { ...b, ...over, roles: { ...(isObject(b.roles) ? b.roles : {}), ...(isObject(over.roles) ? over.roles : {}) } };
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
  const own = isObject(l.roles) ? l.roles : {};
  const dark = l.dark === true;
  const defaults = KIT_COLOURS[dark ? "dark" : "light"];
  const tokens = isObject(pin) ? tokensIn(tokenFiles, { dark }) : {};
  // In a pinned repo the look starts as the system's: its roles under the deck's own.
  const system = isObject(pin) ? systemLook(tokens, { system: typeof pin.system === "string" && pin.system ? pin.system : "the design system", faces: fontFacesIn(tokenFiles) }) : null;
  const roles = { ...(system?.roles ?? {}), ...own };
  const notes = [];
  if (pinProblem) notes.push(`the design pin could not be read (${pinProblem}): token roles take the kit's defaults`);
  if (system) notes.push(...system.notes.filter((n) => !/the studio draws/.test(n)));

  /** A role's raw value: the literal, the token's value, another role's, or null with a note saying why. */
  const raw = (role, depth = 0) => {
    const value = Object.hasOwn(roles, role) ? roles[role] : undefined;
    if (value === undefined || depth > 4) return null;
    if (isObject(value) && typeof value.role === "string") return raw(value.role, depth + 1);
    if (isObject(value) && Array.isArray(value.mix)) {
      const [a, share, b] = value.mix;
      const one = hexOf(raw(a, depth + 1) ?? ""), other = hexOf(raw(b, depth + 1) ?? "");
      if (!one || !other) { notes.push(`${role} is mixed from ${a} and ${b}, and one of them is not a colour a .pptx can hold (hex, rgb or hsl): the kit's default is used`); return null; }
      return `#${[0, 2, 4].map((i) => hex2(parseInt(one.slice(i, i + 2), 16) * share + parseInt(other.slice(i, i + 2), 16) * (1 - share))).join("")}`;
    }
    if (isObject(value)) {
      const name = value.token;
      if (!isObject(pin)) { notes.push(`look.roles.${role} names the token ${name}, and the repo is not pinned to a design system: the kit's default is used`); return null; }
      const found = follow(tokens, name);
      if (found === null) { notes.push(`look.roles.${role}: the token ${name} is not in the pin's token files (${Object.keys(tokenFiles).join(", ") || "none read"}): the kit's default is used`); return null; }
      return found;
    }
    if (typeof value !== "string") return null;
    // hsl(var(--token)): the three parts a system keeps apart from the function.
    const parts = /^hsl\(var\((--[A-Za-z0-9_-]+)\)\)$/.exec(value);
    return parts ? `hsl(${follow(tokens, parts[1]) ?? ""})` : value;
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
    // A stack of generic families (system-ui, monospace) names no font: the .pptx's own default stands in, and the system's note has said the role was not named.
    if (value !== null && family === null && Object.hasOwn(own, role)) notes.push(`look.roles.${role} is ${JSON.stringify(value)}, which names no font a file can carry: ${KIT_FONTS[role]} is used`);
    fonts[role] = family ?? KIT_FONTS[role];
  }
  // What a look sets in kind is drawn by the kit's layouts, which a .pptx does not have.
  const kinds = KIND_KEYS.filter((key) => typeof l[key] === "string").map((key) => `look.${key}`);
  if (kinds.length) notes.push(`${kinds.length > 1 ? `${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)} are` : `${kinds[0]} is`} drawn by the web deck only: a .pptx keeps its own layouts, in the look's colours and fonts`);
  const defaulted = system ? [] : FONT_ROLES.filter((role) => !Object.hasOwn(roles, role));
  if (defaulted.length) notes.push(`the kit's own faces (Manrope, DM Mono) are the web deck's: a file cannot carry them, so the .pptx names ${[...new Set(defaulted.map((role) => KIT_FONTS[role]))].join(" and ")} where the look names no font`);
  if (typeof l.shape === "string" && l.shape !== "square") notes.push(`look.shape is ${JSON.stringify(l.shape)}: corners are drawn by the web deck only, and a .pptx has square ones`);
  // A system's face is a web font as often as not: the file names it and cannot carry it.
  const fromSystem = system ? FONT_ROLES.filter((role) => !Object.hasOwn(own, role) && Object.hasOwn(system.named, role)).map((role) => fonts[role]) : [];
  if (fromSystem.length) notes.push(`${[...new Set(fromSystem)].join(", ")}: a .pptx names a font and cannot embed one, so the system's face is drawn only where the machine that opens the file has it`);
  const named = [...new Set(Object.values(fonts))];
  notes.push(`fonts named in the file: ${named.join(", ")}. LibreOffice substitutes a font it lacks, so its render can overstate or understate overflow; the person's PowerPoint draws with what their machine has`);
  return {
    colours, fonts,
    scale: typeof l.scale === "number" && Number.isFinite(l.scale) && l.scale > 0 ? l.scale : 1,
    shape: typeof l.shape === "string" ? l.shape : "soft",
    titleSlide: TITLE_SLIDES.includes(l.titleSlide) ? l.titleSlide : TITLE_SLIDES[0],
    dark, notes,
  };
}
