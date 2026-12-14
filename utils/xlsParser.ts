/**
 * Lightweight, offline client-side `.xls` workbook parser.
 * Supports:
 * 1. Genuine OLE2 / Compound File Binary (BIFF8) `.xls` multi-sheet workbooks.
 * 2. SpreadsheetML 2003 XML (`.xls` saved as XML).
 * 3. HTML table exports saved with a `.xls` extension.
 */

export interface ParsedWorkbookSheet {
  name: string;
  rows: string[][];
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

function isOle2(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < OLE2_MAGIC.length; i++) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false;
  }
  return true;
}

function excelSerialToIsoDate(serial: number, date1904 = false): string {
  // Excel's 1900 epoch has the well-known Lotus 1-2-3 leap-year bug (day 60 = Feb 29, 1900).
  const epochMs = date1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, 30);
  const days = Math.floor(serial);
  const date = new Date(epochMs + days * 86400000);
  if (Number.isNaN(date.getTime())) return String(serial);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isBuiltInDateFormat(fmtId: number): boolean {
  return (fmtId >= 14 && fmtId <= 22) || (fmtId >= 45 && fmtId <= 47);
}

function isCustomDateFormat(formatCode: string): boolean {
  const cleaned = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase();
  return /[ymd]/.test(cleaned) && !/#/.test(cleaned);
}

function decodeRkNumber(rk: number): number {
  const isDiv100 = (rk & 0x01) !== 0;
  const isInt = (rk & 0x02) !== 0;
  let value: number;
  if (isInt) {
    value = rk >> 2;
  } else {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, 0, true);
    view.setUint32(4, rk & 0xfffffffc, true);
    value = view.getFloat64(0, true);
  }
  return isDiv100 ? value / 100 : value;
}

function extractWorkbookStream(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorShift = view.getUint16(30, true);
  const miniSectorShift = view.getUint16(32, true);
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;

  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true);
  const firstMiniFatSector = view.getUint32(60, true);
  const firstDifatSector = view.getUint32(68, true);
  const numDifatSectors = view.getUint32(72, true);

  const sectorOffset = (secId: number) => (secId + 1) * sectorSize;

  // Collect FAT sector IDs from header DIFAT (109 entries at offset 76) + DIFAT chain
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const secId = view.getUint32(76 + i * 4, true);
    if (secId === FREESECT || secId === ENDOFCHAIN) break;
    fatSectors.push(secId);
  }

  let difatSec = firstDifatSector;
  let difatCount = 0;
  const entriesPerSector = sectorSize / 4;
  while (
    difatSec !== ENDOFCHAIN &&
    difatSec !== FREESECT &&
    difatCount < numDifatSectors &&
    difatCount < 1000
  ) {
    const off = sectorOffset(difatSec);
    if (off + sectorSize > bytes.length) break;
    for (let i = 0; i < entriesPerSector - 1; i++) {
      const secId = view.getUint32(off + i * 4, true);
      if (secId === FREESECT || secId === ENDOFCHAIN) break;
      fatSectors.push(secId);
    }
    difatSec = view.getUint32(off + (entriesPerSector - 1) * 4, true);
    difatCount++;
  }

  // Build FAT table
  const fat: number[] = [];
  for (const secId of fatSectors) {
    const off = sectorOffset(secId);
    if (off + sectorSize > bytes.length) continue;
    for (let i = 0; i < entriesPerSector; i++) {
      fat.push(view.getUint32(off + i * 4, true));
    }
  }

  const readChain = (startSector: number, maxBytes?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let current = startSector;
    let total = 0;
    const visited = new Set<number>();
    while (
      current !== ENDOFCHAIN &&
      current !== FREESECT &&
      current < fat.length &&
      !visited.has(current)
    ) {
      visited.add(current);
      const off = sectorOffset(current);
      if (off + sectorSize > bytes.length) break;
      chunks.push(bytes.subarray(off, off + sectorSize));
      total += sectorSize;
      if (maxBytes !== undefined && total >= maxBytes) break;
      current = fat[current];
    }
    const out = new Uint8Array(maxBytes !== undefined ? Math.min(total, maxBytes) : total);
    let pos = 0;
    for (const chunk of chunks) {
      const len = Math.min(chunk.length, out.length - pos);
      if (len <= 0) break;
      out.set(chunk.subarray(0, len), pos);
      pos += len;
    }
    return out;
  };

  // Read directory entries (128 bytes each)
  const dirBytes = readChain(firstDirSector);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);

  let rootStartSector = ENDOFCHAIN;
  let rootSize = 0;
  let wbStartSector = ENDOFCHAIN;
  let wbSize = 0;

  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirView.getUint16(off + 64, true);
    const objType = dirBytes[off + 66];
    if (objType === 0 || nameLen < 2 || nameLen > 64) continue;

    let name = '';
    for (let i = 0; i < nameLen - 2; i += 2) {
      name += String.fromCharCode(dirView.getUint16(off + i, true));
    }

    const startSec = dirView.getUint32(off + 116, true);
    const size = dirView.getUint32(off + 120, true);

    if (objType === 5) {
      rootStartSector = startSec;
      rootSize = size;
    } else if (
      objType === 2 &&
      (name.toLowerCase() === 'workbook' || name.toLowerCase() === 'book')
    ) {
      wbStartSector = startSec;
      wbSize = size;
    }
  }

  if (wbStartSector === ENDOFCHAIN || wbSize === 0) return null;

  if (wbSize < miniStreamCutoff && rootStartSector !== ENDOFCHAIN) {
    const miniStream = readChain(rootStartSector, rootSize);
    const miniFatBytes = readChain(firstMiniFatSector);
    const miniFatView = new DataView(
      miniFatBytes.buffer,
      miniFatBytes.byteOffset,
      miniFatBytes.byteLength
    );
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) {
      miniFat.push(miniFatView.getUint32(i, true));
    }
    const out = new Uint8Array(wbSize);
    let current = wbStartSector;
    let pos = 0;
    const visited = new Set<number>();
    while (
      current !== ENDOFCHAIN &&
      current !== FREESECT &&
      current < miniFat.length &&
      pos < wbSize &&
      !visited.has(current)
    ) {
      visited.add(current);
      const off = current * miniSectorSize;
      const len = Math.min(miniSectorSize, wbSize - pos, miniStream.length - off);
      if (len <= 0) break;
      out.set(miniStream.subarray(off, off + len), pos);
      pos += len;
      current = miniFat[current];
    }
    return out;
  }

  return readChain(wbStartSector, wbSize);
}

