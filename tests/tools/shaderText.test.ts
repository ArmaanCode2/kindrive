// The build takes the comments out of our shaders (tools/shaderText.ts), and nothing else.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withoutComments } from '../../tools/shaderText';

const G = '/* glsl */`';

describe('shaders without their comments', () => {
  it('takes comments out and leaves the rest where it is', () => {
    expect(withoutComments(`const a = ${G}\n\tfloat x = 1.0; // one\n\t// a line of its own\n\t#include <common> // here\n#define A 2 // two\n\tx = a / b;\n\`; // stays`))
      .toBe(`const a = ${G}\n\tfloat x = 1.0;\n\t#include <common>\n#define A 2\n\tx = a / b;\n\`; // stays`);
    expect(withoutComments(`${G}\n\t/* two\n\t lines */\n\tx/* */y; /* z */ w;\n\``)).toBe(`${G}\n\tx y;   w;\n\``);
    expect(withoutComments(`${G}a; // b\r\n// c\r\nd;\``)).toBe(`${G}a;\r\nd;\``);
    expect(withoutComments(`${G}// first\n#define X\n\``)).toBe(`${G}\n#define X\n\``); // (a directive still begins its line)
  });
  it('reads what is put into them as JavaScript', () => {
    expect(withoutComments(`${G}\${n > 1 ? '// no' : "}"} // yes\n\${f({ a: 1 }, (i) => \`q[ \${i} ] // out\n\`)}\n\``)).toBe(`${G}\${n > 1 ? '// no' : "}"}\n\${f({ a: 1 }, (i) => \`q[ \${i} ]\n\`)}\n\``);
    expect(withoutComments(`${G}a; // as \${x({ b: \`}\` })} says\nb;\` + \`// not ours\``)).toBe(`${G}a;\nb;\` + \`// not ours\``);
    expect(() => withoutComments(`${G}never ends`)).toThrow();
  });
  it('understands every shader of the game', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => join('src', f)); let seen = 0, before = 0, after = 0;
    /** Everything but comments and space. (Rough: no string in our shaders or beside them has a // in it.) */
    const words = (s: string): string => s.replace(/\/\*(?! glsl)[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/\s+/g, ' ');
    for (const f of files) {
      const code = readFileSync(f, 'utf8');
      if (!code.includes(G)) continue;
      const out = withoutComments(code);
      seen++; before += code.length; after += out.length;
      expect(words(out), f).toBe(words(code)); expect(withoutComments(out), f).toBe(out);
      for (const [, text] of out.matchAll(/\/\* glsl \*\/`([^`]*)/g)) { expect(text, f).not.toMatch(/\/\/|\/\*/); for (const l of text.split('\n')) if (l.includes('#')) expect(l.trimStart()[0], `${f}: ${l}`).toBe('#'); }
    }
    expect(seen).toBeGreaterThan(15); expect(after).toBeLessThan(before * 0.97);
  });
});
