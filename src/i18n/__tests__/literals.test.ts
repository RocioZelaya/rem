/* PRO-10: ningún texto visible en castellano (ni en ningún idioma) fuera de src/i18n.
   Recorre src/app, src/components, src/features y src/lib con el parser de TypeScript.
   Para revisar solo una carpeta: I18N_ONLY=src/features/kindle npx jest literals
   Un literal que no es texto de rem (clave de la base, regex de la UI de X, log) se marca con
   un comentario `i18n-ok` en la misma línea o en la anterior. */
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');
const DIRS = ['src/app', 'src/components', 'src/features', 'src/lib', 'src/db', 'src/theme'];

/** Archivos que hablan con la interfaz de x.com / instagram.com o que son datos de ella, no textos de rem */
const ALLOW_FILES = [
  'src/features/brainrot/x/scripts.ts',
  'src/features/brainrot/ig/pageScripts.ts',
];

/** Props de JSX que siempre se ven (o se leen en voz alta) */
const VISIBLE_PROPS = new Set([
  'label',
  'title',
  'subtitle',
  'placeholder',
  'accessibilityLabel',
  'accessibilityHint',
  'message',
  'hint',
  'confirmLabel',
  'emptyText',
  'empty',
  'text',
]);

const SPANISH = /[áéíóúñ¿¡]|\b(de|que|tu|tus|con|para|sin|una|los|las|del|el|la|en|no|se|hoy|ayer|todavía|acá|guardar|borrar|cancelar|aceptar|listo|agregar|nuev[oa]s?|cerrar|volver|reintentar|editar|mañana)\b/i;
const HAS_LETTERS = /\p{L}{2,}/u;

function walk(dir: string, out: string[]) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__') walk(p, out);
    } else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
}

interface Hit {
  file: string;
  line: number;
  text: string;
}

function isConsoleArg(n: ts.Node): boolean {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isCallExpression(p)) {
      const e = p.expression;
      if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'console') return true;
      if (ts.isIdentifier(e) && e.text === 'require') return true;
    }
    if (ts.isBlock(p) || ts.isSourceFile(p)) return false;
  }
  return false;
}

function scan(file: string): Hit[] {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const hits: Hit[] = [];
  const add = (n: ts.Node, text: string) => {
    const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    if (/i18n-ok/.test(lines[line] ?? '') || /i18n-ok/.test(lines[line - 1] ?? '')) return;
    hits.push({ file: rel, line: line + 1, text: text.trim().slice(0, 80) });
  };
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isLiteralTypeNode(n)) return;
    if (ts.isJsxText(n)) {
      if (HAS_LETTERS.test(n.text)) add(n, n.text);
    } else if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer)) {
      const name = n.name.getText(sf);
      if (VISIBLE_PROPS.has(name) && HAS_LETTERS.test(n.initializer.text)) add(n, n.initializer.text);
      return;
    } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const parent = n.parent;
      const isKey = (ts.isPropertyAssignment(parent) && parent.name === n) || ts.isElementAccessExpression(parent);
      if (!isKey && SPANISH.test(n.text) && HAS_LETTERS.test(n.text) && !isConsoleArg(n)) add(n, n.text);
    } else if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ');
      if (SPANISH.test(parts) && !isConsoleArg(n)) add(n, parts);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe('i18n', () => {
  it('literales: no quedan textos sueltos fuera de src/i18n', () => {
    const files: string[] = [];
    for (const d of DIRS) walk(path.join(ROOT, d), files);
    const only = process.env.I18N_ONLY?.replace(/\\/g, '/');
    const hits = files
      .map((f) => path.relative(ROOT, f).replace(/\\/g, '/'))
      .filter((rel) => !ALLOW_FILES.includes(rel) && (!only || rel.startsWith(only)))
      .flatMap((rel) => scan(path.join(ROOT, rel)));
    expect(hits.map((h) => `${h.file}:${h.line}  ${h.text}`)).toEqual([]);
  });
});
