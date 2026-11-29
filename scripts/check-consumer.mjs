import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { verifyArtifact } from './release.mjs';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const artifact = JSON.parse(readFileSync('package-artifact.json', 'utf8'));
assert.match(artifact.filename, /^[a-zA-Z0-9_.-]+\.tgz$/, 'Invalid archive filename');
const tarball = resolve(artifact.filename);
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
verifyArtifact(manifest, artifact, readFileSync(tarball), sha);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const tsc = resolve('node_modules/typescript/bin/tsc');
const optionalPeers = Object.keys(manifest.peerDependenciesMeta).filter(name => manifest.peerDependenciesMeta[name].optional);
const optionalSubpaths = new Set(['./math', './markdown', './front-matter']);
const directory = mkdtempSync(join(tmpdir(), 'tiptap-kit-consumer-'));

function install(packages) {
    execFileSync(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org', ...packages], {
        cwd: directory, stdio: 'inherit', shell: process.platform === 'win32',
    });
}

async function checkImports(subpaths) {
    const source = subpaths.map((subpath, i) => {
        const spec = manifest.name + (subpath === '.' ? '' : subpath.slice(1));
        return `import * as entry${i} from '${spec}';\nconsole.log(Object.keys(entry${i}));`;
    }).join('\n');
    writeFileSync(join(directory, 'consumer.ts'), source);
    execFileSync(process.execPath, [tsc, '--noEmit', '--strict',
        '--module', 'ESNext', '--moduleResolution', 'Bundler', '--target', 'ES2020', 'consumer.ts'], {
        cwd: directory, stdio: 'inherit',
    });
    await build({
        absWorkingDir: directory, entryPoints: ['consumer.ts'], bundle: true,
        platform: 'browser', format: 'esm', target: 'es2020', write: false,
    });
    const runtimeImports = subpaths.map(subpath => {
        const spec = manifest.name + (subpath === '.' ? '' : subpath.slice(1));
        return `await import('${spec}');`;
    }).join('\n');
    execFileSync(process.execPath, ['--input-type=module', '-e', runtimeImports], {
        cwd: directory, stdio: 'inherit',
    });
}

try {
    const dependencies = Object.fromEntries(Object.keys(manifest.peerDependencies)
        .filter(name => !optionalPeers.includes(name))
        .map(name => [name, manifest.devDependencies[name]]));
    writeFileSync(join(directory, 'package.json'), JSON.stringify({
        private: true, type: 'module', dependencies: { ...dependencies, [manifest.name]: tarball },
    }));
    install([]);
    const installed = JSON.parse(readFileSync(join(directory, 'node_modules', manifest.name, 'package.json'), 'utf8'));
    assert.equal(installed.version, manifest.version, 'Consumer must install the packed version');
    for (const name of optionalPeers) {
        assert(!existsSync(join(directory, 'node_modules', name)), `Base consumer must not install optional peer ${name}`);
    }
    await checkImports(Object.keys(manifest.exports).filter(subpath => !optionalSubpaths.has(subpath)));
    install([...optionalPeers.map(name => `${name}@${manifest.devDependencies[name]}`),
        `@types/turndown@${manifest.devDependencies['@types/turndown']}`,
        `@types/js-yaml@${manifest.devDependencies['@types/js-yaml']}`]);
    await checkImports(Object.keys(manifest.exports));
    console.log(`Verified packed consumer imports, browser bundles, and declarations for ${manifest.name}`);
} finally {
    rmSync(directory, { recursive: true, force: true });
}
