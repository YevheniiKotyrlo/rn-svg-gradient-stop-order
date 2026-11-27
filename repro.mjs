// Downloads react-native-svg at a commit (main's head unless one is named), bundles its
// src/lib/extract/extractGradient.ts with esbuild, react-native replaced by a processColor that knows three colours,
// and hands it a LinearGradient's stops as React elements: offsets 0, 1, 0.5 (red, blue, lime), and -0.5, 1.5.
// Exits 1 while the gradient it returns leaves document order or an offset outside 0 to 1, 0 once it keeps SVG 2's
// order and clamping, 2 when a step fails.
// Usage: node repro.mjs [<commit> | a folder holding react-native-svg's sources to read instead]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const colors = { red: 0xffff0000, blue: 0xff0000ff, lime: 0xff00ff00 };
const names = Object.fromEntries(Object.entries(colors).map(([name, value]) => [value & 0x00ffffff, name]));

async function sources(argument, work) {
  if (argument && existsSync(argument)) return { root: argument, commit: `the sources in ${argument}` };
  let commit = argument;
  if (!commit) {
    const response = await fetch('https://api.github.com/repos/software-mansion/react-native-svg/commits/main', {
      headers: { Accept: 'application/vnd.github.sha' },
    });
    if (!response.ok) throw new Error(`reading main's head: HTTP ${response.status}`);
    commit = (await response.text()).trim();
  }
  const response = await fetch(`https://codeload.github.com/software-mansion/react-native-svg/tar.gz/${commit}`);
  if (!response.ok) throw new Error(`downloading ${commit}: HTTP ${response.status}`);
  const archive = path.join(work, 'svg.tar.gz');
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  execFileSync('tar', ['-xzf', 'svg.tar.gz'], { cwd: work });
  return { root: path.join(work, `react-native-svg-${commit}`), commit };
}

async function main() {
  const work = mkdtempSync(path.join(os.tmpdir(), 'svg-gradient-'));
  const { root, commit } = await sources(process.argv[2], work);
  const stub = path.join(work, 'react-native.js');
  writeFileSync(stub, `const colors = ${JSON.stringify(colors)};\nexport const processColor = (color) => colors[color];\nexport const Platform = { OS: 'android' };\n`);
  const esbuild = await import('esbuild');
  const bundle = path.join(work, 'extractGradient.mjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'src/lib/extract/extractGradient.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: bundle,
    alias: { 'react-native': stub },
    nodePaths: [path.join(process.cwd(), 'node_modules')],
    logLevel: 'silent',
  });
  const extractGradient = (await import(pathToFileURL(bundle).href)).default;
  const React = await import('react');
  console.log(`node ${process.version} on ${process.platform} ${os.release()}; react-native-svg ${commit}`);

  const order = [['0', 'red'], ['1', 'blue'], ['0.5', 'lime']];
  const clamp = [['-0.5', 'red'], ['1.5', 'blue']];
  const run = (stops) => {
    const children = stops.map(([offset, stopColor], key) => React.createElement('stop', { key, offset, stopColor }));
    const { gradient } = extractGradient({ id: 'g', children }, null);
    const pairs = [];
    for (let i = 0; i < gradient.length; i += 2) pairs.push([gradient[i], names[gradient[i + 1] & 0x00ffffff] ?? String(gradient[i + 1])]);
    return pairs;
  };
  const show = (pairs) => pairs.map(([offset, name]) => `${offset} ${name}`).join(', ');
  const ordered = run(order);
  const clamped = run(clamp);
  console.log(`stops 0 red, 1 blue, 0.5 lime -> gradient ${show(ordered)}`);
  console.log('  SVG 2 (pservers.html#StopNotes): 0 red, 1 blue, 1 lime');
  console.log(`stops -0.5 red, 1.5 blue -> gradient ${show(clamped)}`);
  console.log('  SVG 2: 0 red, 1 blue');
  const keepsOrder = ordered.map(([, name]) => name).join() === 'red,blue,lime' && ordered[2][0] === 1;
  const clamps = clamped[0][0] === 0 && clamped[1][0] === 1;
  const departures = [keepsOrder ? null : 'sorts the stops by offset', clamps ? null : 'clamps no offset to 0 and 1'].filter(Boolean);
  console.log('');
  if (departures.length > 0) {
    console.log(`SUMMARY: extractGradient ${departures.join(' and ')}, where SVG 2 keeps document order, raises each offset to the largest before it and clamps each; exit 1`);
    process.exitCode = 1;
  } else {
    console.log('SUMMARY: extractGradient keeps document order and clamps as SVG 2 does; exit 0');
    process.exitCode = 0;
  }
}

main().catch((error) => {
  console.error(`SUMMARY: the check could not run: ${error.message}`);
  process.exitCode = 2;
});
