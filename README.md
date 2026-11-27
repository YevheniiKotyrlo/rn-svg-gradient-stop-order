# react-native-svg: a gradient's stops are sorted by offset and left unclamped

`repro.mjs` downloads react-native-svg at a commit (the head of `main` unless one is named), bundles its `src/lib/extract/extractGradient.ts` with esbuild, `react-native` replaced by a `processColor` that knows `red`, `blue` and `lime`, and hands it a `LinearGradient`'s stops as React elements:

1. offsets `0`, `1`, `0.5` (red, blue, lime): SVG 2 keeps document order and raises the third offset to 1;
2. offsets `-0.5`, `1.5` (red, blue): SVG 2 clamps them to 0 and 1.

`sh ./run.sh` installs esbuild and React and runs it. It exits 1 while the gradient `extractGradient` returns leaves document order or an offset outside 0 to 1, 0 once it keeps SVG 2's order and clamping, and 2 when a step fails.
