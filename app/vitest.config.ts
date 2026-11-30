import { defineConfig } from 'vitest/config';
import { sharedSchemaResolve } from './shared-schema.config';

export default defineConfig({
  resolve: sharedSchemaResolve,
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
