/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  transpilePackages: ['@clientsphere/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
