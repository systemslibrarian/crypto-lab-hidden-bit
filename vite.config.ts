import { defineConfig } from 'vitest/config';
import pyodideAssets from './tools/vite-pyodide.mjs';
import pythonKit from './tools/vite-python-kit.mjs';

export default defineConfig({
  base: '/crypto-lab-hidden-bit/',
  plugins: [pyodideAssets(), pythonKit({ fileName: 'hidden-bit-python-kit.zip', prefix: 'hidden-bit-python-kit' })],
  build: {
    rollupOptions: {
      input: {
        index: 'index.html', // keeps the entry chunk named index-<hash>.js, which fleet tools and scripts look for
        worksheet: 'worksheets/index.html',
        worksheetInstructor: 'worksheets/instructor.html',
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/game/**/*.ts',
        'src/schemes/**/*.ts',
        'src/adversaries/**/*.ts',
        'src/prf/**/*.ts',
        'src/proofs/**/*.ts',
        'src/reduction/**/*.ts',
        'src/kats.ts',
      ],
      exclude: ['src/**/*.test.ts'],
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 90,
      },
    },
  },
});
