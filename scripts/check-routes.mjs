import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "apps/web/src");
if (!existsSync(join(source, "features"))) process.exit(0);

const require = createRequire(join(root, "apps/web/package.json"));
const ts = require("typescript");
const calls = new Set();
function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path !== join(source, "api/gen")) collect(path);
    } else if (/\.[cm]?tsx?$/.test(path) && !/\.(?:test|spec)\./.test(path)) {
      const file = ts.createSourceFile(
        path,
        readFileSync(path, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      const aliases = new Map();
      for (const statement of file.statements) {
        if (!ts.isImportDeclaration(statement)) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        for (const binding of bindings.elements)
          aliases.set(
            binding.name.text,
            binding.propertyName?.text ?? binding.name.text,
          );
      }
      function visit(node) {
        if (ts.isCallExpression(node)) {
          const expression = node.expression;
          if (ts.isIdentifier(expression))
            calls.add(aliases.get(expression.text) ?? expression.text);
          if (ts.isPropertyAccessExpression(expression))
            calls.add(expression.name.text);
        }
        ts.forEachChild(node, visit);
      }
      visit(file);
    }
  }
}
collect(source);

const directory = mkdtempSync(join(tmpdir(), "mirro-routes-"));
try {
  const bundle = join(directory, "public.json");
  execFileSync(
    "pnpm",
    ["exec", "redocly", "bundle", "api/public/openapi.yaml", "-o", bundle],
    { cwd: root, stdio: "pipe" },
  );
  const spec = JSON.parse(readFileSync(bundle, "utf8"));
  // Operations whose web UI lands in a later issue. Each later PR removes its own entries, so the list ends empty.
  const pending = JSON.parse(
    readFileSync(join(root, "scripts/check-routes.pending.json"), "utf8"),
  );
  const missing = [];
  const early = [];
  const operations = new Set();
  const webOperations = new Set();
  for (const item of Object.values(spec.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      const id = operation.operationId;
      operations.add(id);
      if (!operation["x-consumers"].includes("web")) continue;
      webOperations.add(id);
      const names = [
        id,
        `${id}Options`,
        `${id}InfiniteOptions`,
        `${id}Mutation`,
      ];
      const called = names.some((name) => calls.has(name));
      if (Object.hasOwn(pending, id)) {
        if (called) early.push(`${id} (#${pending[id]})`);
      } else if (!called) missing.push(id);
    }
  }
  const sdkPath = join(source, "api/gen/sdk.gen.ts");
  const sdk = ts.createSourceFile(
    sdkPath,
    readFileSync(sdkPath, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  for (const statement of sdk.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    )
      continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        !declaration.initializer ||
        !ts.isArrowFunction(declaration.initializer)
      )
        continue;
      const name = declaration.name.text;
      if (!operations.has(name) && !calls.has(name)) missing.push(name);
    }
  }
  const stale = Object.keys(pending).filter((id) => !webOperations.has(id));
  const problems = [];
  if (missing.length)
    problems.push(`Web operations without a call site: ${missing.join(", ")}`);
  if (early.length)
    problems.push(
      `Pending operations with a call site. Remove them from scripts/check-routes.pending.json: ${early.join(", ")}`,
    );
  if (stale.length)
    problems.push(
      `Pending entries that are not web operations: ${stale.join(", ")}`,
    );
  if (problems.length) throw new Error(problems.join("\n"));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
