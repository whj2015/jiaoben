#!/usr/bin/env node
/**
 * 依赖边界检查：
 * - domain/：禁止 chrome API、fetch、React 导入，禁止反向依赖 services/background/components/hooks/App
 * - services/：禁止反向依赖 components/hooks/background/App
 * - utils/：禁止依赖 services/domain/components/hooks
 *
 * 使用 TypeScript AST 扫描，注释、字符串与模板字符串里的生成代码不会误判。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['domain', 'services', 'utils'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

// 4.0.4 存量 utils → services 反向依赖：仅精确豁免已有的那一条 import，
// 新增文件或同一文件新增其它 services/domain 依赖仍会被拦截，后续批次清理。
const LEGACY_UTILS_SERVICE_IMPORTS = new Map([
  ['utils/i18n.tsx', new Set(['services/scriptService'])],
  ['utils/cloudCache.ts', new Set(['services/githubRepo'])]
]);

const toPosix = (value) => value.split(path.sep).join('/');

const collectFiles = (dir) => {
  const absolute = path.join(ROOT, dir);
  if (!fs.existsSync(absolute)) return [];
  const result = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        result.push(toPosix(path.relative(ROOT, full)));
      }
    }
  };
  walk(absolute);
  return result;
};

const topSegment = (relativePath) => {
  const normalized = toPosix(relativePath).replace(/^\.\//, '');
  const first = normalized.split('/')[0] || '';
  return first.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
};

const resolveImport = (fromFile, specifier) => {
  if (!specifier.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromFile);
  return path.posix.normalize(path.posix.join(baseDir, specifier));
};

const getModuleSpecifier = (node) => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      return node.moduleSpecifier.text;
    }
    return null;
  }
  if (ts.isCallExpression(node) && node.arguments.length > 0) {
    const first = node.arguments[0];
    if (!ts.isStringLiteral(first) && !ts.isNoSubstitutionTemplateLiteral(first)) return null;
    if (node.expression.kind === ts.SyntaxKind.ImportKeyword) return first.text;
    if (ts.isIdentifier(node.expression) && node.expression.text === 'require') return first.text;
  }
  return null;
};

const isFetchCall = (node) => {
  if (!ts.isCallExpression(node)) return false;
  if (ts.isIdentifier(node.expression) && node.expression.text === 'fetch') return true;
  if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'fetch') return true;
  return false;
};

const isChromeReference = (node) => ts.isIdentifier(node) && node.text === 'chrome';

const checkFile = (relativeFile) => {
  const sourceText = fs.readFileSync(path.join(ROOT, relativeFile), 'utf-8');
  const sourceFile = ts.createSourceFile(
    relativeFile,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    relativeFile.endsWith('.tsx') || relativeFile.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const violations = [];
  const add = (node, message) => {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push({ file: relativeFile, line: line + 1, column: character + 1, message });
  };

  const domain = relativeFile.startsWith('domain/');
  const services = relativeFile.startsWith('services/');
  const utils = relativeFile.startsWith('utils/');

  const visit = (node) => {
    const specifier = getModuleSpecifier(node);
    if (specifier) {
      const resolved = resolveImport(relativeFile, specifier);
      const top = resolved ? topSegment(resolved) : null;

      if (domain) {
        if (/^react($|\/)/.test(specifier) || /^react-dom($|\/)/.test(specifier)) {
          add(node, `domain 禁止导入 React（${specifier}）`);
        }
        if (top && ['services', 'background', 'components', 'hooks', 'App'].includes(top)) {
          add(node, `domain 禁止反向依赖 ${top}（${specifier}）`);
        }
      }

      if (services && top && ['components', 'hooks', 'background', 'App'].includes(top)) {
        add(node, `services 禁止反向依赖 ${top}（${specifier}）`);
      }

      if (utils && top && ['services', 'domain', 'components', 'hooks'].includes(top)) {
        const resolvedTop = `${top}/${resolved.split('/')[1] || ''}`.replace(/\.(ts|tsx|js|jsx)$/, '');
        const allowed = LEGACY_UTILS_SERVICE_IMPORTS.get(relativeFile);
        if (!(top === 'services' && allowed && allowed.has(resolvedTop))) {
          add(node, `utils 禁止依赖 ${top}（${specifier}）`);
        }
      }
    }

    if (domain) {
      if (isChromeReference(node)) {
        add(node, 'domain 禁止使用 chrome API');
      }
      if (isFetchCall(node)) {
        add(node, 'domain 禁止调用 fetch');
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return violations;
};

const violations = [];
for (const dir of SCAN_DIRS) {
  for (const file of collectFiles(dir)) {
    violations.push(...checkFile(file));
  }
}

violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
if (violations.length > 0) {
  for (const violation of violations) {
    console.error(`${violation.file}:${violation.line}:${violation.column} ${violation.message}`);
  }
  console.error(`\n依赖边界检查失败：发现 ${violations.length} 处违规`);
  process.exit(1);
}

console.log('依赖边界检查通过');
