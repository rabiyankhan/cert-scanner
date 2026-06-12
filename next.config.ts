import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Prevent node-forge and pg from being bundled for the edge runtime
  serverExternalPackages: ['pg', 'node-forge', 'node-cron'],
}

export default nextConfig
