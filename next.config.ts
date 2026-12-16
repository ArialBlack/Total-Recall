import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Production build optimization
  output: 'standalone',
  // E2E runs its own dev server next to the regular one: separate build dir
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Loaded by Node as is: pdf.js spawns a worker from its own files, pg-boss ships SQL plans
  serverExternalPackages: ['pdf-parse', 'pdfjs-dist', 'pg-boss', 'pg'],
  // Loaded by pdf.js at run time, so the standalone build doesn't see them: its worker, and
  // @napi-rs/canvas (DOMMatrix on Node — without it every PDF fails in the Docker image)
  outputFileTracingIncludes: {
    '/**': ['./node_modules/pdfjs-dist/legacy/build/**', './node_modules/@napi-rs/canvas*/**'],
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
