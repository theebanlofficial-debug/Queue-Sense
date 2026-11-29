import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '.vercel', '.qoder']);

const errors = [];
let jsCount = 0;
let htmlCount = 0;
let linkCount = 0;

const files = walk(root);

for (const file of files) {
  const ext = extname(file).toLowerCase();

  if (ext === '.js' || ext === '.mjs') {
    jsCount += 1;
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) {
      errors.push(`Syntax error in ${rel(file)}\n${(result.stderr || '').trim()}`);
    }
    checkImports(file);
  }

  if (ext === '.html') {
    htmlCount += 1;
    checkHtml(file);
  }

  if (ext === '.json') {
    try {
      JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      errors.push(`Invalid JSON in ${rel(file)}: ${error.message}`);
    }
  }
}

checkBrowserSecrets();

if (errors.length) {
  console.error(`\nQueueSense check failed with ${errors.length} problem(s):\n`);
  errors.forEach((error) => console.error(`  • ${error}\n`));
  process.exit(1);
}

console.log(`QueueSense check passed`);
console.log(`  ${jsCount} JavaScript modules parsed`);
console.log(`  ${htmlCount} HTML pages validated`);
console.log(`  ${linkCount} local links and imports resolved`);

function walk(dir) {
  const output = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      output.push(...walk(join(dir, entry.name)));
    } else {
      output.push(join(dir, entry.name));
    }
  }
  return output;
}

function checkHtml(file) {
  const html = readFileSync(file, 'utf8');

  const ids = [...html.matchAll(/(?<![-\w])id="([^"]+)"/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length) {
    errors.push(`Duplicate id(s) in ${rel(file)}: ${[...new Set(duplicates)].join(', ')}`);
  }

  const attribute = /\b(?:src|href)="([^"]+)"/g;
  for (const match of html.matchAll(attribute)) {
    const target = match[1].trim();
    if (!target || target.startsWith('#') || target.startsWith('//')) continue;
    if (/^(https?:|mailto:|tel:|data:|javascript:)/i.test(target)) continue;

    const clean = target.split('?')[0].split('#')[0];
    if (!clean) continue;

    linkCount += 1;
    const resolved = resolve(dirname(file), clean);
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      errors.push(`Broken link in ${rel(file)}: "${target}"`);
    }
  }
}

function checkImports(file) {
  const source = readFileSync(file, 'utf8');
  const staticImport = /from\s+['"](\.[^'"]+)['"]/g;
  const sideEffectImport = /^\s*import\s+['"](\.[^'"]+)['"]/gm;
  const dynamicImport = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const pattern of [staticImport, sideEffectImport, dynamicImport]) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue;
      linkCount += 1;
      const resolved = resolve(dirname(file), specifier);
      if (!existsSync(resolved)) {
        errors.push(`Missing import in ${rel(file)}: "${specifier}"`);
      }
    }
  }
}

function checkBrowserSecrets() {
  const browserDir = join(root, 'assets', 'js');
  if (!existsSync(browserDir)) return;

  for (const file of walk(browserDir)) {
    const source = readFileSync(file, 'utf8');
    if (/SUPABASE_SERVICE_ROLE_KEY|RAZORPAY_KEY_SECRET|service_role/i.test(source)) {
      errors.push(`Server secret reference found in browser code: ${rel(file)}`);
    }
  }
}

function rel(file) {
  return file.slice(root.length + 1).replace(/\\/g, '/');
}