import zlib from 'node:zlib';
import { formatTime24To12, isValidTime24, type ScheduleRow } from './pdfSchedule.ts';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_LOOKUP = new Map<string, number>();
MONTH_NAMES.forEach((name, idx) => {
  MONTH_LOOKUP.set(name.toLowerCase(), idx + 1);
  MONTH_LOOKUP.set(name.slice(0, 3).toLowerCase(), idx + 1);
});
MONTH_LOOKUP.set('sept', 9);

const MAX_DAYS_BY_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isValidMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1) return false;
  return day <= MAX_DAYS_BY_MONTH[month - 1];
}

export function formatMonthDay(month: number, day: number): string {
  const mName = MONTH_NAMES[month - 1] || `Month ${month}`;
  return `${String(day).padStart(2, '0')} ${mName}`;
}

export function csvCellSafe(value: string): string {
  const str = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function serializeScheduleCsv(rows: ReadonlyArray<ScheduleRow>): string {
  const header = 'Date,Fajr,Asr,Isha';
  const lines = rows.map((row) => {
    const dateLabel = formatMonthDay(row.month, row.day);
    const fajr = row.fajr ? formatTime24To12(row.fajr) : '—';
    const asr = row.asr ? formatTime24To12(row.asr) : '—';
    const isha = row.isha ? formatTime24To12(row.isha) : '—';
    return [dateLabel, fajr, asr, isha].map(csvCellSafe).join(',');
  });
  return [header, ...lines].join('\r\n');
}

function parseDateToken(raw: string): { month: number; day: number } | null {
  const trimmed = raw.trim().replace(/^'+/, '');
  if (!trimmed) return null;

  // "01 January" or "1 Jan" or "01-Jan"
  const dm = /^(\d{1,2})[\s\-/]+([A-Za-z]+)(?:[\s\-/]+\d{2,4})?$/.exec(trimmed);
  if (dm) {
    const day = Number(dm[1]);
    const month = MONTH_LOOKUP.get(dm[2].toLowerCase());
    if (month && isValidMonthDay(month, day)) return { month, day };
  }

  // "January 01" or "Jan 1"
  const md = /^([A-Za-z]+)[\s\-/]+(\d{1,2})(?:,?\s*\d{2,4})?$/.exec(trimmed);
  if (md) {
    const month = MONTH_LOOKUP.get(md[1].toLowerCase());
    const day = Number(md[2]);
    if (month && isValidMonthDay(month, day)) return { month, day };
  }

  // ISO "YYYY-MM-DD"
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (iso) {
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (isValidMonthDay(month, day)) return { month, day };
  }

  // Numeric "DD/MM" or "MM-DD" (assume DD/MM if first > 12, else MM/DD only when second > 12)
  const num = /^(\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    if (a > 12 && isValidMonthDay(b, a)) return { month: b, day: a };
    if (b > 12 && isValidMonthDay(a, b)) return { month: a, day: b };
    if (isValidMonthDay(a, b)) return { month: a, day: b };
  }

  // Excel serial date (e.g., 45658)
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const serial = Math.floor(Number(trimmed));
    if (serial > 20000 && serial < 90000) {
      const epoch = Date.UTC(1899, 11, 30);
      const dt = new Date(epoch + serial * 86_400_000);
      const month = dt.getUTCMonth() + 1;
      const day = dt.getUTCDate();
      if (isValidMonthDay(month, day)) return { month, day };
    }
  }

  return null;
}

export function parseTimeToken(raw: string): string | null | undefined {
  const cleaned = raw.trim().replace(/^'+/, '');
  if (
    !cleaned ||
    cleaned === '—' ||
    cleaned === '–' ||
    cleaned === '-' ||
    cleaned === '--' ||
    cleaned.toLowerCase() === 'n/a' ||
    cleaned.toLowerCase() === 'null'
  ) {
    return null;
  }

  // 24-hour "HH:MM"
  const m24 = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(cleaned);
  if (m24) {
    const hh = String(Number(m24[1])).padStart(2, '0');
    const mm = m24[2];
    const candidate = `${hh}:${mm}`;
    return isValidTime24(candidate) ? candidate : undefined;
  }

  // 12-hour "6:40 AM" / "4:45 PM"
  const m12 = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]\.?M\.?)$/i.exec(cleaned);
  if (m12) {
    let h = Number(m12[1]);
    const mm = Number(m12[2]);
    if (h < 1 || h > 12 || mm < 0 || mm > 59) return undefined;
    const isPm = m12[3].toUpperCase().startsWith('P');
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    const candidate = `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    return isValidTime24(candidate) ? candidate : undefined;
  }

  // Excel fractional day time (0 <= x < 1)
  if (/^0?\.\d+$/.test(cleaned)) {
    const frac = Number(cleaned);
    if (frac >= 0 && frac < 1) {
      const totalMins = Math.round(frac * 1440) % 1440;
      const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
      const mm = String(totalMins % 60).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }

  return undefined;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

export interface ParsedScheduleResult {
  rows: Array<{ month: number; day: number; fajr: string | null; asr: string | null; isha: string | null }>;
  errors: string[];
}

export function parseScheduleGrid(grid: string[][]): ParsedScheduleResult {
  const rows: ParsedScheduleResult['rows'] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  if (grid.length === 0) {
    return { rows: [], errors: ['The uploaded file is empty.'] };
  }

  let startRow = 0;
  const firstRow = grid[0].map((c) => c.trim().toLowerCase());
  const hasMonthDayCols =
    firstRow.includes('month') && firstRow.includes('day');
  const looksLikeHeader =
    firstRow.some((c) => c.includes('date') || c.includes('fajr') || c.includes('asr') || c.includes('isha') || c === 'month');

  let colDate = 0;
  let colMonth = -1;
  let colDay = -1;
  let colFajr = 1;
  let colAsr = 2;
  let colIsha = 3;

  if (looksLikeHeader) {
    startRow = 1;
    if (hasMonthDayCols) {
      colMonth = firstRow.findIndex((c) => c === 'month');
      colDay = firstRow.findIndex((c) => c === 'day');
      colFajr = firstRow.findIndex((c) => c.includes('fajr'));
      colAsr = firstRow.findIndex((c) => c.includes('asr'));
      colIsha = firstRow.findIndex((c) => c.includes('isha'));
    } else {
      const idxDate = firstRow.findIndex((c) => c.includes('date'));
      const idxFajr = firstRow.findIndex((c) => c.includes('fajr'));
      const idxAsr = firstRow.findIndex((c) => c.includes('asr'));
      const idxIsha = firstRow.findIndex((c) => c.includes('isha'));
      if (idxDate >= 0) colDate = idxDate;
      if (idxFajr >= 0) colFajr = idxFajr;
      if (idxAsr >= 0) colAsr = idxAsr;
      if (idxIsha >= 0) colIsha = idxIsha;
    }
  }

  for (let i = startRow; i < grid.length; i++) {
    const rawCells = grid[i];
    if (!rawCells || rawCells.every((c) => !String(c || '').trim())) continue;
    const rowNum = i + 1;

    let dateVal: { month: number; day: number } | null = null;
    if (hasMonthDayCols && colMonth >= 0 && colDay >= 0) {
      const mRaw = String(rawCells[colMonth] || '').trim();
      const dRaw = String(rawCells[colDay] || '').trim();
      const mNum = /^\d+$/.test(mRaw) ? Number(mRaw) : MONTH_LOOKUP.get(mRaw.toLowerCase()) || 0;
      const dNum = Number(dRaw);
      if (isValidMonthDay(mNum, dNum)) {
        dateVal = { month: mNum, day: dNum };
      }
    } else {
      dateVal = parseDateToken(String(rawCells[colDate] || ''));
    }

    if (!dateVal) {
      errors.push(`Row ${rowNum}: Invalid date "${String(rawCells[colDate] || '').trim()}"`);
      continue;
    }

    const key = `${dateVal.month}-${dateVal.day}`;
    if (seen.has(key)) {
      errors.push(`Row ${rowNum}: Duplicate date ${formatMonthDay(dateVal.month, dateVal.day)}`);
      continue;
    }
    seen.add(key);

    const fajr = colFajr >= 0 ? parseTimeToken(String(rawCells[colFajr] ?? '')) : null;
    const asr = colAsr >= 0 ? parseTimeToken(String(rawCells[colAsr] ?? '')) : null;
    const isha = colIsha >= 0 ? parseTimeToken(String(rawCells[colIsha] ?? '')) : null;

    if (fajr === undefined) {
      errors.push(`Row ${rowNum} (${formatMonthDay(dateVal.month, dateVal.day)}): Invalid Fajr time "${String(rawCells[colFajr] || '')}"`);
      continue;
    }
    if (asr === undefined) {
      errors.push(`Row ${rowNum} (${formatMonthDay(dateVal.month, dateVal.day)}): Invalid Asr time "${String(rawCells[colAsr] || '')}"`);
      continue;
    }
    if (isha === undefined) {
      errors.push(`Row ${rowNum} (${formatMonthDay(dateVal.month, dateVal.day)}): Invalid Isha time "${String(rawCells[colIsha] || '')}"`);
      continue;
    }

    if (!fajr && !asr && !isha) {
      errors.push(`Row ${rowNum} (${formatMonthDay(dateVal.month, dateVal.day)}): At least one prayer time (Fajr, Asr, or Isha) is required.`);
      continue;
    }

    rows.push({
      month: dateVal.month,
      day: dateVal.day,
      fajr,
      asr,
      isha,
    });
  }

  rows.sort((a, b) => a.month * 100 + a.day - (b.month * 100 + b.day));
  if (rows.length === 0 && errors.length === 0) {
    errors.push('No valid schedule rows found.');
  }
  return { rows, errors };
}

export function parseScheduleCsv(csvText: string): ParsedScheduleResult {
  const normalized = csvText.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);
  const grid = lines.filter((l) => l.trim().length > 0).map(splitCsvLine);
  return parseScheduleGrid(grid);
}

// ---------------------------------------------------------------------------
// Minimal Zero-Dependency OOXML (.xlsx) ZIP Reader / Writer
// ---------------------------------------------------------------------------

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function xmlEscape(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function createZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.from(file.content, 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function colLetter(idx: number): string {
  return String.fromCharCode(65 + idx);
}

export function buildScheduleXlsxBuffer(rows: ReadonlyArray<ScheduleRow>): Buffer {
  const sheetRows: string[][] = [
    ['Date', 'Fajr', 'Asr', 'Isha'],
    ...rows.map((r) => [
      formatMonthDay(r.month, r.day),
      r.fajr ? formatTime24To12(r.fajr) : '—',
      r.asr ? formatTime24To12(r.asr) : '—',
      r.isha ? formatTime24To12(r.isha) : '—',
    ]),
  ];

  const rowsXml = sheetRows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`;
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${xmlEscape(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="18" customWidth="1"/>
    <col min="2" max="4" width="14" customWidth="1"/>
  </cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1746B5"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Annual Namaz Schedule" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return createZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml },
  ]);
}

