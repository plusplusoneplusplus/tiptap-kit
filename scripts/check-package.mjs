import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function checkPackage(manifest, archive) {
    const files = new Set(archive.files.map(file => file.path));
    assert.equal(archive.name, manifest.name, 'Archive package name must match');
    assert.equal(archive.version, manifest.version, 'Archive version must match');
    for (const [subpath, entry] of Object.entries(manifest.exports)) {
        const targets = typeof entry === 'string' ? [entry] : Object.values(entry);
        for (const target of targets) {
            assert(files.has(target.replace(/^\.\//, '')), `${subpath}: missing ${target} in package`);
        }
    }
    for (const target of [manifest.main, manifest.types]) {
        assert(files.has(target.replace(/^\.\//, '')), `Missing entry point ${target}`);
    }
    for (const required of ['LICENSE', 'README.md', 'package.json']) {
        assert(files.has(required), `Package must include ${required}`);
    }
    assert([...files].every(file => file.startsWith('dist/')
        || ['LICENSE', 'README.md', 'package.json'].includes(file)),
    'Package must contain only built output and package documentation');
    assert(![...files].some(file => file.endsWith('.map')), 'Do not ship maps without their source files');
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
            assert(!/^(?:file:|link:|workspace:|https?:|git|github:|ssh:|\/|\.)/.test(spec)
                && !spec.includes('/') && !spec.includes('\\'),
            `${field}.${name}: dependency must resolve from npm, not a local path or Git URL`);
        }
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const [archive] = JSON.parse(execFileSync(npm,
        ['pack', '--dry-run', '--json', '--ignore-scripts'],
        { encoding: 'utf8', shell: process.platform === 'win32' }));
    const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
    checkPackage(manifest, archive);
    console.log(`Verified ${Object.keys(manifest.exports).length} package exports in ${archive.filename}`);
}
