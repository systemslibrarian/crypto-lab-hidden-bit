import type { Plugin } from 'vite';
export function pyodideDirectory(from?: string): string;
export function pyodideFile(name: string, directory?: string): Buffer;
export default function pyodideAssets(options?: { from?: string }): Plugin;
