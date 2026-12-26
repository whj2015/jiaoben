#!/usr/bin/env node
/**
 * 构建产物检查：
 * - dist/assets/background.js 与 dist/assets/content.js 必须是独立脚本，不能有顶层 import/export
 * - 两个产物都要通过 `node --check` 语法检查
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['dist/assets/background.js', 'dist/assets/content.js'];

let failed = false;

for (const relativePath of TARGETS) {
  let fileFailed = false;
  const fullPath = path.join(ROOT, relativePath);
  if (!fs.existsSync(fullPath)) {
    console.error(`[check-build] Missing build artifact: ${relativePath}`);
    failed = true;
    continue;
  }

  const source = fs.readFileSync(fullPath, 'utf-8');
  const sourceFile = ts.createSourceFile(fullPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const moduleStatements = sourceFile.statements.filter(
    (statement) =>
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement) ||
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement)
  );

  if (moduleStatements.length > 0) {
    const lines = moduleStatements.map((statement) => {
      const { line } = sourceFile.getLineAndCharacterOfPosition(statement.getStart(sourceFile));
      return `  line ${line + 1}: ${statement.getText(sourceFile).slice(0, 80)}`;
    });
    console.error(`[check-build] Top-level import/export found in ${relativePath}:\n${lines.join('\n')}`);
    failed = true;
    fileFailed = true;
  }

  const syntaxCheck = spawnSync(process.execPath, ['--check', fullPath], { encoding: 'utf-8' });
  if (syntaxCheck.status !== 0) {
    console.error(`[check-build] node --check failed for ${relativePath}:`);
    console.error(syntaxCheck.stderr || syntaxCheck.stdout || 'Unknown syntax error');
    failed = true;
    fileFailed = true;
  }

  if (!fileFailed) {
    console.log(`[check-build] ${relativePath} OK`);
  }
}

if (failed) {
  process.exit(1);
}
