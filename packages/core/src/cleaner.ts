import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

export type KeepBranch = "on" | "off";

export interface CleanFileResult {
  filePath: string;
  changed: boolean;
  replacements: number;
  code: string;
}

const CLEAN_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  "coverage",
]);

const FLAG_METHOD_NAMES = new Set([
  "hasFeature",
  "isFeatureEnabled",
  "isEnabled",
  "has_feature",
]);

function isMatchingFlagCall(node: ts.Node, flagName: string): boolean {
  if (!ts.isCallExpression(node)) return false;
  if (node.arguments.length === 0) return false;
  const firstArg = node.arguments[0];
  if (!ts.isStringLiteralLike(firstArg) || firstArg.text !== flagName) {
    return false;
  }

  if (ts.isIdentifier(node.expression)) {
    return FLAG_METHOD_NAMES.has(node.expression.text);
  }
  if (ts.isPropertyAccessExpression(node.expression)) {
    return FLAG_METHOD_NAMES.has(node.expression.name.text);
  }
  return false;
}

function unwrapBranchText(sourceText: string, stmt: ts.Statement): string {
  if (ts.isBlock(stmt)) {
    const inner = stmt.statements
      .map((s) => sourceText.slice(s.getStart(), s.getEnd()))
      .join("\n");
    return inner;
  }
  return sourceText.slice(stmt.getStart(), stmt.getEnd());
}

/**
 * Uses the TypeScript Compiler AST to cleanly remove a feature flag check
 * and keep either the ON or OFF branch.
 */
export function cleanFlagInSource(
  sourceText: string,
  fileName: string,
  flagName: string,
  keep: KeepBranch
): CleanFileResult {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true
  );

  interface EditSpan {
    start: number;
    end: number;
    replacement: string;
  }

  const edits: EditSpan[] = [];
  const handledCalls = new Set<ts.Node>();

  function visit(node: ts.Node): void {
    if (ts.isIfStatement(node)) {
      const expr = node.expression;
      const isDirect = isMatchingFlagCall(expr, flagName);
      const isNegated =
        ts.isPrefixUnaryExpression(expr) &&
        expr.operator === ts.SyntaxKind.ExclamationToken &&
        isMatchingFlagCall(expr.operand, flagName);

      if (isDirect || isNegated) {
        const callNode = isDirect
          ? expr
          : (expr as ts.PrefixUnaryExpression).operand;
        handledCalls.add(callNode);

        const keepThen = isDirect ? keep === "on" : keep === "off";
        let replacement = "";
        if (keepThen) {
          replacement = unwrapBranchText(sourceText, node.thenStatement);
        } else if (node.elseStatement) {
          replacement = unwrapBranchText(sourceText, node.elseStatement);
        }

        edits.push({
          start: node.getStart(sourceFile),
          end: node.getEnd(),
          replacement,
        });
        return; // do not descend into replaced if-statement
      }
    }

    if (isMatchingFlagCall(node, flagName) && !handledCalls.has(node)) {
      edits.push({
        start: node.getStart(sourceFile),
        end: node.getEnd(),
        replacement: keep === "on" ? "true" : "false",
      });
      return;
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  if (edits.length === 0) {
    return { filePath: fileName, changed: false, replacements: 0, code: sourceText };
  }

  // Apply edits from end to start so offsets stay valid
  edits.sort((a, b) => b.start - a.start);
  let output = sourceText;
  for (const edit of edits) {
    output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }

  return {
    filePath: fileName,
    changed: true,
    replacements: edits.length,
    code: output,
  };
}

export async function cleanFlagInWorkspace(
  rootDir: string,
  flagName: string,
  keep: KeepBranch,
  dryRun = false
): Promise<CleanFileResult[]> {
  const results: CleanFileResult[] = [];

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && CLEAN_EXTENSIONS.has(path.extname(entry.name))) {
        const content = await fs.readFile(fullPath, "utf8");
        const res = cleanFlagInSource(content, fullPath, flagName, keep);
        if (res.changed) {
          if (!dryRun) {
            await fs.writeFile(fullPath, res.code, "utf8");
          }
          results.push(res);
        }
      }
    }
  }

  await walk(path.resolve(rootDir));
  return results;
}
