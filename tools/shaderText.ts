// What players load of our shaders: their text without the comments (a fifth of it, packed). The source keeps them. Used by
// vite.config.ts when it builds.
import type { Plugin } from 'vite';

const MARK = '/* glsl */`';

/** The end of the JavaScript of a `${...}` whose first character is at `at`: where its `}` stands. */
function endOfHole(code: string, at: number): number {
  for (let i = at, open = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"') { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++; }
    else if (c === '`') i = endOfText(code, i + 1);
    else if (c === '{') open++;
    else if (c === '}' && open-- === 0) return i;
  }
  throw new Error('a ${ without its }');
}
/** The end of a template text whose first character is at `at`: where its backtick stands. */
function endOfText(code: string, at: number): number {
  for (let i = at; i < code.length; i++) {
    if (code[i] === '\\') i++;
    else if (code[i] === '`') return i;
    else if (code[i] === '$' && code[i + 1] === '{') i = endOfHole(code, i + 2);
  }
  throw new Error('a text without its end');
}

/** One shader text (what stands between the backticks). A line that was only a comment goes with it; nothing else moves. */
function shaderText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    if (text[i] === '$' && text[i + 1] === '{') {
      const end = endOfHole(text, i + 2) + 1;
      out += withoutComments(text.slice(i, end), '`'); // (texts inside it are shader text too)
      i = end;
      continue;
    }
    const line = text.startsWith('//', i), block = text.startsWith('/*', i);
    if (!line && !block) { out += text[i++]; continue; }
    const from = i;
    // (What a comment says may have a `${...}` in it as well: it ends where the comment does.)
    while (i < text.length && (line ? text[i] !== '\n' && text[i] !== '\r' : !text.startsWith('*/', i))) i = text[i] === '$' && text[i + 1] === '{' ? endOfHole(text, i + 2) + 1 : i + 1;
    if (block) { if (i >= text.length) throw new Error('a comment without its end'); i += 2; }
    const blank = out.trimEnd(), alone = blank === '' ? from > 0 && out.includes('\n') : out.lastIndexOf('\n') >= blank.length, last = i >= text.length || text[i] === '\n' || text[i] === '\r';
    if (alone && last) { out = out.slice(0, Math.max(0, out.lastIndexOf('\n'))); if (out.endsWith('\r')) out = out.slice(0, -1); } // the whole line
    else if (last) out = out.replace(/[ \t]+$/, '');
    else out += ' '; // as GLSL reads it
  }
  return out;
}

/** The source of a file with the comments taken out of the texts that `mark` begins. */
export function withoutComments(code: string, mark = MARK): string {
  let out = '', at = 0;
  for (;;) {
    const found = code.indexOf(mark, at);
    if (found < 0) return out + code.slice(at);
    const from = found + mark.length, end = endOfText(code, from);
    out += `${code.slice(at, from)}${shaderText(code.slice(from, end))}\``;
    at = end + 1;
  }
}

export function shaderComments(): Plugin {
  return {
    name: 'kindrive-shader-comments',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      return /[\\/]src[\\/].*\.ts$/.test(id.split('?')[0]) && code.includes(MARK) ? { code: withoutComments(code), map: null } : null;
    },
  };
}
