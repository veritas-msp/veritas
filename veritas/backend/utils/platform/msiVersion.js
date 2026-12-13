import fs from "fs";

/**
 * Reads the agent version stored inside a Windows Installer package (.msi), without Windows APIs,
 * so the server can tell which agent an MSI really installs even when it has no manifest.json.
 *
 * An MSI is an OLE compound file (CFB) holding the database tables as streams:
 *   - File table: Version column of VeritasAgent.exe = FileVersion of the exe (what the agent reports);
 *   - Property table: ProductVersion, used when the File table gives nothing.
 * Returns e.g. "1.2.0", or null when the file is not a readable MSI.
 */

const CFB_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const END_OF_CHAIN = 0xfffffffa; // every value from here on is a marker, not a sector
const MSI_NAME_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._";

function readCfb(buf) {
  if (buf.length < 512 || !buf.subarray(0, 8).equals(CFB_SIGNATURE)) return null;
  const sectorSize = 1 << buf.readUInt16LE(30);
  const miniSectorSize = 1 << buf.readUInt16LE(32);
  const firstDirSector = buf.readUInt32LE(48);
  const miniStreamCutoff = buf.readUInt32LE(56);
  const firstMiniFatSector = buf.readUInt32LE(60);
  let difatSector = buf.readUInt32LE(68);
  const sectorOffset = (sector) => (sector + 1) * sectorSize;
  const maxSectors = Math.ceil(buf.length / sectorSize) + 1;

  // FAT sector list: 109 entries in the header, the rest in the DIFAT chain.
  const fatSectors = [];
  for (let i = 0; i < 109; i += 1) {
    const s = buf.readUInt32LE(76 + i * 4);
    if (s < END_OF_CHAIN) fatSectors.push(s);
  }
  for (let guard = 0; difatSector < END_OF_CHAIN && guard < maxSectors; guard += 1) {
    const base = sectorOffset(difatSector);
    const perSector = sectorSize / 4 - 1;
    for (let i = 0; i < perSector; i += 1) {
      const s = buf.readUInt32LE(base + i * 4);
      if (s < END_OF_CHAIN) fatSectors.push(s);
    }
    difatSector = buf.readUInt32LE(base + perSector * 4);
  }
  const fat = [];
  for (const s of fatSectors) {
    const base = sectorOffset(s);
    for (let i = 0; i < sectorSize / 4 && base + i * 4 + 4 <= buf.length; i += 1) {
      fat.push(buf.readUInt32LE(base + i * 4));
    }
  }

  const chain = (start, table) => {
    const out = [];
    for (let s = start; s < END_OF_CHAIN && out.length <= table.length; s = table[s]) {
      if (s >= table.length) break;
      out.push(s);
    }
    return out;
  };
  const readRegular = (start, size) => {
    const parts = chain(start, fat).map((s) =>
      buf.subarray(sectorOffset(s), sectorOffset(s) + sectorSize),
    );
    const all = Buffer.concat(parts);
    return size == null ? all : all.subarray(0, size);
  };

  const dir = readRegular(firstDirSector);
  const entries = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const type = dir[off + 66];
    if (!type) continue;
    const nameLength = Math.max(0, dir.readUInt16LE(off + 64) - 2);
    entries.push({
      name: dir.toString("utf16le", off, off + Math.min(nameLength, 64)),
      type,
      start: dir.readUInt32LE(off + 116),
      size: dir.readUInt32LE(off + 120),
    });
  }
  const root = entries.find((e) => e.type === 5);
  const miniStream = root ? readRegular(root.start, root.size) : Buffer.alloc(0);
  const miniFatBytes = readRegular(firstMiniFatSector);
  const miniFat = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) miniFat.push(miniFatBytes.readUInt32LE(i));

  return {
    entries,
    read(entry) {
      if (entry.size >= miniStreamCutoff) return readRegular(entry.start, entry.size);
      const parts = chain(entry.start, miniFat).map((s) =>
        miniStream.subarray(s * miniSectorSize, (s + 1) * miniSectorSize),
      );
      return Buffer.concat(parts).subarray(0, entry.size);
    },
  };
}

/** Stream names of MSI tables are packed two characters per UTF-16 unit; "!" marks a table. */
function decodeMsiStreamName(name) {
  let out = "";
  for (const ch of name) {
    const c = ch.charCodeAt(0);
    if (c === 0x4840) out += "!";
    else if (c >= 0x4800 && c < 0x4840) out += MSI_NAME_CHARS[c - 0x4800];
    else if (c >= 0x3800 && c < 0x4800) {
      const v = c - 0x3800;
      out += MSI_NAME_CHARS[v & 0x3f] + MSI_NAME_CHARS[v >> 6];
    } else out += ch;
  }
  return out;
}

