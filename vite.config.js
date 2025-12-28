import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import fs from "node:fs/promises";
import path from "node:path";

const localFilePlugin = () => {
  const rootPath = path.resolve(process.cwd());
  const normalizedRoot = rootPath.toLowerCase();

  return {
    name: "local-file-loader",
    configureServer(server) {
      server.middlewares.use("/__local_file", async (req, res) => {
        const requestUrl = new URL(
          req.originalUrl || req.url,
          "http://localhost"
        );
        const rawPath = requestUrl.searchParams.get("path");
        if (!rawPath) {
          res.statusCode = 400;
          res.end("Missing path.");
          return;
        }

        const resolved = path.resolve(rawPath);
        const normalizedResolved = resolved.toLowerCase();
        if (
          normalizedResolved !== normalizedRoot &&
          !normalizedResolved.startsWith(normalizedRoot + path.sep)
        ) {
          res.statusCode = 403;
          res.end("Forbidden.");
          return;
        }

        try {
          const data = await fs.readFile(resolved, "utf-8");
          res.setHeader("Content-Type", "application/json");
          res.end(data);
        } catch (error) {
          res.statusCode = 404;
          res.end("Not found.");
        }
      });
    },
  };
};

export default defineConfig({
  plugins: [vue(), localFilePlugin()],
  server: {
    watch: {
      usePolling: true,
      interval: 100,
    },
    fs: {
      allow: [process.cwd()],
    },
  },
})
