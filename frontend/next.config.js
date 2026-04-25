/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '5001',
      },
      {
        protocol: 'https',
        hostname: '**', // For any external images you might use
      },
    ],
    // If you're only using local images from /public, you don't need remotePatterns at all
  },
  // Enable React strict mode
  reactStrictMode: true,
  // Disable x-powered-by header for security
  poweredByHeader: false,
};

module.exports = nextConfig;
