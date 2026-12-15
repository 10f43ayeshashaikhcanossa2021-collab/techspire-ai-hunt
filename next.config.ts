import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: [
    '**.run.app',
    '**.googleusercontent.com',
    '**.aistudio.google.com',
    '**.localhost',
    'localhost',
    '127.0.0.1',
  ],
};

export default nextConfig;
