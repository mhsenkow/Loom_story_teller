// =================================================================
// Loom — ESLint flat config (Next.js + TypeScript)
// =================================================================
// Keeps `npm run lint` / `make check-ts` non-interactive. Ignores Rust
// and build output so agents only lint the Next.js app under src/.
// =================================================================

import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // React Compiler rules: many valid patterns (refs for remount keys, TanStack Virtual,
      // intentional hook deps) are flagged as errors; keep the tree lint-clean without
      // rewriting large components.
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/incompatible-library": "warn",
      // Intentional unused bindings use a leading underscore (params kept for API shape).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      // jsx-a11y via eslint-config-next/core-web-vitals (LOOM-483 / Wave 2A 5.10) — enforced as errors:
      "jsx-a11y/control-has-associated-label": [
        "error",
        {
          // Inputs/textareas are properly checked by label-has-associated-control (which understands htmlFor).
          ignoreElements: [
            "audio",
            "canvas",
            "embed",
            "input",
            "textarea",
            "option",
            "td",
            "tr",
            "video",
          ],
        },
      ],
      "jsx-a11y/label-has-associated-control": [
        "error",
        {
          controlComponents: ["AnalysisNumberInput"],
        },
      ],
      "jsx-a11y/click-events-have-key-events": "error",
      "jsx-a11y/no-static-element-interactions": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name='useLoomStore'][arguments.length=0]",
          message:
            "Use selective useLoomStore((s) => …) slices (LOOM-067); whole-store subscription rerenders on every write.",
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "node_modules/**",
    "src-tauri/**",
    "scripts/**",
    "*.config.*",
  ]),
]);
