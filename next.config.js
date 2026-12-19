const { PHASE_DEVELOPMENT_SERVER } = require("next/constants");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Deliver complete head metadata even to unknown crawlers that cannot run JS.
  // Apply the same rendering behavior to people and bots.
  htmlLimitedBots: /.*/,
  async redirects() {
    return [
      {
        source: "/products/g222-01",
        destination: "/products/g22201",
        permanent: true,
      },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    qualities: [75, 80, 90],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "ldjcivtrbmxmkemjqqdi.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "**",
      },
      {
        protocol: "https",
        hostname: "**.cdninstagram.com",
      },
      {
        protocol: "https",
        hostname: "**.fbcdn.net",
      },
    ],
  },
};

module.exports = (phase) => {
  // Next sets PORT to the actual listening port, including automatic retries.
  // Each dev server cleans its output on startup, so it needs its own directory.
  const port = Number(process.env.PORT) || 3000;
  return {
    ...nextConfig,
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? `.next-dev/${port}` : ".next",
  };
};