function readZipEntries(buffer: Buffer): Map<string, string> {
  const entries = new Map<string, string>();
  const MAX_DECOMPRESSED = 2 * 1024 * 1024; // 2MB per XML safety cap

  // Locate EOCD signature from end
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65558); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid XLSX archive (missing central directory).');
  }

  const cdCount = buffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < cdCount && cdOffset + 46 <= buffer.length; i++) {
    if (buffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cdOffset + 10);
    const compSize = buffer.readUInt32LE(cdOffset + 20);
    const uncompSize = buffer.readUInt32LE(cdOffset + 24);
    const nameLen = buffer.readUInt16LE(cdOffset + 28);
    const extraLen = buffer.readUInt16LE(cdOffset + 30);
    const commentLen = buffer.readUInt16LE(cdOffset + 32);
    const localOffset = buffer.readUInt32LE(cdOffset + 42);
    const name = buffer.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (
      name !== 'xl/sharedStrings.xml' &&
      name !== 'xl/worksheets/sheet1.xml' &&
      !/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)
    ) {
      continue;
    }
    if (uncompSize > MAX_DECOMPRESSED) {
      throw new Error('XLSX sheet exceeds safe size limit.');
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      continue;
    }
    const lNameLen = buffer.readUInt16LE(localOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compBuf = buffer.subarray(dataStart, dataStart + compSize);

    let outBuf: Buffer;
    if (method === 0) {
      outBuf = compBuf;
    } else if (method === 8) {
      outBuf = zlib.inflateRawSync(compBuf, { maxOutputLength: MAX_DECOMPRESSED });
    } else {
      throw new Error(`Unsupported ZIP compression method: ${method}`);
    }
    entries.set(name, outBuf.toString('utf8'));
  }

  return entries;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export function parseScheduleXlsxBuffer(buffer: Buffer): ParsedScheduleResult {
  try {
    const entries = readZipEntries(buffer);
    const sharedStringsXml = entries.get('xl/sharedStrings.xml') || '';
    const sharedStrings: string[] = [];
    if (sharedStringsXml) {
      const siMatches = sharedStringsXml.matchAll(/<si[\s\S]*?<\/si>/g);
      for (const m of siMatches) {
        const textParts = [...m[0].matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) =>
          xmlUnescape(t[1]),
        );
        sharedStrings.push(textParts.join(''));
      }
    }

    const sheetXml =
      entries.get('xl/worksheets/sheet1.xml') ||
      [...entries.entries()].find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1] ||
      '';
    if (!sheetXml) {
      return { rows: [], errors: ['No worksheet found in XLSX file.'] };
    }

    const grid: string[][] = [];
    const rowMatches = sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g);
    for (const rMatch of rowMatches) {
      const rowCells: string[] = [];
      const cellMatches = rMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g);
      for (const cMatch of cellMatches) {
        const attrs = cMatch[1] || cMatch[3] || '';
        const body = cMatch[2] || '';
        const refMatch = /r="([A-Z]+\d+)"/i.exec(attrs);
        const typeMatch = /t="([^"]+)"/i.exec(attrs);
        const cIdx = refMatch ? colRefToIndex(refMatch[1]) : rowCells.length;
        const cType = typeMatch ? typeMatch[1] : '';

        let val = '';
        if (cType === 's') {
          const vMatch = /<v>(\d+)<\/v>/.exec(body);
          if (vMatch) val = sharedStrings[Number(vMatch[1])] ?? '';
        } else if (cType === 'inlineStr') {
          val = [...body.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g)]
            .map((t) => xmlUnescape(t[1]))
            .join('');
        } else if (cType === 'str') {
          const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vMatch) val = xmlUnescape(vMatch[1]);
        } else {
          const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vMatch) val = xmlUnescape(vMatch[1]);
        }
        rowCells[cIdx] = val;
      }
      grid.push(rowCells);
    }

    return parseScheduleGrid(grid);
  } catch (err) {
    return {
      rows: [],
      errors: [(err as Error).message || 'Unable to parse XLSX file.'],
    };
  }
}
