// A deck's default look in a repo pinned to a design system: the deck's roles
// read off the system's own tokens, with nobody mapping them by hand. Pure,
// and plain JavaScript, because two things run it: the studio's deck page (in
// the browser, on the text of the pin's token files) and the deck commands
// (in Node, for the notes they print and the colours a .pptx is written with).
//
// A pin (.agents/design.json) names token files: CSS that declares custom
// properties. Nothing in it says which token is the page and which the ink,
// so a role is found by the token's name: `--house-paper`, `--background` or
// `--color-bg` is the page. What the names do not give is said, role by role:
// a quiet ink or a hairline is mixed from the ink and the page the system did
// name, and a role with nothing to be made from takes a plain fallback. The
// house palette and the house faces are never the fallback: they are the look
// of a repo with no pin. A look's own `roles` still override every one.

/** What marks a rule or a media query as the dark theme's: [data-theme="dark"], .dark, (prefers-color-scheme: dark). */
const DARK = /dark/i;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Every custom property declared in the token files, first declaration
 * winning: { "--name": "raw value" }. Comments are dropped first. A
 * declaration inside a rule or a media query that says dark is the dark
 * theme's: left out unless `dark`, and then it wins over the plain one.
 * @param {Record<string, string>} files repo path to text
 * @param {{ dark?: boolean }} [options]
 */
export function tokensIn(files, { dark = false } = {}) {
  const plain = {}, darker = {};
  for (const text of Object.values(isObject(files) ? files : {})) {
    if (typeof text !== "string") continue;
    const css = text.replace(/\/\*[\s\S]*?\*\//g, "");
    // Walk the braces, keeping what opened each: a declaration is dark when anything around it says so.
    const open = [];
    let from = 0;
    const declare = (piece) => {
      const m = /^\s*(--[A-Za-z0-9_-]+)\s*:\s*([\s\S]+?)\s*$/.exec(piece);
      if (!m) return;
      const into = open.some((prelude) => DARK.test(prelude)) ? darker : plain;
      if (!Object.hasOwn(into, m[1])) into[m[1]] = m[2];
    };
    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      if (ch === "{") { open.push(css.slice(from, i)); from = i + 1; }
      else if (ch === ";" || ch === "}") { declare(css.slice(from, i)); if (ch === "}") open.pop(); from = i + 1; }
    }
    declare(css.slice(from));
  }
  return dark ? { ...plain, ...darker } : plain;
}

/** A token's value with var() followed to another token, at most a few steps; null when it ends nowhere. */
export function follow(tokens, name, seen = new Set()) {
  if (seen.has(name) || seen.size > 8 || !Object.hasOwn(tokens, name)) return null;
  seen.add(name);
  const value = tokens[name];
  const m = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*(.+))?\)$/.exec(value);
  if (!m) return value;
  return follow(tokens, m[1], seen) ?? (m[2] ? m[2].trim() : null);
}