interface BiffRecord {
  id: number;
  offset: number;
  data: Uint8Array;
}

function readBiffRecords(stream: Uint8Array): BiffRecord[] {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const records: BiffRecord[] = [];
  let pos = 0;
  while (pos + 4 <= stream.length) {
    const id = view.getUint16(pos, true);
    const len = view.getUint16(pos + 2, true);
    if (pos + 4 + len > stream.length) break;
    records.push({
      id,
      offset: pos,
      data: stream.subarray(pos + 4, pos + 4 + len),
    });
    pos += 4 + len;
  }
  return records;
}

function readBiffUnicodeString(
  data: Uint8Array,
  offset: number,
  charCount: number,
  is16Bit: boolean
): { text: string; nextOffset: number } {
  let text = '';
  let pos = offset;
  if (is16Bit) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < charCount && pos + 2 <= data.length; i++) {
      text += String.fromCharCode(view.getUint16(pos, true));
      pos += 2;
    }
  } else {
    for (let i = 0; i < charCount && pos < data.length; i++) {
      text += String.fromCharCode(data[pos]);
      pos++;
    }
  }
  return { text, nextOffset: pos };
}

function parseSstRecords(sstChunks: Uint8Array[]): string[] {
  if (sstChunks.length === 0) return [];
  const first = sstChunks[0];
  if (first.length < 8) return [];
  const firstView = new DataView(first.buffer, first.byteOffset, first.byteLength);
  const uniqueCount = firstView.getUint32(4, true);

  const strings: string[] = [];
  let chunkIdx = 0;
  let pos = 8;

  const ensureBytes = (n: number): boolean => {
    while (chunkIdx < sstChunks.length && pos >= sstChunks[chunkIdx].length) {
      chunkIdx++;
      pos = 0;
    }
    return chunkIdx < sstChunks.length && pos + n <= sstChunks[chunkIdx].length;
  };

  const readUint8 = (): number => {
    while (chunkIdx < sstChunks.length && pos >= sstChunks[chunkIdx].length) {
      chunkIdx++;
      pos = 0;
    }
    if (chunkIdx >= sstChunks.length) return 0;
    return sstChunks[chunkIdx][pos++];
  };

  const readUint16 = (): number => {
    const lo = readUint8();
    const hi = readUint8();
    return lo | (hi << 8);
  };

  const readUint32 = (): number => {
    const b0 = readUint8();
    const b1 = readUint8();
    const b2 = readUint8();
    const b3 = readUint8();
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  };

  const skipBytes = (count: number) => {
    let rem = count;
    while (rem > 0 && chunkIdx < sstChunks.length) {
      const avail = sstChunks[chunkIdx].length - pos;
      if (avail <= rem) {
        rem -= avail;
        chunkIdx++;
        pos = 0;
      } else {
        pos += rem;
        rem = 0;
      }
    }
  };

  for (let s = 0; s < uniqueCount && chunkIdx < sstChunks.length; s++) {
    if (!ensureBytes(3)) break;
    const charCount = readUint16();
    let flags = readUint8();
    let is16Bit = (flags & 0x01) !== 0;
    const hasExt = (flags & 0x04) !== 0;
    const hasRich = (flags & 0x08) !== 0;

    const richRuns = hasRich ? readUint16() : 0;
    const extSize = hasExt ? readUint32() : 0;

    let text = '';
    let charsRemaining = charCount;
    while (charsRemaining > 0 && chunkIdx < sstChunks.length) {
      if (pos >= sstChunks[chunkIdx].length) {
        chunkIdx++;
        pos = 0;
        if (chunkIdx >= sstChunks.length) break;
        // CONTINUE record starts with a 1-byte compression flag for split strings
        flags = sstChunks[chunkIdx][pos++];
        is16Bit = (flags & 0x01) !== 0;
      }
      const bytesPerChar = is16Bit ? 2 : 1;
      const availChars = Math.floor((sstChunks[chunkIdx].length - pos) / bytesPerChar);
      const take = Math.min(charsRemaining, availChars);
      if (take <= 0) {
        chunkIdx++;
        pos = 0;
        continue;
      }
      const res = readBiffUnicodeString(sstChunks[chunkIdx], pos, take, is16Bit);
      text += res.text;
      pos = res.nextOffset;
      charsRemaining -= take;
    }

    if (richRuns > 0) skipBytes(richRuns * 4);
    if (extSize > 0) skipBytes(extSize);
    strings.push(text);
  }

  return strings;
}

