// Serialises ./workspace into lib/sample-workspace.json so the app can run
// with no server (static hosting) or before a real folder is connected.
import { promises as fs } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'workspace');
const out = path.resolve('lib/sample-workspace.json');
const EXT = new Set(['.md', '.yaml', '.yml', '.json']);
const files = [];
async function walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walk(abs);
    else if (EXT.has(path.extname(e.name))) {
      const st = await fs.stat(abs);
      files.push({ path: path.relative(root, abs).split(path.sep).join('/'), content: await fs.readFile(abs, 'utf8'), mtime: Math.round(st.mtimeMs) });
    }
  }
}
await walk(root);
files.sort((a, b) => a.path.localeCompare(b.path));
await fs.writeFile(out, JSON.stringify(files));
console.log(`snapshot: ${files.length} files → ${path.relative(process.cwd(), out)}`);
