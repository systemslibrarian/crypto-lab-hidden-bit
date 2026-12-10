import type { Plugin } from 'vite';
export function crc32(bytes: Uint8Array): number;
export function zipDirectory(directory: string, prefix: string): Buffer;
export default function pythonKit(options: { directory?: string; fileName: string; prefix: string }): Plugin;
