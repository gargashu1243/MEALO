import path from 'node:path';
import constants from 'next/constants.js';
import createNextIntlPlugin from 'next-intl/plugin';

const { PHASE_DEVELOPMENT_SERVER } = constants;
const withNextIntl = createNextIntlPlugin('./src/lib/i18n/request.ts');

export default function createConfig(phase) {
  /** @type {import('next').NextConfig} */
  const nextConfig = {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    output: 'standalone',
    experimental: {
      cpus: 1,
      workerThreads: false,
      webpackBuildWorker: false,
    },
    images: {
      unoptimized: true,
    },
    webpack: (config) => {
      config.resolve.alias['@'] = path.resolve(process.cwd(), 'src');
      config.watchOptions = {
        ...(config.watchOptions ?? {}),
        ignored: [
          '**/.git/**',
          '**/.next/**',
          '**/.next-dev/**',
          '**/node_modules/**',
          '**/.playwright-cli/**',
          '**/tmp-verify/**',
        ],
      };
      return config;
    },
  };

  return withNextIntl(nextConfig);
}
