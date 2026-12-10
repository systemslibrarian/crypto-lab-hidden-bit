// Vite plugin: publish the take-home Python kit as one zip, built from the
// repository's python/ folder at build time (so the zip can never disagree with
// the folder). Stored, uncompressed ZIP: small files, no dependency.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function walk(directory) {
  return readdirSync(directory).sort().flatMap((name) => {
    if (name === '__pycache__' || name.startsWith('.') || name.endsWith('.pyc')) return [];
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** A stored ZIP of every file under `directory`, inside a top folder named `prefix`. */
export function zipDirectory(directory, prefix) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // A fixed DOS timestamp (1 Jan 2026), so the zip is byte-identical between builds.
  const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const path of walk(directory)) {
    const name = Buffer.from(`${prefix}/${relative(directory, path).split(sep).join('/')}`);
    const data = readFileSync(path);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** @param {{ directory?: string, fileName: string, prefix: string }} options */
export default function pythonKit(options) {
  const directory = options.directory ?? 'python';
  return {
    name: 'crypto-lab-python-kit',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: options.fileName, source: zipDirectory(directory, options.prefix) });
    },
  };
}
