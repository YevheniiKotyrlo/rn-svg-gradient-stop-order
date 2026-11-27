// Downloads react-native-svg at a commit (main's head unless one is named), bundles its
// src/lib/extract/extractGradient.ts with esbuild, react-native replaced by a processColor that knows three colours,
// and hands it a LinearGradient's stops as React elements: offsets 0, 1, 0.5 (red, blue, lime), and -0.5, 1.5.
// Exits 1 while the gradient it returns leaves document order or an offset outside 0 to 1, 0 once it keeps SVG 2's
// order and clamping, 2 when a step fails.
// SIGINT, SIGTERM, SIGHUP, SIGQUIT and SIGBREAK end the run 2 whenever they come, esbuild's service stopped first.
// The run sets TEMP, TMP and TMPDIR to the system's temporary folder as an absolute path before esbuild starts its
// service, the one process it starts; the verdict depends on none of them.
// Usage: node repro.mjs [<commit> | a folder holding react-native-svg's sources to read instead]
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const temporaryRoot = path.resolve(os.tmpdir());
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temporaryRoot;

/** @type {{ stop(): Promise<void> } | undefined} */
let service;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'SIGBREAK']) {
  process.on(signal, () => {
    process.exitCode = 2;
    console.error(`SUMMARY: interrupted by ${signal}; exit 2`);
    Promise.resolve(service?.stop()).finally(() => process.exit(2));
  });
}

const colors = { red: 0xffff0000, blue: 0xff0000ff, lime: 0xff00ff00 };
const names = Object.fromEntries(Object.entries(colors).map(([name, value]) => [value & 0x00ffffff, name]));

async function sources(argument, work) {
  if (argument && existsSync(argument)) return { root: argument, commit: `the sources in ${argument}` };
  let commit = argument;
  if (!commit) {
    // main's head, from the repository's smart HTTP ref advertisement.
    const refs = await fetch('https://github.com/software-mansion/react-native-svg.git/info/refs?service=git-upload-pack');
    if (!refs.ok) throw new Error(`reading main's head: HTTP ${refs.status}`);
    commit = /([0-9a-f]{40}) refs\/heads\/main\b/.exec(await refs.text())?.[1];
    if (!commit) throw new Error('the ref advertisement names no commit for main');
  }
  const response = await fetch(`https://codeload.github.com/software-mansion/react-native-svg/tar.gz/${commit}`);
  if (!response.ok) throw new Error(`downloading ${commit}: HTTP ${response.status}`);
  untar(gunzipSync(Buffer.from(await response.arrayBuffer())), work);
  return { root: path.join(work, `react-native-svg-${commit}`), commit };
}

// Writes a tar archive's regular files below a folder, reading pax path records and GNU long names.
function untar(archive, folder) {
  let longName = null;
  for (let at = 0; at + 512 <= archive.length;) {
    const header = archive.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1) || '0';
    const body = archive.subarray(at + 512, at + 512 + size);
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    if (type === 'x') longName = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1] ?? null;
    else if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if ((type === '0' || type === '7') && !name.split('/').includes('..')) {
      const file = path.join(folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

async function main() {
  const work = mkdtempSync(path.join(temporaryRoot, 'svg-gradient-'));
  const { root, commit } = await sources(process.argv[2], work);
  const stub = path.join(work, 'react-native.js');
  writeFileSync(stub, `const colors = ${JSON.stringify(colors)};\nexport const processColor = (color) => colors[color];\nexport const Platform = { OS: 'android' };\n`);
  const esbuild = await import('esbuild');
  service = esbuild;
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
}).finally(() => service?.stop());
