import js from "@eslint/js";
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import query from "@tanstack/eslint-plugin-query";
import router from "@tanstack/eslint-plugin-router";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist", "coverage", "src/api/gen", "src/routeTree.gen.ts"] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  comments.recommended,
  jsxA11y.flatConfigs.recommended,
  reactHooks.configs.flat.recommended,
  ...query.configs["flat/recommended"],
  ...router.configs["flat/recommended"],
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@eslint-community/eslint-comments/require-description": "error",
      // The canvas is a focusable role="application" region that handles its own keys.
      "jsx-a11y/no-noninteractive-tabindex": [
        "error",
        {
          tags: [],
          roles: ["tabpanel", "application"],
          allowExpressionValues: true,
        },
      ],
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description" },
      ],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreArrowShorthand: true },
      ],
      // TanStack Router redirects and not-found results are thrown on purpose.
      "@typescript-eslint/only-throw-error": [
        "error",
        {
          allow: [
            {
              from: "package",
              package: "@tanstack/router-core",
              name: ["Redirect", "NotFoundError"],
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "Render text nodes. Raw HTML opens an XSS path.",
        },
      ],
    },
  },
  {
    files: ["*.ts", "*.js", "*.cjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["*.js", "*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // The brand scripts run in Node and sit outside the TypeScript project.
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { ...globals.node } },
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Plain scripts that the page loads before the app bundle, outside the TypeScript project.
    files: ["public/**/*.js"],
    languageOptions: { sourceType: "script" },
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ["*.cjs"],
    languageOptions: { sourceType: "commonjs" },
  },
);
