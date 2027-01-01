// Builds the website for the local stack (temporary data, no real login or payments). Run `npm run build` again afterwards.
import { spawnSync } from "node:child_process";
const { status } = spawnSync("npx next build --webpack", {
  shell: true,
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_API_URL: "http://localhost:8080",
    NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local",
  },
});
process.exit(status ?? 1);
