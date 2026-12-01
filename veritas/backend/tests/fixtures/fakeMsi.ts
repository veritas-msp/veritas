/**
 * Builds a minimal but valid Windows Installer file (OLE compound file holding the MSI tables
 * _StringPool, _StringData, _Columns, File and Property), enough for utils/msiVersion.js.
 */

const NAME_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._";
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
const SECTOR = 512;

/** MSI table stream name: "!" prefix + two characters per UTF-16 unit. */
function msiTableStreamName(table: string): string {
  let out = String.fromCharCode(0x4840);
  for (let i = 0; i < table.length;) {
    const ch = table.charAt(i);
    const a = NAME_CHARS.indexOf(ch);
    const b = i + 1 < table.length ? NAME_CHARS.indexOf(table.charAt(i + 1)) : -1;
    if (a >= 0 && b >= 0) {
      out += String.fromCharCode(0x3800 + a + (b << 6));
      i += 2;
    } else {
      out += a >= 0 ? String.fromCharCode(0x4800 + a) : ch;
      i += 1;
    }
  }
  return out;
}

function buildCfb(streams: Array<{ name: string; data: Buffer }>): Buffer {
  const dirSectors = Math.ceil(((streams.length + 1) * 128) / SECTOR);
  const fat: number[] = [FAT_SECTOR];
  let next = 1;
  const chainOf = (count: number) => {
    const start = next;
    for (let i = 0; i < count; i += 1) fat.push(i === count - 1 ? END : next + i + 1);
    next += count;
    return start;
  };
  const firstDir = chainOf(dirSectors);
  const starts = streams.map((s) =>
    s.data.length ? chainOf(Math.ceil(s.data.length / SECTOR)) : END,
  );
  if (fat.length > SECTOR / 4) throw new Error("fake MSI too large for one FAT sector");

  const header = Buffer.alloc(SECTOR);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44); // FAT sectors
  header.writeUInt32LE(firstDir, 48);
  header.writeUInt32LE(0, 56); // mini stream cutoff 0: every stream lives in regular sectors
  header.writeUInt32LE(END, 60);
  header.writeUInt32LE(0, 64);
  header.writeUInt32LE(END, 68);
  header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i += 1) header.writeUInt32LE(i === 0 ? 0 : FREE, 76 + i * 4);

  const fatBuf = Buffer.alloc(SECTOR, 0xff);
  fat.forEach((v, i) => fatBuf.writeUInt32LE(v, i * 4));

  const dir = Buffer.alloc(dirSectors * SECTOR);
  const entry = (
    i: number,
    name: string,
    type: number,
    start: number,
    size: number,
    right: number,
    child: number,
  ) => {
    const off = i * 128;
    dir.write(name, off, "utf16le");
    dir.writeUInt16LE((name.length + 1) * 2, off + 64);
    dir[off + 66] = type;
    dir[off + 67] = 1;
    dir.writeUInt32LE(FREE, off + 68);
    dir.writeUInt32LE(right, off + 72);
    dir.writeUInt32LE(child, off + 76);
    dir.writeUInt32LE(start, off + 116);
    dir.writeUInt32LE(size, off + 120);
  };
  entry(0, "Root Entry", 5, END, 0, FREE, streams.length ? 1 : FREE);
  streams.forEach((s, i) =>
    entry(
      i + 1,
      s.name,
      2,
      starts[i] ?? END,
      s.data.length,
      i + 1 < streams.length ? i + 2 : FREE,
      FREE,
    ),
  );

  const data = streams.map((s) => {
    const padded = Buffer.alloc(Math.ceil(s.data.length / SECTOR) * SECTOR);
    s.data.copy(padded);
    return padded;
  });
  return Buffer.concat([header, fatBuf, dir, ...data]);
}

type Cell = { str: string } | { i2: number } | { i4: number };

/**
 * @param agentVersion File.Version of VeritasAgent.exe (e.g. "1.0.13.0")
 * @param productVersion Property ProductVersion
 */
export function buildFakeMsi({
  agentVersion,
  productVersion,
}: {
  agentVersion?: string;
  productVersion?: string;
}): Buffer {
  const strings: string[] = [];
  const ref = (s: string) => {
    let i = strings.indexOf(s);
    if (i < 0) i = strings.push(s) - 1;
    return i + 1;
  };

  // Column-wise table stream: all values of column 1, then column 2…
  const table = (rows: Cell[][]) => {
    if (!rows.length) return Buffer.alloc(0);
    const parts: Buffer[] = [];
    for (let c = 0; c < (rows[0]?.length ?? 0); c += 1) {
      for (const row of rows) {
        const cell = row[c];
        if (!cell) continue;
        if ("str" in cell) {
          const b = Buffer.alloc(2);
          b.writeUInt16LE(cell.str === "" ? 0 : ref(cell.str));
          parts.push(b);
        } else if ("i2" in cell) {
          const b = Buffer.alloc(2);
          b.writeUInt16LE(cell.i2 + 0x8000);
          parts.push(b);
        } else {
          const b = Buffer.alloc(4);
          b.writeUInt32LE((cell.i4 + 0x80000000) >>> 0);
          parts.push(b);
        }
      }
    }
    return Buffer.concat(parts);
  };

  const fileColumns: Array<[string, number]> = [
    ["File", 0x0d48],
    ["Component_", 0x0d48],
    ["FileName", 0x0fff],
    ["FileSize", 0x0104],
    ["Version", 0x1d48],
    ["Language", 0x1d14],
    ["Attributes", 0x1502],
    ["Sequence", 0x0502],
  ];
  const columns = table(
    fileColumns.map(([name, type], i) => [
      { str: "File" },
      { i2: i + 1 },
      { str: name },
      { i2: type },
    ]),
  );
  const files = table([
    [
      { str: "fil1" },
      { str: "cmp1" },
      { str: "appsett.jso|appsettings.json" },
      { i4: 137 },
      { str: "" },
      { str: "" },
      { i2: 512 },
      { i2: 1 },
    ],
    [
      { str: "fil2" },
      { str: "cmp2" },
      { str: "Verita~1.exe|VeritasAgent.exe" },
      { i4: 172544 },
      { str: agentVersion || "" },
      { str: "0" },
      { i2: 512 },
      { i2: 2 },
    ],
  ]);
  const property = table([
    [{ str: "ProductName" }, { str: "Veritas Agent" }],
    ...(productVersion ? [[{ str: "ProductVersion" }, { str: productVersion }]] : []),
  ]);

  const pool = Buffer.alloc(4 + strings.length * 4);
  strings.forEach((s, i) => {
    pool.writeUInt16LE(Buffer.byteLength(s, "latin1"), 4 + i * 4);
    pool.writeUInt16LE(1, 6 + i * 4);
  });
  const stringData = Buffer.from(strings.join(""), "latin1");

  return buildCfb([
    { name: msiTableStreamName("_StringPool"), data: pool },
    { name: msiTableStreamName("_StringData"), data: stringData },
    { name: msiTableStreamName("_Columns"), data: columns },
    { name: msiTableStreamName("File"), data: files },
    { name: msiTableStreamName("Property"), data: property },
  ]);
}
