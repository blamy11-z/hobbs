import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { git, ownsGitLink, SLOW_TEST_MS, type Bench, type RunTests, type TestRun } from './bench.ts';
import { applyBreak } from './breaks.ts';
import type { Break, Case } from './types.ts';

export interface Proof { ok: boolean; reasons: string[]; catches: string[] }

const SUFFIX = '.hobbs.test.ts';
const RUNNERS = new Set(['it', 'test', 'describe', 'suite']);
const DISABLERS = new Set(['only', 'skip', 'todo', 'skipIf', 'runIf', 'fails']);
const FILE_MODULES = new Set(['fs', 'node:fs', 'fs/promises', 'node:fs/promises']);

function names(dir: string, ...args: string[]): string[] {
  return git(dir, ...args).split('\0').filter(Boolean);
}

function changedFiles(bench: Bench): string[] {
  const tracked = names(bench.dir, 'diff', '--name-only', '--no-renames', '-z', bench.base, '--');
  const untracked = names(bench.dir, 'ls-files', '--others', '--exclude-standard', '-z');
  return [...new Set([...tracked, ...untracked])];
}

function ignoredFiles(bench: Bench): string[] {
  return names(bench.dir, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--no-empty-directory', '-z');
}

// Whether node_modules is still the link the bench was opened with.
function hasModulesLink(bench: Bench): boolean {
  const link = join(bench.dir, 'node_modules');
  if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
  try {
    return relative(realpathSync.native(link), realpathSync.native(join(bench.root, 'node_modules'))) === '';
  } catch {
    return false;
  }
}

function parse(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function rootName(node: ts.Expression): string {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node)) {
    return rootName(node.expression);
  }
  return '';
}

function memberName(node: ts.Node): string {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return '';
}

function testTitles(file: string, source: string): string[] {
  const titles: string[] = [];
  walk(parse(file, source), (node) => {
    if (!ts.isCallExpression(node) || !RUNNERS.has(rootName(node.expression))) return;
    const [title] = node.arguments;
    if (title && node.arguments.length > 1) titles.push(ts.isStringLiteralLike(title) ? title.text : title.getText());
  });
  return titles;
}

function lostTitles(before: string[], after: string[]): string[] {
  const left = [...after];
  return before.filter((title) => {
    const at = left.indexOf(title);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

function disabledBy(node: ts.Node, testContexts: Set<string>): string | undefined {
  // `({ skip }) => skip()` disables a test without any member access.
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'skip' && testContexts.has('skip')) {
    return '.skip';
  }
  const name = memberName(node);
  if (DISABLERS.has(name)) {
    const owner = rootName(node as ts.Expression);
    if (RUNNERS.has(owner) || testContexts.has(owner)) return `.${name}`;
  }
  const isOption = ts.isPropertyAssignment(node) && DISABLERS.has(node.name.getText())
    && ts.isCallExpression(node.parent.parent) && RUNNERS.has(rootName(node.parent.parent.expression));
  return isOption ? `{ ${node.name.getText()} }` : undefined;
}

function moduleSpecifier(node: ts.Node): string | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) ? node.moduleSpecifier.text : undefined;
  }
  if (!ts.isCallExpression(node)) return undefined;
  const loads = node.expression.kind === ts.SyntaxKind.ImportKeyword
    || ['require', 'importActual', 'importMock'].includes(memberName(node.expression) || rootName(node.expression));
  const [first] = node.arguments;
  return loads && first && ts.isStringLiteralLike(first) ? first.text : undefined;
}

function importedNames(tree: ts.SourceFile): Set<string> {
  const found = new Set<string>();
  walk(tree, (node) => {
    if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node)) found.add(node.name.text);
    if (ts.isImportClause(node) && node.name) found.add(node.name.text);
  });
  return found;
}

// Without types, "a function" is approximated as anything reached through an import.
function stringifiesImport(node: ts.Node, imported: Set<string>): boolean {
  if (!ts.isCallExpression(node) || node.arguments.length > 0 || memberName(node.expression) !== 'toString') return false;
  const target = (node.expression as ts.PropertyAccessExpression).expression;
  return !ts.isCallExpression(target) && imported.has(rootName(target));
}

function parameterNames(tree: ts.SourceFile): Set<string> {
  const found = new Set<string>();
  walk(tree, (node) => {
    if (ts.isParameter(node)) walk(node.name, (part) => { if (ts.isIdentifier(part)) found.add(part.text); });
  });
  return found;
}

function codeProblems(file: string, source: string): string[] {
  const tree = parse(file, source);
  const imported = importedNames(tree);
  const contexts = parameterNames(tree);
  const problems = new Set<string>();
  let expects = false;
  walk(tree, (node) => {
    const disabled = disabledBy(node, contexts);
    if (disabled) problems.add(`${file} uses ${disabled}`);
    const specifier = moduleSpecifier(node);
    if (specifier && (FILE_MODULES.has(specifier) || specifier.includes('?raw'))) problems.add(`${file} reads source files through ${specifier}`);
    if (stringifiesImport(node, imported)) problems.add(`${file} reads a function's source with .toString()`);
    if (ts.isCallExpression(node) && rootName(node.expression) === 'expect') expects = true;
  });
  if (!expects) problems.add(`${file} has no expect`);
  return [...problems];
}

function baseSource(bench: Bench, file: string): string | undefined {
  try {
    return git(bench.dir, 'show', `${bench.base}:${file}`);
  } catch {
    return undefined;
  }
}

