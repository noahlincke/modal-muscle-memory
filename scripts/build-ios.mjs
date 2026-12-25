import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build, loadEnv } from 'vite';

const sync = process.argv.includes('--sync');
const env = loadEnv('production', process.cwd());
let backend = '';
if (sync) {
  const url = new URL(env.VITE_SUPABASE_URL);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Use the HTTPS Supabase project origin.');
  }
  backend = url.origin;
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  let role;
  try {
    role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role;
  } catch { /* Publishable keys are not JWTs. */ }
  if (!key.startsWith('sb_publishable_') && role !== 'anon') {
    throw new Error('Set a publishable Supabase key or a legacy anon key.');
  }
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = key;
} else {
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = '';
}
process.env.VITE_SUPABASE_ANON_KEY = '';
process.env.VITE_SUPABASE_URL = backend;

const stub = fileURLToPath(new URL('./stubs/supabase-offline.mjs', import.meta.url));
await build({
  build: { outDir: 'ipad/dist', emptyOutDir: true },
  resolve: { alias: sync ? {} : { '@supabase/supabase-js': stub } },
});
if (!sync) {
  // The offline app's export compliance and privacy answers depend on this.
  for (const name of await readdir('ipad/dist/assets')) {
    if (!name.endsWith('.js')) continue;
    const found = (await readFile(`ipad/dist/assets/${name}`, 'utf8')).match(/crypto\.subtle|supabase\.co|new WebSocket/);
    if (found) throw new Error(`Offline bundle contains ${found[0]} in ${name}`);
  }
}
const entry = 'ipad/dist/index.html';
const html = await readFile(entry, 'utf8');
const policy = [
  "default-src 'self' practice:",
  "style-src 'self' practice: 'unsafe-inline'",
  "font-src 'self' practice: data:",
  "img-src 'self' practice: data: blob:",
  "media-src 'self' practice: blob: data:",
  "worker-src 'self' practice: blob:",
  `connect-src 'self' practice: blob: data: ${backend}`.trim(),
  "form-action 'none'", "object-src 'none'", "base-uri 'none'",
].join('; ');
await writeFile(entry, html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`));
console.log(sync ? 'Built with optional account sync.' : 'Built for offline practice.');
