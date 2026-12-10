import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A interface é exportada como arquivos estáticos e carregada pelo Electron.
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true
  },
  // Necessário no modo de exportação estática.
  cacheComponents: false,
  partialPrefetching: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
