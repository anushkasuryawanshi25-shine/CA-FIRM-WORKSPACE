import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/mysql/**/*.mysql.test.js'],
    testTimeout: 45000,
    hookTimeout: 45000,
    fileParallelism: false,
  },
});
