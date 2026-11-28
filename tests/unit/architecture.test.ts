/**
 * Architecture rules from the development plan, checked on the source tree:
 * - `engine/` imports nothing outside itself and has no dependencies;
 * - `maps/` and `bots/` import only `engine/` (and `maps/`); `ai/` also the bots;
 * - the pure layers never touch the DOM or the clock;
 * - no model, texture or audio files are added.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
const SRC = join(ROOT, 'src');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const re =
    /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(re)) specs.push((m[1] ?? m[2] ?? m[3]) as string);
  return specs;
}

/** The top-level folder under src/ that an import resolves to, or the package name. */
function target(file: string, spec: string): string {
  if (!spec.startsWith('.')) return `package:${spec}`;
  const abs = resolve(dirname(file), spec);
  const rel = relative(SRC, abs);
  return rel.startsWith('..') ? `outside:${rel}` : (rel.split('/')[0] as string);
}

const allowed: Record<string, readonly string[]> = {
  engine: ['engine'],
  maps: ['engine', 'maps'],
  bots: ['engine', 'maps', 'bots'],
  ai: ['engine', 'maps', 'bots', 'ai'],
};

describe('architecture', () => {
  for (const [layer, ok] of Object.entries(allowed)) {
    it(`${layer}/ imports only ${ok.join(', ')}`, () => {
      let dir: string;
      try {
        dir = join(SRC, layer);
        statSync(dir);
      } catch {
        return; // Layer not created yet.
      }
      for (const file of walk(dir).filter((f) => /\.tsx?$/.test(f))) {
        const isTest = /\.test\.ts$|test-helpers\.ts$/.test(file);
        for (const spec of importsOf(file)) {
          const t = target(file, spec);
          if (isTest && (t === 'package:vitest' || t === 'package:fast-check' || ok.includes(t)))
            continue;
          expect(ok, `${relative(ROOT, file)} imports '${spec}'`).toContain(t);
        }
      }
    });

    it(`${layer}/ touches no DOM, clock or global randomness`, () => {
      let files: string[];
      try {
        files = walk(join(SRC, layer)).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
      } catch {
        return;
      }
      for (const file of files) {
        const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        for (const banned of [
          'window',
          'document',
          'Date',
          'performance',
          'Math.random',
          'setTimeout',
          'requestAnimationFrame',
          'crypto',
        ]) {
          const re = new RegExp(`\\b${banned.replace('.', '\\.')}\\b`);
          expect(re.test(text), `${relative(ROOT, file)} uses ${banned}`).toBe(false);
        }
      }
    });
  }

  it('adds no model, texture or audio files', () => {
    const banned = /\.(glb|gltf|obj|fbx|png|jpe?g|webp|gif|ktx2|hdr|exr|wav|mp3|ogg|m4a|flac)$/i;
    const files = [...walk(SRC), ...walk(join(ROOT, 'tools')), ...walk(join(ROOT, 'tests'))];
    try {
      files.push(...walk(join(ROOT, 'public')));
    } catch {
      // No public folder.
    }
    // Visual regression baselines are test records, not game assets.
    const baselines = join(ROOT, 'tests', 'e2e', '__screenshots__');
    expect(
      files
        .filter((f) => banned.test(f) && !(f.startsWith(baselines) && f.endsWith('.png')))
        .map((f) => relative(ROOT, f)),
    ).toEqual([]);
  });

  it('keeps interface text in the strings module', () => {
    // Quoted text between JSX tags is not allowed in ui/; it must come from strings.ts.
    for (const file of walk(join(SRC, 'ui')).filter((f) => f.endsWith('.tsx'))) {
      const text = readFileSync(file, 'utf8');
      const literal = text.match(/>\s*[A-Za-z][A-Za-z ,.'!?-]{2,}\s*</g) ?? [];
      expect(literal, relative(ROOT, file)).toEqual([]);
    }
  });
});
