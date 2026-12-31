// A zip writer with Node built-ins (zlib), the same on every build host: deflate or store per file, UTF-8 names,
// the POSIX mode in the external attributes (version made by Unix) so that unzip keeps the executable bits; MS-DOS
// attributes for the Windows zip. No Zip64: the build stops when an archive would need it.
// Used by the packaging (scripts/package) to build the package's own zip.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

export interface ZipEntry {
  /** Path inside the archive, "/" separated; a directory ends with "/". */
  name: string;
  /** Absolute source file; absent for a directory and for an entry given by its bytes. */
  source?: string;
  /** The bytes of a file built in memory (a rendered document); used when there is no source. */
  data?: Buffer;
  mode: number;
}

/** Every directory and file under dir, sorted, prefixed by prefix; a symbolic link is an error. */
export function collectEntries(dir: string, prefix: string): ZipEntry[] {
  const out: ZipEntry[] = [{ name: `${prefix}/`, mode: 0o040755 }];
  const walk = (abs: string, rel: string) => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = `${rel}/${name}`;
      const st = lstatSync(a);
      if (st.isSymbolicLink()) throw new Error(`symbolic link in the archive tree: ${a}`);
      if (st.isDirectory()) {
        out.push({ name: `${r}/`, mode: 0o040000 | (st.mode & 0o7777) });
        walk(a, r);
      } else if (st.isFile()) out.push({ name: r, source: a, mode: 0o100000 | (st.mode & 0o7777) });
    }
  };
  walk(dir, prefix);
  return out;
}

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const MAX32 = 0xffffffff;

/** Sends the archive to sink in order, one entry at a time (the packaging never holds a whole zip in memory). */
function streamZip(entries: readonly ZipEntry[], unix: boolean, when: Date, sink: (b: Buffer) => void): number {
  if (entries.length > 0xffff) throw new Error(`${entries.length} entries: more than a zip without Zip64 holds`);
  const { time, date } = dosTime(when);
  const central: Buffer[] = [];
  let offset = 0;
  const write = (b: Buffer) => {
    sink(b);
    offset += b.length;
  };
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const isDir = e.name.endsWith("/");
    const raw = isDir ? Buffer.alloc(0) : e.source !== undefined ? readFileSync(e.source) : (e.data ?? Buffer.alloc(0));
    const crc = crc32(raw);
    const deflated = raw.length > 0 ? deflateRawSync(raw, { level: 6 }) : raw;
    const stored = deflated.length >= raw.length;
    const data = stored ? raw : deflated;
    if (raw.length > MAX32 || offset > MAX32) throw new Error(`${e.name}: beyond 4 GB, needs Zip64`);
    const method = stored ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const at = offset;
    write(local);
    write(name);
    write(data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(unix ? (3 << 8) | 20 : 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(0, 30);
    c.writeUInt16LE(0, 32);
    c.writeUInt16LE(0, 34);
    c.writeUInt16LE(0, 36);
    c.writeUInt32LE((unix ? (e.mode & 0xffff) * 0x10000 : 0) + (isDir ? 0x10 : 0), 38);
    c.writeUInt32LE(at, 42);
    central.push(c, name);
  }
  const cdStart = offset;
  for (const b of central) write(b);
  const cdSize = offset - cdStart;
  if (offset > MAX32) throw new Error("archive beyond 4 GB: needs Zip64");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(cdStart, 16);
  write(end);
  return offset;
}

/** Writes the entries to file; unix=false writes MS-DOS attributes only (the Windows zip). Returns the byte size. */
export function writeZip(file: string, entries: readonly ZipEntry[], unix: boolean, when = new Date()): number {
  const fd = openSync(file, "w");
  try {
    return streamZip(entries, unix, when, (b) => writeSync(fd, b));
  } finally {
    closeSync(fd);
  }
}
