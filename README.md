# react-native-svg: a gradient's stops are sorted by offset

`repro.mjs` downloads react-native-svg at a commit (the head of `main` unless one is named), bundles its `src/lib/extract/extractGradient.ts` with esbuild, `react-native` replaced by a `processColor` that knows `red`, `blue` and `lime`, and hands it a `LinearGradient`'s stops as React elements: offsets `0`, `1`, `0.5` (red, blue, lime), which SVG 2 keeps in document order, the third raised to 1.

`sh ./run.sh` installs esbuild and React and runs it. It exits 1 while the gradient `extractGradient` returns differs from SVG 2's `0 red, 1 blue, 1 lime`, 0 once it matches, and 2 when a step fails.
