import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const app = resolve(scriptDir, '..');
const repo = resolve(app, '..');
const readJson = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const catalog = await readJson(resolve(repo, 'catalog.json'));
const logoCatalog = await readJson(resolve(repo, 'logos.json'));
const legacyExtras = await readJson(resolve(scriptDir, 'legacy-extras.json'));
const overrides = await readJson(resolve(scriptDir, 'logo-overrides.json'));

const output = resolve(app, 'public/brand-logos');
const generated = resolve(app, 'src/generated');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await mkdir(generated, { recursive: true });
const lookup = new Map(Object.entries(logoCatalog).map(([name, value]) => [name.toLowerCase(), value]));
const paths = Object.create(null);

function typeOfImage(buffer) {
  if (buffer.length > 24 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (buffer.length > 4 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'jpg';
  throw new Error('Unsupported or invalid logo image');
}

for (const [index, entry] of catalog.Applications.entries()) {
  const name = entry.Name;
  const encoded = lookup.get((entry.LogoKey || name).toLowerCase()) || legacyExtras[name];
  let bytes;
  let fileStem = String(index);
  if (Object.hasOwn(overrides, name)) {
    // Existing Tamga vendor overrides take precedence over the catalog.
    const filename = overrides[name];
    if (!/^(?:brands\/)?[a-z0-9-]+\.png$/i.test(filename)) throw new Error('Invalid logo filename');
    if (filename.startsWith('brands/')) {
      bytes = await readFile(resolve(scriptDir, filename));
      fileStem = filename.slice('brands/'.length, -4);
    } else {
      bytes = await readFile(resolve(repo, 'assets', filename));
    }
  } else if (typeof encoded === 'string') {
    bytes = Buffer.from(encoded, 'base64');
  } else {
    console.warn('No bundled logo: ' + name);
    continue;
  }
  const ext = typeOfImage(bytes);
  const file = fileStem + '.' + ext;
  await writeFile(resolve(output, file), bytes);
  paths[name] = '/brand-logos/' + file;
}

const brand = await readFile(resolve(repo, 'assets/tamga-logo.png'));
if (typeOfImage(brand) !== 'png') throw new Error('Invalid Tamga brand logo');
await writeFile(resolve(output, 'tamga.png'), brand);
await writeFile(resolve(generated, 'logo-paths.ts'), '// Generated from existing Tamga assets; do not edit.\nexport const logoPaths: Record<string, string> = ' + JSON.stringify(paths, null, 2) + ';\n');
console.log('Bundled ' + Object.keys(paths).length + '/' + catalog.Applications.length + ' application logos');