function parseBiff8Workbook(stream: Uint8Array): ParsedWorkbookSheet[] {
  const records = readBiffRecords(stream);
  const sheetsMeta: { name: string; bofOffset: number }[] = [];
  const sstChunks: Uint8Array[] = [];
  const customFormats = new Map<number, string>();
  const xfFormatIds: number[] = [];
  let date1904 = false;

  // Global workbook stream ends at first EOF (0x000A)
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.id === 0x000a) break;

    if (rec.id === 0x0022 && rec.data.length >= 2) {
      const v = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      date1904 = v.getUint16(0, true) === 1;
    } else if (rec.id === 0x041e && rec.data.length >= 5) {
      // FORMAT
      const v = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      const fmtId = v.getUint16(0, true);
      const cch = v.getUint16(2, true);
      const is16Bit = (rec.data[4] & 0x01) !== 0;
      const { text } = readBiffUnicodeString(rec.data, 5, cch, is16Bit);
      customFormats.set(fmtId, text);
    } else if (rec.id === 0x00e0 && rec.data.length >= 4) {
      // XF
      const v = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      xfFormatIds.push(v.getUint16(2, true));
    } else if (rec.id === 0x0085 && rec.data.length >= 8) {
      // BOUNDSHEET
      const v = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      const bofOffset = v.getUint32(0, true);
      const cch = rec.data[6];
      const flags = rec.data[7];
      const is16Bit = (flags & 0x01) !== 0;
      const { text } = readBiffUnicodeString(rec.data, 8, cch, is16Bit);
      sheetsMeta.push({ name: text || `Sheet ${sheetsMeta.length + 1}`, bofOffset });
    } else if (rec.id === 0x00fc) {
      // SST + following CONTINUE (0x003C) records
      sstChunks.push(rec.data);
      while (i + 1 < records.length && records[i + 1].id === 0x003c) {
        i++;
        sstChunks.push(records[i].data);
      }
    }
  }

  const sst = parseSstRecords(sstChunks);

  const isDateXf = (xfIndex: number): boolean => {
    const fmtId = xfFormatIds[xfIndex];
    if (fmtId === undefined) return false;
    if (isBuiltInDateFormat(fmtId)) return true;
    const custom = customFormats.get(fmtId);
    return custom ? isCustomDateFormat(custom) : false;
  };

  const formatNumeric = (num: number, xfIndex: number): string => {
    if (isDateXf(xfIndex)) {
      return excelSerialToIsoDate(num, date1904);
    }
    return Number.isFinite(num) ? String(num) : '';
  };

  const recordByOffset = new Map<number, number>();
  records.forEach((r, idx) => recordByOffset.set(r.offset, idx));

  const parsedSheets: ParsedWorkbookSheet[] = [];

  for (const meta of sheetsMeta) {
    const startIdx = recordByOffset.get(meta.bofOffset);
    if (startIdx === undefined) continue;

    const cellMap = new Map<number, Map<number, string>>();
    let maxRow = -1;
    let maxCol = -1;

    const setCell = (row: number, col: number, value: string) => {
      let rowMap = cellMap.get(row);
      if (!rowMap) {
        rowMap = new Map<number, string>();
        cellMap.set(row, rowMap);
      }
      rowMap.set(col, value);
      if (row > maxRow) maxRow = row;
      if (col > maxCol) maxCol = col;
    };

    let pendingFormulaCell: { row: number; col: number } | null = null;

    for (let i = startIdx + 1; i < records.length; i++) {
      const rec = records[i];
      if (rec.id === 0x000a) break; // EOF for this sheet

      const v = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);

      if (rec.id === 0x00fd && rec.data.length >= 10) {
        // LABELSST
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const sstIdx = v.getUint32(6, true);
        setCell(row, col, sst[sstIdx] ?? '');
      } else if (rec.id === 0x0204 && rec.data.length >= 9) {
        // LABEL
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const cch = v.getUint16(6, true);
        const is16Bit = (rec.data[8] & 0x01) !== 0;
        const { text } = readBiffUnicodeString(rec.data, 9, cch, is16Bit);
        setCell(row, col, text);
      } else if (rec.id === 0x0203 && rec.data.length >= 14) {
        // NUMBER
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const xf = v.getUint16(4, true);
        const num = v.getFloat64(6, true);
        setCell(row, col, formatNumeric(num, xf));
      } else if (rec.id === 0x027e && rec.data.length >= 10) {
        // RK
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const xf = v.getUint16(4, true);
        const num = decodeRkNumber(v.getUint32(6, true));
        setCell(row, col, formatNumeric(num, xf));
      } else if (rec.id === 0x00bd && rec.data.length >= 10) {
        // MULRK
        const row = v.getUint16(0, true);
        const firstCol = v.getUint16(2, true);
        const lastCol = v.getUint16(rec.data.length - 2, true);
        for (let c = firstCol; c <= lastCol; c++) {
          const entryOff = 4 + (c - firstCol) * 6;
          if (entryOff + 6 > rec.data.length - 2) break;
          const xf = v.getUint16(entryOff, true);
          const num = decodeRkNumber(v.getUint32(entryOff + 2, true));
          setCell(row, c, formatNumeric(num, xf));
        }
      } else if (rec.id === 0x0205 && rec.data.length >= 8) {
        // BOOLERR
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const val = rec.data[6];
        const isErr = rec.data[7];
        if (!isErr) {
          setCell(row, col, val ? 'TRUE' : 'FALSE');
        }
      } else if (rec.id === 0x0006 && rec.data.length >= 14) {
        // FORMULA (cached result)
        const row = v.getUint16(0, true);
        const col = v.getUint16(2, true);
        const xf = v.getUint16(4, true);
        if (rec.data[12] === 0xff && rec.data[13] === 0xff) {
          const kind = rec.data[6];
          if (kind === 0) {
            pendingFormulaCell = { row, col };
          } else if (kind === 1) {
            setCell(row, col, rec.data[8] ? 'TRUE' : 'FALSE');
          }
        } else {
          const num = v.getFloat64(6, true);
          setCell(row, col, formatNumeric(num, xf));
        }
      } else if (rec.id === 0x0207 && pendingFormulaCell && rec.data.length >= 3) {
        // STRING (result of preceding FORMULA)
        const cch = v.getUint16(0, true);
        const is16Bit = (rec.data[2] & 0x01) !== 0;
        const { text } = readBiffUnicodeString(rec.data, 3, cch, is16Bit);
        setCell(pendingFormulaCell.row, pendingFormulaCell.col, text);
        pendingFormulaCell = null;
      } else {
        pendingFormulaCell = null;
      }
    }

    const rows: string[][] = [];
    for (let r = 0; r <= maxRow; r++) {
      const rowMap = cellMap.get(r);
      const rowArr: string[] = [];
      for (let c = 0; c <= maxCol; c++) {
        rowArr.push(rowMap?.get(c) ?? '');
      }
      if (rowArr.some(cell => cell.trim() !== '')) {
        rows.push(rowArr);
      }
    }

    parsedSheets.push({ name: meta.name, rows });
  }

  return parsedSheets;
}

