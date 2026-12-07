import { lstatSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const PROJECT_ROOTS = ['D:/Astro-Events-JP', 'E:/Astro-Events-JP'];
export const ROOT =
  PROJECT_ROOTS.find(
    (root) =>
      path.resolve(root, 'repo').toLowerCase() === process.cwd().toLowerCase(),
  ) ?? PROJECT_ROOTS[0];
export function assertNoLinks(target) {
  let current = path.resolve(target);
  for (;;) {
    if (lstatSync(current).isSymbolicLink())
      throw new Error('Linked path blocked');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
export function assertLocal(cwd = process.cwd(), root = ROOT) {
  // Existence is checked before any directory creation: never recreate a missing drive.
  if (!statSync(root).isDirectory())
    throw new Error('Project drive unavailable');
  assertNoLinks(root);
  assertNoLinks(cwd);
  for (const relative of [
    'tools',
    'tools/config',
    'cache',
    'cache/npm',
    'cache/wrangler-state',
    'temp',
    'logs',
    'logs/wrangler.log',
    'reports',
    'repo/node_modules',
    'repo/dist',
    'repo/.wrangler',
  ]) {
    const target = path.join(root, relative);
    try {
      lstatSync(target);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    assertNoLinks(target);
  }
  if (
    realpathSync(cwd).toLowerCase() !==
    realpathSync(path.join(root, 'repo')).toLowerCase()
  ) {
    throw new Error('Run from the selected Astro-Events-JP/repo only');
  }
  return root;
}
export function preflight() {
  if (
    process.platform !== 'win32' &&
    (process.env.GITHUB_ACTIONS === 'true' ||
      process.env.ASTRO_CLOUD_WORKSPACE === '1')
  ) {
    return { mode: 'cloud', root: process.cwd(), localDriveVerified: false };
  }
  return {
    mode: `windows-${ROOT[0].toLowerCase()}-drive`,
    root: assertLocal(),
    localDriveVerified: true,
  };
}
