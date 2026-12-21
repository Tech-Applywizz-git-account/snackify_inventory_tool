#!/usr/bin/env node
/**
 * Patch the live nginx site so HTML and /sw.js are never cached,
 * without replacing Certbot SSL or API proxy config.
 */
import fs from 'node:fs';
import path from 'node:path';

const MARKER = 'snackify-cache-v1';
const SEARCH_DIRS = ['/etc/nginx/sites-enabled', '/etc/nginx/sites-available', '/etc/nginx/conf.d'];

const SW_LOCATION = `
    # ${MARKER} sw
    location = /sw.js {
        add_header Cache-Control "no-store, no-cache, must-revalidate" always;
        add_header Pragma "no-cache" always;
        try_files $uri =404;
    }
`;

const HTML_HEADERS = `        # ${MARKER} html
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        add_header Pragma "no-cache" always;
`;

function listCandidateFiles() {
  const fromEnv = (process.env.NGINX_CONF_PATHS || '')
    .split(path.delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
  if (fromEnv.length) return fromEnv;

  const found = [];
  for (const dir of SEARCH_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      found.push(full);
    }
  }
  return found;
}

function uniqueRealPaths(files) {
  const seen = new Set();
  const unique = [];
  for (const file of files) {
    let real = file;
    try {
      real = fs.realpathSync(file);
    } catch {
      real = file;
    }
    if (seen.has(real)) continue;
    seen.add(real);
    unique.push(real);
  }
  return unique;
}

function isSnackifyConfig(content) {
  return (
    content.includes('snackify.applywizz.ai') ||
    content.includes('/frontend/dist') ||
    content.includes('snackify_inventory_tool')
  );
}

function patchConfig(content) {
  if (!isSnackifyConfig(content)) return { content, changed: false };
  if (content.includes(MARKER)) return { content, changed: false };

  let next = content.replace(
    /location\s+~\*\s+\\\.\(\?:js\|css\|png\|jpg\|jpeg\|gif\|svg\|ico\|webp\|woff\|woff2\|ttf\|map\)\$/g,
    'location ~* ^/assets/.+\\.(?:js|css|png|jpg|jpeg|gif|svg|ico|webp|woff|woff2|ttf|map)$'
  );

  if (!/location\s+=\s+\/sw\.js\s*\{/.test(next)) {
    next = next.replace(/server\s*\{/g, (match) => `${match}\n${SW_LOCATION}`);
  }

  if (!next.includes('no-cache, no-store, must-revalidate')) {
    next = next.replace(/location\s+\/\s*\{/g, (match) => `${match}\n${HTML_HEADERS}`);
  }

  if (!next.includes(MARKER)) {
    next = `# ${MARKER}\n${next}`;
  }

  return { content: next, changed: next !== content };
}

function main() {
  const files = uniqueRealPaths(listCandidateFiles());
  const patched = [];

  for (const file of files) {
    const original = fs.readFileSync(file, 'utf8');
    const { content, changed } = patchConfig(original);
    if (!changed) continue;
    const backup = `${file}.bak-${MARKER}`;
    fs.writeFileSync(backup, original);
    fs.writeFileSync(file, content);
    patched.push({ file, backup });
    console.log(`[nginx-cache] patched ${file}`);
  }

  if (!patched.length) {
    console.log('[nginx-cache] no nginx site needed a cache update');
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (process.argv.includes('--patch-stdin')) {
  const original = fs.readFileSync(0, 'utf8');
  process.stdout.write(patchConfig(original).content);
} else if (isDirectRun || process.argv[1]?.endsWith('apply-nginx-cache.mjs')) {
  main();
}

export { patchConfig, MARKER };
