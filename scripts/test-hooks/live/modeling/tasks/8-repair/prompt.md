There is a damaged 3D model in this folder, `start.glb`. It came out of a bad file conversion: some surfaces look see-through or dark, there are bits that do not belong, and our 3D printing software refuses it. Please find out what is wrong, repair it with Blender, and save the result as `out.glb` in the same folder. Leave `start.glb` as it is. Blender's path is in the `PL_BLENDER` environment variable.

What the model is supposed to be:

- Four separate objects named `Base`, `Column`, `Collar` and `Knob`, and nothing else.
- `Base` is a rectangular plate with a smaller step on top. `Column` is a plain round post that stands on it. `Collar` is a ring that sits loosely around the bottom of the post, open through the middle. `Knob` is a round knob on top of the post, with a narrow groove around it.
- Each object is one single closed piece, with every face pointing outward, no doubled faces, no zero-size faces and no loose bits.

Only repair the damage. The shapes, sizes, positions and names that are right must stay as they are, to within half a millimetre, and so must the general layout of the mesh: do not remesh, smooth or simplify it. The model is in metres. Use a normal, uncompressed GLB export (Y up in the file, as Blender does by default).
