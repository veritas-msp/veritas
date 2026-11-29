import importPlugin from "eslint-plugin-import";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import unusedImports from "eslint-plugin-unused-imports";
import globals from "globals";
import tseslint from "typescript-eslint";

export default [
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    settings: { react: { version: "detect" } },
    plugins: {
      react,
      "react-hooks": reactHooks,
      import: importPlugin,
      "unused-imports": unusedImports,
    },
    rules: {
      "no-undef": "error",
      "no-dupe-keys": "error",
      // Native popups ignore the theme: use askText() (components/Misc/PromptDialog) or toasts.
      "no-alert": "error",
      "no-unreachable": "warn",
      "no-unused-vars": "off",
      "unused-imports/no-unused-imports": "warn",
      "react/jsx-no-undef": "error",
      "react/jsx-uses-vars": "error",
      "react/jsx-uses-react": "off",
      "react/jsx-key": "warn",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "import/first": "error",
      "import/no-duplicates": "warn",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      // TypeScript itself reports undefined names in .ts files.
      "no-undef": "off",
    },
  },
  {
    files: ["src/service-worker.js"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // Tests run in Node (Vitest) and may read the backend catalog.
    files: ["src/**/__tests__/**/*.{js,ts,tsx}"],
    languageOptions: { globals: { ...globals.node } },
  },
];
