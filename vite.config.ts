import { defineConfig } from "vite";

const target =
  process.env.ONDA_API_TARGET ??
  "https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io";

const apiRoutes = ["/api", "/mcp", "/oauth", "/.well-known", "/health"];

export default defineConfig({
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      apiRoutes.map((route) => [route, { target, changeOrigin: true }]),
    ),
  },
});
