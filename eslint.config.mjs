import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // New in eslint-plugin-react-hooks v7 (enabled by eslint-config-next 16).
      // The app intentionally loads Supabase data / sessionStorage in effects;
      // revisit if migrating data fetching to server components or the React Compiler.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores(["node_modules/**", ".next/**", "out/**", "build/**", "next-env.d.ts", "supabase/.temp/**", "supabase/.branches/**"]),
]);

export default eslintConfig;
