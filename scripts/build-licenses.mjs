// Writes public/licenses.txt from the packages that end up in the production bundle.
// Run npm run build:licenses after changing dependencies or bundled fonts.
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const result = await build({ logLevel: 'error', build: { write: false } });
const packages = new Set();
for (const chunk of result.output) {
  for (const id of Object.keys(chunk.modules ?? {})) {
    const match = id.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (match) packages.add(match[1]);
  }
}

async function licenseText(name) {
  const folder = `node_modules/${name}`;
  const file = (await readdir(folder)).find(entry => /^licen[cs]e/i.test(entry));
  return file ? (await readFile(`${folder}/${file}`, 'utf8')).trim() : null;
}

const texts = new Map();
for (const name of [...packages].sort()) {
  const { version, license } = JSON.parse(await readFile(`node_modules/${name}/package.json`, 'utf8'));
  // Some scoped packages leave out the license file that their siblings include.
  const sibling = [...packages].find(other => name.startsWith('@') && other !== name
    && other.split('/')[0] === name.split('/')[0] && existsSync(`node_modules/${other}/LICENSE`));
  const text = await licenseText(name) ?? (license === 'MIT' && sibling ? await licenseText(sibling) : null);
  if (!text) throw new Error(`No license text for ${name} (${license})`);
  texts.set(text, [...(texts.get(text) ?? []), `${name} ${version}`]);
}

const ofl = (await readFile('public/fonts/OFL.txt', 'utf8')).trim();
const fonts = [
  'Source Serif 4 — see the copyright notice in the license below.',
  'Bravura — Copyright © 2021, Steinberg Media Technologies GmbH, with Reserved Font Name "Bravura".',
  'Academico — Copyright © 2020, 2022, Steinberg Media Technologies GmbH, with Reserved Font Name "Academico".',
  'Petaluma — Copyright © 2018, 2021, Steinberg Media Technologies GmbH, with Reserved Font Name "Petaluma".',
  'Gonville — No copyright is claimed on this font.',
].join('\n');
const rule = `\n\n${'-'.repeat(40)}\n\n`;
const sections = [...texts].map(([text, names]) => `${names.join('\n')}\n\n${text}`);
await writeFile('public/licenses.txt', [`FONTS\n\n${fonts}\n\n${ofl}`, 'SOFTWARE', ...sections].join(rule) + '\n');
console.log(`Wrote notices for ${packages.size} packages.`);
