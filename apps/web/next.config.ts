import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@ghr/ui', '@ghr/shared'],
  serverExternalPackages: ['@node-rs/argon2', 'sharp', 'pino', 'pg', 'ws'],
  webpack: (config: { externals?: unknown }, { isServer }: { isServer: boolean }) => {
    if (isServer) {
      const existingExternals: unknown[] = Array.isArray(config.externals)
        ? (config.externals as unknown[])
        : config.externals !== undefined
          ? [config.externals]
          : [];
      config.externals = [...existingExternals, '@node-rs/argon2', 'sharp'];
    }
    return config;
  },
};

export default nextConfig;
