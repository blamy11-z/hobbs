import { createHash } from 'node:crypto';
import ts from 'typescript';
import type { Break } from './types.ts';

const MODULE = '(module)';
const MAX_TEXT = 80;

interface Scope { fn: string; className: string; inFunction: boolean }
interface Edit { start: number; end: number; after: string; op: string }

const SWAPS = new Map<ts.SyntaxKind, [op: string, after: string]>([
  [ts.SyntaxKind.LessThanToken, ['boundary', '<=']],
  [ts.SyntaxKind.LessThanEqualsToken, ['boundary', '<']],
  [ts.SyntaxKind.GreaterThanToken, ['boundary', '>=']],
  [ts.SyntaxKind.GreaterThanEqualsToken, ['boundary', '>']],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, ['equality', '!==']],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, ['equality', '===']],
  [ts.SyntaxKind.EqualsEqualsToken, ['equality', '!=']],
  [ts.SyntaxKind.ExclamationEqualsToken, ['equality', '==']],
  [ts.SyntaxKind.AmpersandAmpersandToken, ['logic', '||']],
  [ts.SyntaxKind.BarBarToken, ['logic', '&&']],
  [ts.SyntaxKind.QuestionQuestionToken, ['logic', '&&']],
  [ts.SyntaxKind.PlusToken, ['math', '-']],
  [ts.SyntaxKind.MinusToken, ['math', '+']],
  [ts.SyntaxKind.AsteriskToken, ['math', '/']],
  [ts.SyntaxKind.SlashToken, ['math', '*']],
]);

export function listBreaks(file: string, source: string): Break[] {
  if (file.endsWith('.d.ts')) return [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: { edit: Edit; fn: string }[] = [];
  const visit = (node: ts.Node, outer: Scope) => {
    if (isSkipped(node)) return;
    const scope = enter(node, outer);
    for (const edit of editsFor(node, tree, scope)) found.push({ edit, fn: scope.fn });
    ts.forEachChild(node, (child) => visit(child, scope));
  };
  visit(tree, { fn: MODULE, className: '', inFunction: false });
  found.sort((a, b) => a.edit.start - b.edit.start || a.edit.end - b.edit.end);

  const seen = new Map<string, number>();
  return found.map(({ edit, fn }) => {
    const { start, end, op } = edit;
    const after = unglued(source, edit);
    const before = source.slice(start, end).slice(0, MAX_TEXT);
    const tuple = [file, fn, op, before, after].join('|');
    const n = seen.get(tuple) ?? 0;
    seen.set(tuple, n + 1);
    const id = createHash('sha256').update(`${tuple}|${n}`).digest('hex').slice(0, 10);
    const at = tree.getLineAndCharacterOfPosition(start);
    return { id, file, line: at.line + 1, column: at.character + 1, start, end, fn, op, before, after };
  });
}

export function applyBreak(source: string, b: Break): string {
  // A stale break applied to changed code would test something nobody listed.
  if (source.slice(b.start, b.end).slice(0, MAX_TEXT) !== b.before) {
    throw new Error(`Break ${b.id} does not match the source of ${b.file}`);
  }
  return source.slice(0, b.start) + b.after + source.slice(b.end);
}

// Without a space, `return(x)` would become `returnfalse` and `a+-b` would become `a--b`.
function unglued(source: string, { start, end, after }: Edit): string {
  const left = source.charAt(start - 1);
  const right = source.charAt(end);
  if (after === '') return glues(left, right) ? ' ' : '';
  const head = glues(left, after.charAt(0)) ? ' ' : '';
  const tail = glues(after.charAt(after.length - 1), right) ? ' ' : '';
  return head + after + tail;
}

function glues(a: string, b: string): boolean {
  if (/[\w$]/.test(a) && /[\w$]/.test(b)) return true;
  if (a === '/') return b === '/' || b === '*';
  return a === b && (a === '+' || a === '-');
}

function isSkipped(node: ts.Node): boolean {
  if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return true;
  if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isExportDeclaration(node)) return true;
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.DeclareKeyword);
}

function enter(node: ts.Node, scope: Scope): Scope {
  if (ts.isClassLike(node)) return { ...scope, className: node.name?.text ?? '' };
  const inFunction = scope.inFunction || ts.isFunctionLike(node);
  return { ...scope, inFunction, fn: nameOf(node, scope) ?? scope.fn };
}

