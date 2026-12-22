import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { applyBreak, listBreaks } from '../src/breaks.ts';

const changes = (source: string, op: string) =>
  listBreaks('a.ts', source).filter((b) => b.op === op).map((b) => [b.before, b.after]);
const results = (source: string, op: string) =>
  listBreaks('a.ts', source).filter((b) => b.op === op).map((b) => applyBreak(source, b));

// The compiler reports syntax errors; Node's stripper also rejects early errors such as mixing ?? with &&.
const expectParses = (code: string) => {
  const out = ts.transpileModule(code, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
  expect(out.diagnostics).toEqual([]);
  expect(() => stripTypeScriptTypes(code)).not.toThrow();
};

describe('operators', () => {
  it('moves boundaries', () => {
    expect(changes('a < b; a <= b; a > b; a >= b;', 'boundary')).toEqual([['<', '<='], ['<=', '<'], ['>', '>='], ['>=', '>']]);
  });
  it('flips equality', () => {
    expect(changes('a === b; a !== b; a == b; a != b;', 'equality')).toEqual([['===', '!=='], ['!==', '==='], ['==', '!='], ['!=', '==']]);
  });
  it('swaps logic', () => {
    expect(changes('a && b; a || b; a ?? b;', 'logic')).toEqual([['&&', '||'], ['||', '&&'], ['??', '&&']]);
  });
  it('leaves a ?? chain alone, since one && in it would not parse', () => {
    expect(changes('a ?? b ?? c;', 'logic')).toEqual([]);
  });
  it('swaps math but not string building', () => {
    expect(changes('a + b; a - b; a * b; a / b;', 'math')).toEqual([['+', '-'], ['-', '+'], ['*', '/'], ['/', '*']]);
    expect(changes("'p/' + id; id + `x`; (`${a}`) + b; n += 1;", 'math')).toEqual([]);
  });
  it('drops a leading not', () => {
    expect(results('if (!a) b = !!c;', 'not')).toEqual(['if (a) b = !!c;', 'if (!a) b = !c;', 'if (!a) b = !c;']);
  });
  it('raises numbers by one', () => {
    expect(changes('f(0, 3600_000, -1); const o = { 2: x };', 'number')).toEqual([['0', '1'], ['3600_000', '3600001'], ['1', '2']]);
  });
  it('falsifies the test of an if and of a ternary', () => {
    expect(results('if (a) b(); c = d ? e : f;', 'condition')).toEqual(['if (false) b(); c = d ? e : f;', 'if (a) b(); c = false ? e : f;']);
  });
  it('deletes call statements only', () => {
    const source = 'async function f() { g(); await h(); void i(); const x = j(); if (x) k(); }';
    expect(changes(source, 'call').map(([before]) => before)).toEqual(['g();', 'await h();', 'void i();', 'k();']);
    for (const broken of results(source, 'call')) expectParses(broken);
  });
  it('returns undefined instead of the value', () => {
    expect(results('function f() { return a + 1; }', 'return')).toEqual(['function f() { return undefined; }']);
    expect(results('function f() { return(a); }', 'return')).toEqual(['function f() { return undefined; }']);
    expect(changes('function f() { return; return undefined; }', 'return')).toEqual([]);
  });
  it('drops the last element of an array inside a function', () => {
    expect(results('function f() { return [a, b]; }', 'array')).toEqual(['function f() { return [a]; }']);
    expect(results('function f() { return [a,]; }', 'array')).toEqual(['function f() { return []; }']);
    expect(changes('const top = [1, 2]; function f() { [a, b] = c; [[d], e] = g; return []; }', 'array')).toEqual([]);
  });
  it('does not glue tokens together', () => {
    const source = 'x = a+-b; y = a-+b; z = a*/r/.source;';
    for (const broken of results(source, 'math')) expectParses(broken);
  });
});

describe('what is left alone', () => {
  it('finds nothing in types, imports, ambient declarations and strings', () => {
    const source = [
      "import { a } from './x-1.ts';",
      "export * from './y.ts';",
      'interface I { n: 1 | 2; f(x: [1, 2]): -1 }',
      "type T = A extends B ? 'x' : never;",
      'declare const d: 3;',
      'declare module "m" { const q = 1 + 2; }',
      "const s: Array<4> = 'a < b && !c + 1';",
    ].join('\n');
    expect(listBreaks('a.ts', source)).toEqual([]);
  });
});

describe('breaks', () => {
  it('names the enclosing function', () => {
    const source = [
      'x(1);',
      'function plain() { return 1; }',
      'export const arrow = () => [1].map((n) => n + 1);',
      'class Hub { create() { const inner = () => 2; return inner; } constructor() { this.n = 3; } tick = () => 4; }',
    ].join('\n');
    expect([...new Set(listBreaks('a.ts', source).map((b) => b.fn))]).toEqual(['(module)', 'plain', 'arrow', 'Hub.create', 'Hub.constructor', 'Hub.tick']);
  });

  it('reports 1-based positions and trims long text', () => {
    const [b] = listBreaks('a.ts', 'a;\n  x < y;');
    expect(b).toMatchObject({ file: 'a.ts', line: 2, column: 5, fn: '(module)' });
    const long = `function f() { return '${'z'.repeat(200)}'; }`;
    const [r] = listBreaks('a.ts', long);
    expect(r?.before).toHaveLength(80);
    expect(applyBreak(long, r!)).toBe('function f() { return undefined; }');
  });

  it('keeps ids when unrelated lines are added above', () => {
    const source = 'function f(a) { if (a > 1) g(); if (a > 1) g(); }';
    const first = listBreaks('a.ts', source);
    const moved = listBreaks('a.ts', `const z = 'new';\n// comment\n\n${source}`);
    expect(moved.map((b) => b.id)).toEqual(first.map((b) => b.id));
    expect(moved[0]!.line).not.toBe(first[0]!.line);
    expect(new Set(first.map((b) => b.id)).size).toBe(first.length);
    for (const b of first) expect(b.id).toMatch(/^[0-9a-f]{10}$/);
  });

  it('refuses a break that no longer matches the source', () => {
    const [b] = listBreaks('a.ts', 'a < b;');
    expect(() => applyBreak('a > b;', b!)).toThrow(/does not match/);
  });
});

describe('the sample target', { timeout: 180_000 }, () => {
  const file = 'sample/tear-here/shared/parcel.ts';
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const breaks = listBreaks(file, source);

  it('has every kind of break', () => {
    expect([...new Set(breaks.map((b) => b.op))].sort()).toEqual(['array', 'boundary', 'call', 'condition', 'equality', 'logic', 'math', 'not', 'number', 'return']);
    expect(new Set(breaks.map((b) => b.id)).size).toBe(breaks.length);
  });

  it('changes only the marked span', () => {
    for (const b of breaks) {
      const broken = applyBreak(source, b);
      expect(broken.slice(0, b.start)).toBe(source.slice(0, b.start));
      expect(broken.slice(b.start, b.start + b.after.length)).toBe(b.after);
      expect(broken.slice(b.start + b.after.length)).toBe(source.slice(b.end));
      expect(broken).not.toBe(source);
    }
  });

  it('still parses with every break applied', () => {
    for (const b of breaks) expectParses(applyBreak(source, b));
  });
});
