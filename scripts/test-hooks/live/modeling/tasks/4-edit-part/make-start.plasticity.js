// Body of one Plasticity `execute` call that writes the supplied start.step.
// Before sending it, replace __OUT_PATH__ with an absolute, forward-slash path
// that does not exist yet: exports never overwrite. Metres. A preview is enough.
// makeBoxes and makeCylinders put the centre of the base on each origin.
// Expected afterwards, in millimetres: one body, volume 112131.92, bounds
// 0,0,0 to 120,80,35, no faults. After a re-import ev.boxes reads 35.38 high; the surface does not.
const at = (...origins) => ({ origins, zAxes: axes.Z, xAxes: axes.X });
const Union = { operations: enums.OperationType.Union };

const plate = op.makeBoxes(0.12, 0.08, 0.01, at(0.06, 0.04, 0)).results;
const boss = op.makeCylinders(0.02, 0.03, at(0.045, 0.04, 0.005)).results;
let part = op.boolean(plate, boss, Union).results;

const cut = (tool) => { part = op.boolean(part, tool).results; };
cut(op.makeCylinders(0.01, 0.037, at(0.045, 0.04, -0.001)).results); // bore, diameter 20, through
for (const x of [0.012, 0.108]) {
  for (const y of [0.012, 0.068]) cut(op.makeCylinders(0.004, 0.012, at(x, y, -0.001)).results); // corner holes, diameter 8
}
cut(op.makeBoxes(0.018, 0.03, 0.005, at(0.089, 0.04, 0.006)).results); // pocket, X 80 to 98, Y 25 to 55, 4 deep
cut(op.makeCylinders(0.0025, 0.007, at(0.075, 0.012, 0.004)).results); // blind hole, diameter 5, 6 deep

const report = {
  bodies: part.length,
  volume_mm3: Array.from(ev.massProperties(part, 1).amounts, (v) => v * 1e9),
  bounds_mm: Array.from(ev.boxes(part).bboxes, (v) => v * 1e3),
  faults: ev.faults(part).states,
};
io.export("__OUT_PATH__", part);
return report;