function parseHtmlOrXmlXls(text: string): ParsedWorkbookSheet[] {
  if (typeof DOMParser === 'undefined') return [];

  // SpreadsheetML 2003 XML
  if (/<Workbook[\s>]/i.test(text) && /<Worksheet[\s>]/i.test(text)) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'application/xml');
    const worksheets = Array.from(doc.getElementsByTagName('Worksheet'));
    const sheets: ParsedWorkbookSheet[] = [];
    worksheets.forEach((ws, idx) => {
      const name = ws.getAttribute('ss:Name') || ws.getAttribute('Name') || `Sheet ${idx + 1}`;
      const rows: string[][] = [];
      const rowNodes = Array.from(ws.getElementsByTagName('Row'));
      for (const rowNode of rowNodes) {
        const cells = Array.from(rowNode.getElementsByTagName('Cell'));
        const rowArr: string[] = [];
        for (const cell of cells) {
          const idxAttr = cell.getAttribute('ss:Index') || cell.getAttribute('Index');
          if (idxAttr) {
            const target = parseInt(idxAttr, 10) - 1;
            while (rowArr.length < target) rowArr.push('');
          }
          const dataNode = cell.getElementsByTagName('Data')[0];
          rowArr.push((dataNode?.textContent ?? cell.textContent ?? '').trim());
        }
        if (rowArr.some(c => c !== '')) rows.push(rowArr);
      }
      sheets.push({ name, rows });
    });
    if (sheets.length > 0) return sheets;
  }

  // HTML table saved as .xls
  if (/<table[\s>]/i.test(text)) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    return tables.map((table, idx) => {
      const rows: string[][] = [];
      table.querySelectorAll('tr').forEach(tr => {
        const cells = Array.from(tr.querySelectorAll('th, td')).map(td =>
          (td.textContent ?? '').trim()
        );
        if (cells.some(c => c !== '')) rows.push(cells);
      });
      return { name: `Table ${idx + 1}`, rows };
    });
  }

  return [];
}

/**
 * Decodes a legacy `.xls` ArrayBuffer into workbook sheets.
 */
export function parseXlsWorkbook(buffer: ArrayBuffer): ParsedWorkbookSheet[] {
  const bytes = new Uint8Array(buffer);

  if (isOle2(bytes)) {
    const wbStream = extractWorkbookStream(bytes);
    if (!wbStream) {
      throw new Error('Could not locate a valid Workbook stream inside this .xls file.');
    }
    const sheets = parseBiff8Workbook(wbStream);
    if (sheets.length === 0) {
      throw new Error('No readable worksheets were found in this .xls workbook.');
    }
    return sheets;
  }

  // Fallback: check for SpreadsheetML XML or HTML table saved with .xls extension
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const fallbackSheets = parseHtmlOrXmlXls(text);
  if (fallbackSheets.length > 0) {
    return fallbackSheets;
  }

  throw new Error(
    'Unrecognized .xls file format. Please verify the file is a valid Excel 97-2003 (.xls) workbook or save it as .xlsx.'
  );
}