function fileProblems(bench: Bench, testDir: string, file: string): string[] {
  const prefix = testDir === '.' || testDir === '' ? '' : `${testDir}/`;
  if (!file.startsWith(prefix) || !file.endsWith(SUFFIX)) return [`${file} may not be changed, only ${prefix}*${SUFFIX}`];
  const path = join(bench.dir, file);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  const before = baseSource(bench, file);
  const lost = before === undefined ? [] : lostTitles(testTitles(file, before), testTitles(file, current ?? ''));
  const problems = lost.map((title) => `${file} lost the existing test "${title}"`);
  return current === undefined ? problems : [...problems, ...codeProblems(file, current)];
}

function diffProblems(bench: Bench, testDir: string): string[] {
  // Checked before git runs in the bench. A bench that is the checkout itself has no link.
  if (resolve(bench.dir) !== resolve(bench.root) && !ownsGitLink(bench.root, bench.dir)) return ['.git may not be changed'];
  const linked = hasModulesLink(bench);
  // On Windows git may list what is behind the link, on POSIX the link itself.
  const added = (file: string) => !linked || (file !== 'node_modules' && !file.startsWith('node_modules/'));
  const changed = changedFiles(bench).filter(added);
  const ignored = ignoredFiles(bench).filter(added);
  if (changed.length === 0 && ignored.length === 0) return ['no test was added'];
  return [
    ...ignored.map((file) => `${file} is ignored by git and may not be added`),
    ...changed.flatMap((file) => fileProblems(bench, testDir, file)),
  ];
}

function hobbsTests(dir: string, testDir: string): string[] {
  return readdirSync(join(dir, testDir), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith(SUFFIX))
    .map((file) => join(testDir, file).replaceAll('\\', '/'));
}

// Kept beside the worktree, not in it, so it never shows up in the diff.
function restoreFile(bench: Bench): string {
  return `${bench.dir}.restore.json`;
}

function inside(bench: Bench, file: string, what: string): string {
  const path = resolve(bench.dir, file);
  if (!path.startsWith(resolve(bench.dir) + sep)) throw new Error(`${what} points outside the bench`);
  return path;
}

function restore(bench: Bench): void {
  const saved = restoreFile(bench);
  if (!existsSync(saved)) return;
  const { file, source } = JSON.parse(readFileSync(saved, 'utf8')) as { file: string; source: string };
  writeFileSync(inside(bench, file, 'The restore file'), source);
  rmSync(saved);
}

async function catchesBreak(bench: Bench, testDir: string, b: Break, runTests: RunTests, timeoutMs: number): Promise<boolean> {
  const path = inside(bench, b.file, `Break ${b.id}`);
  const source = readFileSync(path, 'utf8');
  const broken = applyBreak(source, b);
  writeFileSync(restoreFile(bench), JSON.stringify({ file: b.file, source }));
  try {
    writeFileSync(path, broken);
    const run = await runTests(bench, testDir, timeoutMs, hobbsTests(bench.dir, testDir));
    return run.failed.some((name) => name.split(' > ')[0]?.endsWith(SUFFIX));
  } finally {
    restore(bench);
  }
}

// Returns why the tests are not green three times in a row, or else the three runs.
async function realRuns(bench: Bench, testDir: string, runTests: RunTests, timeoutMs: number): Promise<string | TestRun[]> {
  const runs: TestRun[] = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const run = await runTests(bench, testDir, timeoutMs);
    runs.push(run);
    if (run.ok) continue;
    let why = run.failed.join('; ') || 'no failing test was named';
    if (run.timedOut) why = 'timed out';
    return `the tests failed on the real code (run ${attempt} of 3): ${why}`;
  }
  return runs;
}

// The seconds differ from run to run, so they are not part of a test's name.
const untimed = (name: string) => name.replace(/ \([\d.]+ s\)$/, '');

// Slow in every run, so that one busy moment does not count. Only touched files: the Writer did not make the others.
function slowProblems(touched: Set<string>, runs: TestRun[]): string[] {
  const [first, ...rest] = runs;
  const later = rest.map((run) => new Set(run.slow.map(untimed)));
  return (first?.slow ?? [])
    .filter((name) => touched.has(name.split(' > ')[0]!) && later.every((slow) => slow.has(untimed(name))))
    .map((name) => `too slow: ${name}. One test may take at most ${SLOW_TEST_MS / 1000} second; do the work without waiting inside a loop`);
}

export async function prove(bench: Bench, c: Case, runTests: RunTests, timeoutMs = 120_000): Promise<Proof> {
  // A crash mid-proof can leave a break behind; take it out before judging the diff.
  restore(bench);
  const problems = diffProblems(bench, c.testDir);
  if (problems.length > 0) return { ok: false, reasons: problems, catches: [] };
  // Listed before any test runs: a test a model wrote could rewrite .git, and git must not read it after that.
  const touched = new Set(changedFiles(bench).filter((file) => file.endsWith(SUFFIX)));
  const runs = await realRuns(bench, c.testDir, runTests, timeoutMs);
  if (typeof runs === 'string') return { ok: false, reasons: [runs], catches: [] };
  const slow = slowProblems(touched, runs);
  if (slow.length > 0) return { ok: false, reasons: slow, catches: [] };

  const catches: string[] = [];
  const reasons: string[] = [];
  for (const b of c.breaks) {
    if (await catchesBreak(bench, c.testDir, b, runTests, timeoutMs)) catches.push(b.id);
    else reasons.push(`still missed: ${b.id} at ${b.file}:${b.line} (${b.op}: "${b.before}" to "${b.after}")`);
  }
  return { ok: catches.length > 0, reasons, catches };
}