function readStringPool(pool, data) {
  const words = [];
  for (let i = 0; i + 2 <= pool.length; i += 2) words.push(pool.readUInt16LE(i));
  const longRefs = Boolean((words[1] || 0) & 0x8000);
  const strings = [null];
  const count = Math.floor(words.length / 2);
  let offset = 0;
  for (let i = 1; i < count;) {
    const len = words[i * 2];
    const refs = words[i * 2 + 1];
    if (len === 0 && refs === 0) {
      strings.push("");
      i += 1;
      continue;
    }
    let size;
    if (len === 0) {
      // > 64 KB string: the high word sits in the refcount of the next entry.
      size = ((words[i * 2 + 3] || 0) << 16) + (words[i * 2 + 2] || 0);
      i += 2;
    } else {
      size = len;
      i += 1;
    }
    strings.push(data.toString("latin1", offset, offset + size));
    offset += size;
  }
  return { strings, refSize: longRefs ? 3 : 2 };
}

/** Reads a table column-wise (MSI stores all values of column 1, then column 2…). */
function readTable(stream, columnSizes) {
  const rowSize = columnSizes.reduce((a, b) => a + b, 0);
  if (!rowSize) return [];
  const rows = Math.floor(stream.length / rowSize);
  const out = Array.from({ length: rows }, () => []);
  let base = 0;
  for (const size of columnSizes) {
    for (let r = 0; r < rows; r += 1) {
      const off = base + r * size;
      let value;
      if (size === 4) value = stream.readUInt32LE(off);
      else if (size === 3) value = stream.readUInt16LE(off) + (stream[off + 2] << 16);
      else value = stream.readUInt16LE(off);
      out[r].push(value);
    }
    base += rows * size;
  }
  return out;
}

/** "1.2.0.0" → "1.2.0" (the agent reports three parts). */
export function normalizeMsiVersion(value) {
  const v = String(value || "").trim();
  if (!/^\d+(\.\d+){1,3}$/.test(v)) return null;
  const parts = v.split(".");
  if (parts.length === 4 && parts[3] === "0") parts.pop();
  return parts.join(".");
}

/**
 * @param {Buffer} buf MSI file contents
 * @param {string} [exeName] file whose version is the agent version
 * @returns {{agentVersion: string|null, productVersion: string|null}|null}
 */
export function readMsiVersions(buf, exeName = "VeritasAgent.exe") {
  const cfb = readCfb(buf);
  if (!cfb) return null;
  const streams = new Map(cfb.entries.map((e) => [decodeMsiStreamName(e.name), e]));
  const pool = streams.get("!_StringPool");
  const data = streams.get("!_StringData");
  if (!pool || !data) return null;
  const { strings, refSize } = readStringPool(cfb.read(pool), cfb.read(data));
  const str = (ref) => strings[ref] ?? null;

  let productVersion = null;
  const property = streams.get("!Property");
  if (property) {
    for (const [key, value] of readTable(cfb.read(property), [refSize, refSize])) {
      if (str(key) === "ProductVersion") productVersion = normalizeMsiVersion(str(value));
    }
  }

  // File table layout comes from _Columns (Table, Number, Name, Type).
  let agentVersion = null;
  const columnsStream = streams.get("!_Columns");
  const fileStream = streams.get("!File");
  if (columnsStream && fileStream) {
    const fileColumns = readTable(cfb.read(columnsStream), [refSize, 2, refSize, 2])
      .filter(([table]) => str(table) === "File")
      .map(([, number, name, type]) => ({
        number: number & 0x7fff,
        name: str(name),
        type: type & 0x7fff,
      }))
      .sort((a, b) => a.number - b.number);
    const sizes = fileColumns.map((c) =>
      c.type & 0x0800 ? refSize : (c.type & 0xff) === 4 ? 4 : 2,
    );
    const fileNameIdx = fileColumns.findIndex((c) => c.name === "FileName");
    const versionIdx = fileColumns.findIndex((c) => c.name === "Version");
    if (fileNameIdx >= 0 && versionIdx >= 0) {
      const wanted = exeName.toLowerCase();
      for (const row of readTable(cfb.read(fileStream), sizes)) {
        const names = String(str(row[fileNameIdx]) || "")
          .toLowerCase()
          .split("|");
        if (names.includes(wanted)) {
          agentVersion = normalizeMsiVersion(str(row[versionIdx]));
          break;
        }
      }
    }
  }
  return { agentVersion, productVersion };
}

/** Agent version an MSI installs (VeritasAgent.exe, else ProductVersion), or null. */
export function readMsiAgentVersion(filePath) {
  try {
    const versions = readMsiVersions(fs.readFileSync(filePath));
    return versions?.agentVersion || versions?.productVersion || null;
  } catch {
    return null;
  }
}
