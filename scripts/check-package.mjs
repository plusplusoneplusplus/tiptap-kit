import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const [archive] = JSON.parse(execFileSync(npm,
    ['pack', '--dry-run', '--json', '--ignore-scripts'],
    { encoding: 'utf8', shell: process.platform === 'win32' }));
const files = new Set(archive.files.map(file => file.path));
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
for (const [subpath, entry] of Object.entries(manifest.exports)) {
    const targets = typeof entry === 'string' ? [entry] : Object.values(entry);
    for (const target of targets) {
        assert(files.has(target.replace(/^\.\//, '')), `${subpath}: missing ${target} in package`);
    }
}
assert(files.has('LICENSE'), 'Package must preserve the MIT license');
assert(![...files].some(file => /^(src|test|node_modules)\//.test(file)),
    'Package must contain built output, not source, tests, or dependencies');
console.log(`Verified ${Object.keys(manifest.exports).length} package exports in ${archive.filename}`);
