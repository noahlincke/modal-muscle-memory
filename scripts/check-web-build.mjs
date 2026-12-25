import fs from 'node:fs';
import { loadEnv } from 'vite';
const env = loadEnv('production', process.cwd());
const url = new URL(env.VITE_SUPABASE_URL);
const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '').trim();
let role;
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch { /* opaque key */ }
const html = fs.readFileSync('dist/index.html', 'utf8');
const base = process.argv[2];
if (base !== '/' && base !== '/pianogami/') throw new Error('Expected / or /pianogami/');
const prefix = base + "assets/";
const scripts = [...html.matchAll(/src="([^"]+\.js)"/g)].map(([, src]) => {
  if (!src.startsWith(prefix) || !/^[\w.-]+\.js$/.test(src.slice(prefix.length))) {
    throw new Error('Build the correct site before deploying.');
  }
  return fs.readFileSync('dist/' + src.slice(base.length), 'utf8');
}).join('');
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || (!key.startsWith('sb_publishable_') && role !== 'anon')
    || !scripts.includes(url.origin) || !scripts.includes(key) || scripts.includes('sb_secret_')) {
  throw new Error('Deploy requires a matching HTTPS project and public client key in the bundle.');
}
