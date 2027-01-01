import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { visualizer } from "rollup-plugin-visualizer";
import { VitePWA } from "vite-plugin-pwa";

// The offline shell needs its static imports and the lazy homepage.
const offlineAssets = new Set<string>();
const offlineShellAssets: Plugin = {
  name: "offline-shell-assets",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html, { bundle }) {
      const home = Object.values(bundle ?? {}).find(output =>
        output.type === "chunk" && output.facadeModuleId?.endsWith("/src/pages/Home.tsx"));
      if (!home || !bundle) return html;
      const homeModules = new Set([home.fileName]);
      for (const file of homeModules) {
        const chunk = bundle[file];
        if (chunk?.type === "chunk") {
          chunk.imports.filter(dependency => dependency in bundle).forEach(dependency => homeModules.add(dependency));
        }
      }
      const preload = [...homeModules].filter(file => !html.includes(`"/${file}"`)).map(file => `/${file}`).join(" ");
      return html.replace("<!-- HOME_ROUTE_MODULES -->", `<!-- HOME_ROUTE_MODULES ${preload} -->`);
    },
  },
  generateBundle(_options, bundle) {
    offlineAssets.clear();
    function include(file: string) {
      if (offlineAssets.has(file)) return;
      offlineAssets.add(file);
      const chunk = bundle[file];
      if (chunk?.type !== "chunk") return;
      chunk.imports.filter(dependency => dependency in bundle).forEach(include);
      for (const css of chunk.viteMetadata?.importedCss ?? []) offlineAssets.add(css);
      for (const asset of chunk.viteMetadata?.importedAssets ?? []) offlineAssets.add(asset);
    }
    for (const output of Object.values(bundle)) {
      if (output.type === "chunk" && (output.isEntry || output.facadeModuleId?.endsWith("/src/pages/Home.tsx"))) {
        include(output.fileName);
      }
    }
  },
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 3030,
    hmr: {
      overlay: false,
    },
    fs: {
      allow: [".."],
    },
  },
  preview: {
    port: 4173,
    host: true,
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),

    // BUILD-3: bundle visualizer (only in analyze mode)
    mode === "analyze" &&
      visualizer({
        open: true,
        filename: "bundle-stats.html",
        gzipSize: true,
        brotliSize: true,
      }),

    offlineShellAssets,
    // BUILD-4: Progressive Web App
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      strategies: "generateSW",
      workbox: {
        importScripts: ["push-sw.js"],
        sourcemap: false,
        navigateFallback: "",
        directoryIndex: "",
        globPatterns: [
          "index.html", "offline.html", "push-sw.js",
          "favicon.ico", "pwa-*.png", "playturf-logo.webp",
          "assets/**/*.{js,css,woff,woff2}", "assets/images/play-turf-logo-*.webp",
        ],
        globIgnores: ["**/*.map", "**/*.br", "**/*.gz"],
        manifestTransforms: [async entries => ({
          manifest: entries.filter(({ url }) => !url.startsWith("assets/") || offlineAssets.has(url)),
          warnings: [],
        })],
        runtimeCaching: [
          {
            urlPattern: ({ request, url, sameOrigin }) => sameOrigin && request.mode === "navigate" && url.pathname === "/" && !url.searchParams.has("code"),
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: "/index.html" } },
          },
          {
            urlPattern: ({ request, url, sameOrigin }) =>
              sameOrigin && request.mode === "navigate" &&
              !url.searchParams.has("code") &&
              !/^\/(?:api|admin|client|login|signup|auth|account|bookings?|forgot-password|score-room|more|avatar|theme|luxury)(?:\/|$)/i.test(url.pathname) &&
              !/\.[^/]+$/.test(url.pathname),
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: "/offline.html" } },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/(?:css\/)?[^/]+-[\w-]{8}\.(?:js|css)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "playturf-versioned-code",
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/fonts\/[^/]+-[\w-]{8}\.woff2$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "playturf-versioned-fonts",
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => /^\/(auth|rest|storage|functions)\/v1\//.test(url.pathname),
            handler: "NetworkOnly",
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/images\/[^/]+-[\w-]{8}\.(?:png|jpg|jpeg|svg|gif|webp|avif)$/i.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "playturf-versioned-images",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: "PlayTurf",
        short_name: "PlayTurf",
        description: "Book sports turfs and join tournaments easily",
        theme_color: "#050505",
        background_color: "#050505",
        display: "standalone",
        orientation: "portrait",
        scope: "/",
        start_url: "/",
        categories: ["sports", "booking", "lifestyle"],
        lang: "en",
        dir: "ltr",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "monochrome",
          },
        ],
        shortcuts: [
          {
            name: "Book a Turf",
            short_name: "Book",
            description: "Quickly book a sports turf",
            url: "/?action=book",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192" }],
          },
          {
            name: "Open Games",
            short_name: "Games",
            description: "Join open games near you",
            url: "/open-games",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192" }],
          },
          {
            name: "My Bookings",
            short_name: "Bookings",
            description: "View your upcoming bookings",
            url: "/bookings",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192" }],
          },
        ],
        related_applications: [],
        prefer_related_applications: false,
      },
      devOptions: {
        enabled: true,
      },
    }),
  ].filter(Boolean),

  build: {
    // BUILD-1: Terser minification with console/debugger removal in production
    minify: "terser",
    cssMinify: true,
    sourcemap: false,
    chunkSizeWarningLimit: 500,
    reportCompressedSize: false, // Faster builds
    assetsInlineLimit: 4096, // Inline small assets < 4KB
    cssCodeSplit: true,
    modulePreload: {
      polyfill: true,
    },
    target: ["es2022", "edge118", "firefox120", "chrome120", "safari17"],

    terserOptions: {
      compress: {
        drop_console: false,
        drop_debugger: true,
        passes: 2,
      },
      format: {
        comments: false,
      },
    },

    rollupOptions: {
      output: {
        // Optimized file naming for long-term caching
        entryFileNames: "assets/[name]-[hash:8].js",
        chunkFileNames: "assets/[name]-[hash:8].js",
        assetFileNames: (assetInfo) => {
          const info = assetInfo.name || "";
          if (/\.(woff2?|ttf|otf|eot)$/.test(info)) {
            return "assets/fonts/[name]-[hash:8][extname]";
          }
          if (/\.(png|jpe?g|gif|svg|webp|avif|ico)$/.test(info)) {
            return "assets/images/[name]-[hash:8][extname]";
          }
          if (/\.css$/.test(info)) {
            return "assets/css/[name]-[hash:8][extname]";
          }
          return "assets/[name]-[hash:8][extname]";
        },
        // Manual chunks for optimal caching
        manualChunks(id) {
          // Core React — smallest, most stable, best cached
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/") ||
            id.includes("node_modules/object-assign/") ||
            id.includes("node_modules/use-sync-external-store/")
          ) {
            return "vendor-react";
          }
          // Router
          if (
            id.includes("node_modules/react-router/") ||
            id.includes("node_modules/react-router-dom/") ||
            id.includes("node_modules/@remix-run/") ||
            id.includes("node_modules/history/")
          ) {
            return "vendor-router";
          }
          // Radix UI — large, very stable, rarely changes
          if (id.includes("node_modules/@radix-ui/")) {
            return "vendor-radix";
          }
          // Supabase — stable, isolated
          if (
            id.includes("node_modules/@supabase/") ||
            id.includes("node_modules/@supabase-realtime/")
          ) {
            return "vendor-supabase";
          }
          // Framer Motion — includes sub-packages (motion-dom, motion-utils)
          if (
            id.includes("node_modules/framer-motion") ||
            id.includes("node_modules/motion-dom") ||
            id.includes("node_modules/motion-utils")
          ) {
            return "vendor-framer";
          }
          // TanStack Query — data fetching
          if (id.includes("node_modules/@tanstack/")) {
            return "vendor-query";
          }
          // Lucide icons — large icon set
          if (id.includes("node_modules/lucide-react/")) {
            return "vendor-icons";
          }
          // PDF entries follow their dynamic imports so ticket and invoice libraries load separately.
          // QR code generation
          if (
            id.includes("node_modules/qrcode/") ||
            id.includes("node_modules/dijkstrajs/")
          ) {
            return "vendor-qr";
          }
          // Recharts / charts
          if (
            id.includes("node_modules/recharts/") ||
            id.includes("node_modules/victory-") ||
            id.includes("node_modules/d3-")
          ) {
            return "vendor-charts";
          }
          // Form handling
          if (
            id.includes("node_modules/react-hook-form/") ||
            id.includes("node_modules/@hookform/") ||
            id.includes("node_modules/zod/")
          ) {
            return "vendor-forms";
          }
          // Carousel / UI utilities
          if (
            id.includes("node_modules/embla-carousel/") ||
            id.includes("node_modules/vaul/") ||
            id.includes("node_modules/sonner/") ||
            id.includes("node_modules/cmdk/")
          ) {
            return "vendor-ui-utils";
          }
          // Sentry / monitoring
          if (
            id.includes("node_modules/@sentry/")
          ) {
            return "vendor-monitoring";
          }
        },
      },
    },
  },

  resolve: {
    alias: [
      { find: "@/assets", replacement: path.resolve(__dirname, "../assets") },
      { find: "@/components", replacement: path.resolve(__dirname, "./src/components") },
      { find: "@/ui", replacement: path.resolve(__dirname, "./src/ui") },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },

  // Optimize dependency pre-bundling
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-router-dom",
      "@tanstack/react-query",
      "@supabase/supabase-js",
      "framer-motion",
      "lucide-react",
      "sonner",
      "zod",
      "clsx",
      "tailwind-merge",
      "class-variance-authority",
    ],
    exclude: ["@sentry/react"],
    esbuildOptions: {
      target: "es2022",
    },
  },

  // CSS optimizations
  css: {
    devSourcemap: mode === "development",
    modules: {
      scopeBehaviour: "local",
    },
  },
}));
