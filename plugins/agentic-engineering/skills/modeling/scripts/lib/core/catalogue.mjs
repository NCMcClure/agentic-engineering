// Every check there is, in the order a report lists them: what it is held to,
// the unit it is reported in, and what a brief may say about it. The checks
// themselves are in checks/; a profile, a brief and `requires` may name only
// what is here, so a misspelt id is an error and never a check that silently
// did not run.
//
//   hold   how the value meets its limit: "max", "min", "range", "same", or
//          "none" for one never measured here
//   unit   "mm", "mm2", "mm3", "%", "" for a count or a ratio
//   brief  the brief's own key for it, when `limits` is not the place
//   mesh   false for one that needs no geometry, so it is still judged when
//          the geometry cannot be read
export const CHECKS = Object.freeze({
  "mesh.closed": { hold: "max", unit: "", what: "edges with a triangle on one side only" },
  "mesh.manifold": { hold: "max", unit: "", what: "edges shared by more than two triangles" },
  "mesh.winding": { hold: "max", unit: "", what: "edges whose two triangles face opposite ways" },
  "mesh.outward": { hold: "max", unit: "", what: "closed shells that are inside out" },
  "mesh.shells": { hold: "same", unit: "", brief: "shells", what: "separate pieces of surface" },
  "mesh.shell-overlap": { hold: "max", unit: "mm", what: "how deep two closed shells run into each other" },
  "mesh.self-intersection": { hold: "none", unit: "", what: "triangles that pass through each other: a tool's adapter measures it, this checker does not" },
  "faces.count": { hold: "max", unit: "", brief: "triangles", what: "triangles, against the budget" },
  "faces.degenerate": { hold: "max", unit: "", what: "triangles with no area" },
  "faces.duplicate": { hold: "max", unit: "", what: "triangles on the same three points as another" },
  "normals.agree": { hold: "max", unit: "%", what: "area whose stored normals point away from its winding" },
  "size": { hold: "range", unit: "mm", brief: "size", what: "width, depth and height" },
  "volume": { hold: "range", unit: "mm3", brief: "volume", what: "the volume the closed shells hold" },
  "area": { hold: "range", unit: "mm2", brief: "area", what: "the surface area" },
  "unit": { hold: "range", unit: "mm", profile: true, what: "is the longest side a believable size, or the brief's times 10, 25.4 or 1000" },
  "up": { hold: "same", unit: "", profile: true, what: "the up axis, proved only by a brief whose height differs from its other sides" },
  "pivot": { hold: "max", unit: "mm", brief: "pivot", what: "how far the origin is from where the brief puts it" },
  "grid": { hold: "max", unit: "mm", brief: "grid", what: "how far the faces of the box are off the grid" },
  "wall": { hold: "min", unit: "mm", what: "the thinnest wall found by sampled lines" },
  "overhang": { hold: "max", unit: "%", what: "area that leans out past the angle, the face on the bed left out" },
  "bed.contact": { hold: "min", unit: "mm2", what: "area lying on the bed" },
  "stability": { hold: "min", unit: "mm", what: "how far inside its footprint the centre of mass falls" },
  "uv.present": { hold: "max", unit: "", what: "parts with no usable UVs" },
  "uv.range": { hold: "max", unit: "%", what: "area with a UV outside 0 to 1" },
  "uv.flipped": { hold: "max", unit: "%", what: "area whose UVs are mirrored" },
  "vertices.split": { hold: "max", unit: "", what: "stored vertices for each triangle" },
  "quads.share": { hold: "min", unit: "%", what: "faces that are quads, from an OBJ" },
  "quads.valence": { hold: "min", unit: "%", what: "inner vertices with four edges, from an OBJ" },
  "parts.names": { hold: "max", unit: "", brief: "parts", mesh: false, what: "named parts the brief asks for that are not there" },
  "parts.floating": { hold: "max", unit: "", what: "groups of shells that touch neither the bed nor the main body" },
  "contact": { hold: "range", unit: "mm", brief: "contacts", what: "two named parts meet: a gap is above 0, an overlap below" },
  "clearance": { hold: "range", unit: "mm", brief: "clearances", what: "two named parts keep their distance" },
  "insertion": { hold: "max", unit: "mm", brief: "insertions", what: "a part can come straight in to where it stands: 0 when free, else the widest circle that fits in the patch blocked across the path" },
});

/** The ids a brief may set under `limits`: a plain number is enough for them. */
export const LIMITABLE = Object.freeze(Object.entries(CHECKS).filter(([, c]) => (c.hold === "max" || c.hold === "min") && !c.brief).map(([id]) => id));
