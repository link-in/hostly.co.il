import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The price reader runs a real browser on the server; these packages must
  // stay outside the bundle, and the browser binary must ship with the route.
  serverExternalPackages: ['playwright-core', '@sparticuz/chromium'],
  outputFileTracingIncludes: {
    '/api/dashboard/price-check/read': [
      './node_modules/@sparticuz/chromium/bin/**',
      // Read by playwright-core through a computed path, which the build does not detect.
      './node_modules/playwright-core/browsers.json',
    ],
  },
  images: {
    unoptimized: false,
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'uyqysnlqsxdyhujgzrvz.supabase.co',
        port: '',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
  async headers() {
    return [
      {
        // Allow the /embed page to be loaded inside iframes from any origin.
        source: '/embed',
        headers: [
          { key: 'X-Frame-Options',          value: 'ALLOWALL' },
          { key: 'Content-Security-Policy',   value: "frame-ancestors *" },
          { key: 'Access-Control-Allow-Origin', value: '*' },
        ],
      },
    ]
  },
};

export default nextConfig;
