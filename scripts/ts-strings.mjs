#!/usr/bin/env node
/**
 * Every string literal, template chunk and JSX text in the TypeScript files
 * named on stdin (one path per line), as JSON lines `[path, line, text]`.
 *
 * The TypeScript half of scripts/check-spelling.py. It uses the real parser
 * because a regex cannot tell JSX text or a string from a comment or an
 * identifier. Left out: import paths, types, and the attributes that carry
 * names rather than words (`data-*`, `className`, `id`, `htmlFor`, `key`).
 */
import { readFileSync } from "node:fs";
import ts from "typescript";

const NAME_ATTRIBUTE = /^(data-.*|className|id|htmlFor|key|href|src)$/;

/** @param {ts.Node} node */
function isNameOnly(node) {
  return (
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isTypeNode(node) ||
    (ts.isJsxAttribute(node) &&
      NAME_ATTRIBUTE.test(node.name.getText(node.getSourceFile())))
  );
}

const paths = readFileSync(0, "utf8").split("\n").filter(Boolean);
for (const path of paths) {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (isNameOnly(node)) return;
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      const start = node.getStart(source);
      const { line } = source.getLineAndCharacterOfPosition(start);
      // The source text, not the cooked value: its newlines are the file's.
      const text = source.text.slice(start, node.end);
      console.log(JSON.stringify([path, line + 1, text]));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
