import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { checkPackage } from '../scripts/check-package.mjs';

const manifest = {
    name: '@plusplusoneplusplus/tiptap-kit', version: '0.1.0',
    main: 'dist/index.js', types: 'dist/index.d.ts',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
    peerDependencies: { '@tiptap/core': '^3.31.3' },
};
const files = ['package.json', 'LICENSE', 'README.md', 'dist/index.js', 'dist/index.d.ts'];
const archive = {
    name: manifest.name, version: manifest.version,
    files: files.map(path => ({ path })),
};

test('package checks validate shipped entry points and required documentation', () => {
    checkPackage(manifest, archive);
    for (const missing of files) {
        assert.throws(() => checkPackage(manifest, { ...archive, files: archive.files.filter(file => file.path !== missing) }));
    }
    assert.throws(() => checkPackage(manifest, { ...archive, version: '0.2.0' }), /version must match/);
});

test('package checks exclude sources, tests, dependencies, and dangling maps', () => {
    for (const path of ['src/index.ts', 'test/fixture.json', 'node_modules/react/index.js', 'secret.env', 'dist/index.js.map']) {
        assert.throws(() => checkPackage(manifest, { ...archive, files: [...archive.files, { path }] }));
    }
});

test('consumer dependencies must not use Git, sibling directories, or workspace protocols', () => {
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        for (const spec of ['file:../kit', 'link:../kit', 'workspace:*', '../kit', '/tmp/kit', 'C:\\kit',
            'git+https://github.com/owner/kit.git', 'github:owner/kit', 'owner/kit', 'https://example.invalid/kit.tgz']) {
            assert.throws(() => checkPackage({ ...manifest, [field]: { kit: spec } }, archive), /must resolve from npm/);
        }
    }
    checkPackage({ ...manifest, devDependencies: { kit: 'file:../kit' } }, archive);
});

test('a clean build removes obsolete JavaScript and maps while preserving declarations', () => {
    const directory = fileURLToPath(new URL('../', import.meta.url));
    const stale = new URL('../dist/release-stale-test.js', import.meta.url);
    const map = new URL('../dist/release-stale-test.js.map', import.meta.url);
    writeFileSync(stale, 'export const obsolete = true;\n');
    writeFileSync(map, '{}\n');
    try {
        const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        execFileSync(npm, ['run', 'build'], {
            cwd: directory, stdio: 'pipe', shell: process.platform === 'win32',
        });
        assert(!existsSync(stale), 'Build must remove obsolete output');
        assert(!existsSync(map), 'Build must remove old maps');
        assert(existsSync(new URL('../dist/index.js', import.meta.url)));
        assert(existsSync(new URL('../dist/index.d.ts', import.meta.url)));
        assert(!readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8').includes('sourceMappingURL'));
    } finally {
        rmSync(stale, { force: true });
        rmSync(map, { force: true });
    }
});
