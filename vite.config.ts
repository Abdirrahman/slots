import { defineConfig } from "vite";

export default defineConfig({
  // Three.js and its addons must resolve to one instance, or materials silently mismatch.
  resolve: { dedupe: ["three"] },
  // Keep the renderer and math library cacheable across gameplay updates.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "three-core", test: /three\.core\.js$/ },
            { name: "three-renderer", test: /three\.module\.js$/ },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      "/ws": {
        target: "ws://127.0.0.1:3000",
        ws: true,
      },
    },
  },
});
