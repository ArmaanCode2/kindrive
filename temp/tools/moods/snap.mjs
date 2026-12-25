// A commit (NOW, else the newest), unpacked into a folder of its own: a run in the line is not disturbed by what is written meanwhile.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'; import { execSync } from 'node:child_process'; import { resolve } from 'node:path';
export function snap(commit = process.env.NOW ?? execSync('git rev-parse --short HEAD').toString().trim()) {
  const cwd = resolve(`temp/tools/out/moods/at-${commit}`);
  if (!existsSync(cwd)) { mkdirSync(cwd, { recursive: true }); execSync(`git archive ${commit} | tar -x -C "${cwd.replace(/\\/g, '/')}"`, { shell: 'bash' }); writeFileSync(`${cwd}/vite.mine.ts`, "import { mergeConfig } from 'vite';\nimport base from './vite.config';\nexport default mergeConfig(base, { cacheDir: '.vite', server: { hmr: false } });\n"); }
  return cwd;
}
