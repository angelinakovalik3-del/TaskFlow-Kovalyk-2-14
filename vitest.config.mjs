import {
  cloudflareTest,
  readD1Migrations
} from "@cloudflare/vitest-plugin";

import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = (
    await readD1Migrations("./migrations")
  ).filter(
    migration => migration.name !== "0003_fix_due_date.sql"
  );

  return {
    plugins: [
      cloudflareTest({
        wrangler: {
          configPath: "./wrangler.jsonc",
        },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
          },
        },
      }),
    ],
  };
});