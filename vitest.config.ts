import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Keep Vitest isolated from .env.local so offline mock tests stay deterministic;
    // Supabase integration tests explicitly inject a mock client via setSupabaseClientForTesting.
    envDir: './scripts',
    test: {
      testTimeout: 15000,
    },
  })
);
