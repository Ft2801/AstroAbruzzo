// astro.config.mjs
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import svelte from "@astrojs/svelte";
import { fileURLToPath } from "url";
import path from "path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isGithubPages = process.env.GITHUB_PAGES === "true";

export default defineConfig({
  output: isGithubPages ? "static" : "server",
  base: isGithubPages ? "/AstroAbruzzo" : "/",
  adapter: isGithubPages ? undefined : cloudflare({
    platformProxy: {
      enabled: true,
    },
  }),
  integrations: [svelte()],
  vite: {
    ssr: {
      external: ["@node-rs/argon2"],
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    css: {
      preprocessorOptions: {},
    },
  },
});