/** The font families the token files declare with @font-face, lower-cased: the faces a page that loads those files can draw. */
export function fontFacesIn(files) {
  const found = new Set();
  for (const text of Object.values(isObject(files) ? files : {})) {
    if (typeof text !== "string") continue;
    for (const face of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
      const family = /font-family\s*:\s*([^;]+)/i.exec(face[1]);
      if (family) found.add(family[1].trim().replace(/^["']|["']$/g, "").toLowerCase());
    }
  }
  return found;
}

/** The names a token may carry for each role, most telling first, matched against the name with the system's prefix and a word like `color` taken off. */
export const ROLE_NAMES = Object.freeze({
  bg: ["background", "bg", "paper", "canvas", "page", "base", "bg-default", "bg-base", "surface-0"],
  surface: ["surface", "card", "panel", "raised", "elevated", "bg-raised", "bg-elevated", "bg-subtle", "surface-1", "popover"],
  ink: ["foreground", "fg", "ink", "text", "text-primary", "fg-default", "text-default", "on-background", "ink-1"],
  "ink-2": ["muted-foreground", "text-secondary", "text-muted", "fg-muted", "ink-muted", "ink-2", "foreground-muted", "secondary-text", "muted-fg"],
  "ink-3": ["text-tertiary", "fg-subtle", "ink-subtle", "ink-3", "foreground-subtle", "placeholder", "text-disabled"],
  rule: ["border", "rule", "divider", "hairline", "separator", "border-subtle", "border-default", "outline"],
  line: ["border-strong", "line", "input", "border-emphasis", "stroke"],
  accent: ["accent", "primary", "brand", "brand-primary", "accent-default", "highlight"],
  "accent-ink": ["accent-ink", "accent-text", "accent-strong", "accent-emphasis", "primary-text", "link"],
  "accent-soft": ["accent-soft", "accent-subtle", "accent-muted", "accent-weak", "accent-tint", "accent-bg", "primary-soft"],
  display: ["font-display", "font-heading", "font-headings", "font-title", "font-family-display", "font-family-heading", "display", "heading-font"],
  body: ["font-sans", "font-body", "font-text", "font-base", "font-family-sans", "font-family-body", "font-family", "font", "body-font", "sans"],
  mono: ["font-mono", "font-code", "font-family-mono", "mono", "code-font"],
  radius: ["radius", "radius-md", "radius-default", "radius-base", "rounded", "border-radius", "corner"],
  gutter: ["gutter", "page-gutter", "space-gutter"],
  gap: ["gap", "space-gap"],
});
export const COLOUR_ROLES = Object.freeze(["bg", "surface", "ink", "ink-2", "ink-3", "rule", "line", "accent", "accent-ink", "accent-soft"]);
export const FONT_ROLES = Object.freeze(["display", "body", "mono"]);
const LENGTH_ROLES = Object.freeze(["radius", "gutter", "gap"]);
/**
 * What a colour role the tokens do not name is made from: a share of one
 * named role in another. `surface` is the page itself, and the accent's ink
 * the accent.
 */
export const MIXES = Object.freeze({
  surface: ["bg", 1, "bg"],
  "ink-2": ["ink", 0.66, "bg"],
  "ink-3": ["ink", 0.46, "bg"],
  rule: ["ink", 0.14, "bg"],
  line: ["ink", 0.3, "bg"],
  "accent-ink": ["accent", 1, "accent"],
  "accent-soft": ["accent", 0.14, "bg"],
});
/** What a role takes when the tokens give nothing to make it from: never a house value. */
export const PLAIN = Object.freeze({
  accent: { role: "ink" },
  display: { role: "body" },
  body: "system-ui, sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
});
/** Leading words of a token's name that say what kind of token it is, not which. */
const CATEGORY = new Set(["color", "colour", "colors", "colours", "clr", "theme", "sys", "ds", "token", "tokens", "semantic"]);

const HSL_PARTS = /^\d+(?:\.\d+)?(?:deg)?[\s,]+\d+(?:\.\d+)?%[\s,]+\d+(?:\.\d+)?%$/;
const COLOURISH = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix)a?\(.*\)|[a-z]+)$/i;
const LENGTH = /^-?\d*\.?\d+(?:px|rem|em|pt)?$/;
/** Does a token's value fit a role's kind? A font is a family list, a radius a length, a colour anything a browser reads as one. */
function fits(role, value) {
  if (typeof value !== "string" || !value) return false;
  if (LENGTH_ROLES.includes(role)) return LENGTH.test(value);
  if (FONT_ROLES.includes(role)) return !LENGTH.test(value) && !/^(?:#|(?:rgb|hsl|oklch|oklab)a?\()/i.test(value) && !HSL_PARTS.test(value);
  return HSL_PARTS.test(value) || (COLOURISH.test(value) && !LENGTH.test(value));
}

/**
 * The deck's look as a pinned design system gives it.
 * @param {Record<string, string>} tokens custom properties, from tokensIn
 * @param {{ system?: string, faces?: Set<string> }} [about] the system's name
 *   for the notes, and the font families the token files declare themselves
 * @returns {{
 *   roles: Record<string, { token: string } | { mix: [string, number, string] } | { role: string } | string>,
 *   named: Record<string, string>, mixed: string[], plain: string[], missing: string[], notes: string[]
 * }} `roles` holds every role the system settles: `named` the ones a token
 *   gives (role to token name), `mixed` the ones made from those, `plain` the
 *   ones on a plain fallback, and `missing` the ones left to the kit's own
 *   value because nothing could be made (a system that names no page or no
 *   ink). `notes` says each group in a sentence, for deck check and deck shots.
 */
export function systemLook(tokens, { system = "the design system", faces = new Set() } = {}) {
  const all = Object.keys(isObject(tokens) ? tokens : {});
  // The system's own prefix: a first word most of its tokens share (--house-ink, --house-paper).
  const firsts = all.map((name) => name.replace(/^--/, "").split("-")[0]);
  const prefix = firsts.find((word) => firsts.filter((w) => w === word).length > all.length / 2 && all.length > 1) ?? null;
  /** A token's name as the role lists know it: lower case, the prefix and any category words taken off the front. */
  const plainName = (name) => {
    const words = name.replace(/^--/, "").toLowerCase().split("-").filter(Boolean);
    if (prefix && words.length > 1 && words[0] === prefix.toLowerCase()) words.shift();
    while (words.length > 1 && CATEGORY.has(words[0])) words.shift();
    return words.join("-");
  };
  const byPlain = new Map();
  for (const name of all) { const key = plainName(name); if (!byPlain.has(key)) byPlain.set(key, name); }

  const roles = {}, named = {}, mixed = [], plain = [], missing = [];
  for (const role of Object.keys(ROLE_NAMES)) {
    const hit = ROLE_NAMES[role].map((n) => byPlain.get(n)).find((name) => name && fits(role, follow(tokens, name) ?? ""));
    if (!hit) continue;
    named[role] = hit;
    // A token that holds the three parts of an hsl() colour is one only inside hsl().
    roles[role] = COLOUR_ROLES.includes(role) && HSL_PARTS.test(follow(tokens, hit) ?? "") ? `hsl(var(${hit}))` : { token: hit };
  }
  const has = (role) => Object.hasOwn(roles, role);
  // The accent before the roles made from it, the body face before the display face that falls back to it.
  for (const role of ["accent", "body", "mono", "display"]) {
    if (has(role)) continue;
    const fallback = PLAIN[role];
    if (isObject(fallback) && !has(fallback.role)) { if (COLOUR_ROLES.includes(role)) missing.push(role); continue; }
    roles[role] = fallback;
    plain.push(role);
  }
  for (const role of COLOUR_ROLES) {
    if (has(role)) continue;
    const mix = MIXES[role];
    if (mix && has(mix[0]) && has(mix[2])) { roles[role] = mix[0] === mix[2] ? { role: mix[0] } : { mix }; mixed.push(role); }
    else if (!missing.includes(role)) missing.push(role);
  }
  if (!has("display")) { roles.display = has("body") ? { role: "body" } : PLAIN.body; if (!plain.includes("display")) plain.push("display"); }

  const notes = [];
  const list = (items) => items.join(", ");
  if (!all.length) notes.push(`${system}'s token files declare no custom property: the deck is drawn in the kit's own look`);
  else {
    const given = Object.entries(named);
    if (given.length) notes.push(`the deck's look is ${system}'s: ${list(given.map(([role, token]) => `${role} from ${token}`))}`);
    if (mixed.length) notes.push(`${system}'s tokens name no ${list(mixed)}: each is mixed from the roles they do name (${list([...new Set(mixed.flatMap((role) => [MIXES[role][0], MIXES[role][2]]))])}). Name a token in look.roles to set one`);
    const said = (role) => (isObject(roles[role]) ? `${role} is the ${roles[role].role} role` : `${role} is ${roles[role]}`);
    if (plain.length) notes.push(`${system}'s tokens name no ${list(plain)}: ${list(plain.map(said))}, not the kit's own. Name a token in look.roles to set one`);
    if (missing.length) notes.push(`${system}'s tokens name nothing ${list(missing)} can be made from (a page and an ink are the least a look needs): the kit's own ${missing.length === 1 ? "value is" : "values are"} used for ${missing.length === 1 ? "it" : "them"}. Name a token in look.roles to set each`);
    // A face the token files do not declare is drawn only where the machine has it.
    const undeclared = FONT_ROLES.filter((role) => Object.hasOwn(named, role)).map((role) => [role, String(follow(tokens, named[role]) ?? "").split(",")[0].trim().replace(/^["']|["']$/g, "")]).filter(([, family]) => family && !faces.has(family.toLowerCase()));
    if (undeclared.length) notes.push(`${list([...new Set(undeclared.map(([, family]) => family))])}: the pin's token files declare no @font-face for ${undeclared.length === 1 ? "it" : "them"}, so the studio draws ${undeclared.length === 1 ? "it" : "them"} only where this machine has the font, and a browser substitutes where it does not. A deck mounted in the app (deck shots --url) loads the app's own fonts`);
  }
  return { roles, named, mixed, plain, missing, notes };
}

/** A settled role as a value CSS reads, with every other role named as its own custom property. */
export function cssOf(value) {
  if (typeof value === "string") return value;
  if (!isObject(value)) return null;
  if (typeof value.token === "string") return `var(${value.token})`;
  if (typeof value.role === "string") return `var(--pt-deck-${value.role})`;
  if (Array.isArray(value.mix)) return `color-mix(in oklab, var(--pt-deck-${value.mix[0]}) ${Math.round(value.mix[1] * 100)}%, var(--pt-deck-${value.mix[2]}))`;
  return null;
}

/**
 * The roles a system settles, as a look's `roles` holds them: a token stays
 * a token, and a mix or a fallback becomes the CSS that makes it. This is
 * what the studio's deck page lays under the deck's own look.
 */
export function systemRoles(tokens, about) {
  const out = {};
  for (const [role, value] of Object.entries(systemLook(tokens, about).roles)) {
    out[role] = isObject(value) && typeof value.token === "string" ? { token: value.token } : cssOf(value);
  }
  return out;
}
