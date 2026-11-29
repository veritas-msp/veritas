// Backend lint (`npm run lint:api`). The frontend has its own config in frontend/.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default [
  {
    ignores: ["**/node_modules/", "backend/uploads/", "backend/reports/", "frontend/", "scripts/"],
  },
  {
    files: ["backend/**/*.{js,mjs}"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": [
        "warn",
        { args: "none", ignoreRestSiblings: true, caughtErrors: "none" },
      ],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-control-regex": "off",
      "no-useless-catch": "warn",
      "no-useless-escape": "warn",
      "no-extra-boolean-cast": "warn",
    },
  },
  prettier,
];
