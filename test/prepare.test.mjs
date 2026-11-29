import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

for (const workspaces of [undefined, ['packages/library'], ['packages/*'], { packages: ['packages/*'] }, ['packages/other']]) {
    test(`prepare builds standalone packages and defers workspace builds: ${JSON.stringify(workspaces)}`, t => {
        const root = mkdtempSync(path.join(tmpdir(), 'tiptap-prepare-'));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const pkg = path.join(root, 'packages', 'library');
        mkdirSync(path.join(pkg, 'scripts'), { recursive: true });
        writeFileSync(path.join(root, 'package.json'), JSON.stringify({ private: true, workspaces }));
        writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({
            name: 'library', type: 'module',
            scripts: { build: `node -e "require('node:fs').writeFileSync('built', 'yes')"` },
        }));
        copyFileSync(new URL('../scripts/prepare.mjs', import.meta.url), path.join(pkg, 'scripts', 'prepare.mjs'));
        const result = spawnSync(process.execPath, ['scripts/prepare.mjs'], { cwd: pkg, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr || result.stdout);
        const standalone = workspaces === undefined || Array.isArray(workspaces) && workspaces[0] === 'packages/other';
        assert.equal(existsSync(path.join(pkg, 'built')), standalone);
    });
}