function nameOf(node: ts.Node, scope: Scope): string | undefined {
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  if (ts.isClassElement(node) && ts.isClassLike(node.parent)) {
    const member = ts.isConstructorDeclaration(node) ? 'constructor' : node.name?.getText();
    return member && [scope.className, member].filter(Boolean).join('.');
  }
  // Arrows nested in another function keep the outer name, which is what a reader looks for.
  if (scope.fn !== MODULE || !ts.isVariableDeclaration(node)) return undefined;
  const value = node.initializer;
  const isFunction = value !== undefined && (ts.isArrowFunction(value) || ts.isFunctionExpression(value));
  return isFunction ? node.name.getText() : undefined;
}

function editsFor(node: ts.Node, tree: ts.SourceFile, scope: Scope): Edit[] {
  const replace = (target: ts.Node, op: string, after: string): Edit[] => [{ start: target.getStart(tree), end: target.end, op, after }];
  if (ts.isBinaryExpression(node)) return binaryEdits(node, tree);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const start = node.getStart(tree);
    return [{ start, end: start + 1, op: 'not', after: '' }];
  }
  if (ts.isNumericLiteral(node)) return numberEdits(node, tree);
  if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) {
    const test = ts.isIfStatement(node) ? node.expression : node.condition;
    return test.kind === ts.SyntaxKind.FalseKeyword ? [] : replace(test, 'condition', 'false');
  }
  if (ts.isExpressionStatement(node) && isCall(node.expression)) return replace(node, 'call', ';');
  if (ts.isReturnStatement(node) && node.expression && node.expression.getText(tree) !== 'undefined') {
    return replace(node.expression, 'return', 'undefined');
  }
  if (ts.isArrayLiteralExpression(node) && scope.inFunction && !isAssignmentTarget(node)) return arrayEdits(node, tree);
  return [];
}

function binaryEdits(node: ts.BinaryExpression, tree: ts.SourceFile): Edit[] {
  const token = node.operatorToken;
  const swap = SWAPS.get(token.kind);
  if (!swap) return [];
  const [op, after] = swap;
  if (op === 'math' && (isText(node.left) || isText(node.right))) return [];
  // `a && b ?? c` is a syntax error, so a link of a `??` chain cannot be swapped alone.
  if (token.kind === ts.SyntaxKind.QuestionQuestionToken && (isNullish(node.left) || isNullish(node.right) || isNullish(node.parent))) return [];
  return [{ start: token.getStart(tree), end: token.end, op, after }];
}

function isNullish(node: ts.Node): boolean {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
}

function isText(node: ts.Expression): boolean {
  const inner = ts.skipPartiallyEmittedExpressions(node);
  if (ts.isParenthesizedExpression(inner)) return isText(inner.expression);
  return ts.isStringLiteralLike(inner) || ts.isTemplateExpression(inner);
}

function numberEdits(node: ts.NumericLiteral, tree: ts.SourceFile): Edit[] {
  const isName = 'name' in node.parent && node.parent.name === node;
  const value = Number(node.text);
  if (isName || value + 1 === value) return [];
  return [{ start: node.getStart(tree), end: node.end, op: 'number', after: String(value + 1) }];
}

function isCall(node: ts.Expression): boolean {
  if (ts.isAwaitExpression(node) || ts.isVoidExpression(node) || ts.isParenthesizedExpression(node)) return isCall(node.expression);
  return ts.isCallExpression(node);
}

function arrayEdits(node: ts.ArrayLiteralExpression, tree: ts.SourceFile): Edit[] {
  const { elements } = node;
  const last = elements.at(-1);
  if (!last || ts.isOmittedExpression(last)) return [];
  const previous = elements.at(-2);
  const start = previous ? previous.end : last.getStart(tree);
  // A lone element takes its trailing comma with it, or `[a,]` would become a one-hole array.
  const end = !previous && elements.hasTrailingComma ? elements.end : last.end;
  return [{ start, end, op: 'array', after: '' }];
}

// `[a, b] = pair` parses as an array literal but is a destructuring pattern.
function isAssignmentTarget(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent)) {
    if (parent.left === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) return true;
    return false;
  }
  if (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) return parent.initializer === node;
  const nested = ts.isArrayLiteralExpression(parent) || ts.isObjectLiteralExpression(parent)
    || ts.isPropertyAssignment(parent) || ts.isSpreadElement(parent) || ts.isSpreadAssignment(parent);
  return nested && isAssignmentTarget(parent);
}
