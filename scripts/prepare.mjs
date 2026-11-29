// Workspace hosts build dependencies in order after installation. Standalone
// clones and Git dependency installs still need prepared JavaScript output.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
let workspace = false;
for (let dir = path.dirname(packageRoot); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (existsSync(manifest)) {
        const { workspaces } = JSON.parse(readFileSync(manifest, 'utf8'));
        const patterns = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
        const relative = path.relative(dir, packageRoot).split(path.sep).join('/');
        workspace = patterns?.some(pattern => path.matchesGlob(relative, pattern)) ?? false;
        break;
    }
    if (dir === path.dirname(dir)) break;
}
if (!workspace) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    execFileSync(npm, ['run', 'build'], {
        cwd: packageRoot,
        stdio: 'inherit',
        ...(process.platform === 'win32' ? { shell: true } : {}),
    });
}
