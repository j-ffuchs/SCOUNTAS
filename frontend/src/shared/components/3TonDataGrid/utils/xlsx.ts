import { type GridExportData, type GridExportProvider } from '../types'

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const DOCUMENT_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAX_ROWS = 1_048_576
const MAX_COLUMNS = 16_384
const MAX_CELL_LENGTH = 32_767
const encoder = new TextEncoder()

function xmlText(value: string): string {
  // XML 1.0 cannot represent these characters, even through character references.
  for (const character of value) {
    const code = character.charCodeAt(0)
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 0xFFFE || code === 0xFFFF
      || (character.length === 1 && code >= 0xD800 && code <= 0xDFFF)) {
      throw new Error('Um texto contém caracteres que o formato Excel não permite. Revise os dados antes de exportar.')
    }
  }
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/\r/g, '&#13;')
}

function spreadsheetText(value: string, attribute = false): string {
  // SpreadsheetML decodes _xHHHH_ sequences. Escape their underscore so a
  // literal code/code name is not silently converted to another character.
  const escaped = value.replace(/_x[0-9a-f]{4}_/gi, (match) => '_x005F_' + match.slice(1)).replace(/\r/g, '_x000D_')
  // ST_Xstring also escapes CR and, in attributes, LF/tab to survive XML
  // whitespace normalization (MS-OE376, Part 4 section 3.18.96).
  return xmlText(attribute ? escaped.replace(/\n/g, '_x000A_').replace(/\t/g, '_x0009_') : escaped)
}

function cellText(value: string): string {
  if (value.length > MAX_CELL_LENGTH) {
    throw new Error('Uma célula excede o limite de 32.767 caracteres do Excel. O arquivo não foi gerado para evitar perda de dados.')
  }
  return spreadsheetText(value)
}

function sheetName(title: string): string {
  xmlText(title)
  const clean = title.replace(/[\\/*?:[\]]/g, ' ').replace(/^'+|'+$/g, '').trim()
  let name = ''
  for (const character of clean) {
    if (name.length + character.length > 31) break
    name += character
  }
  return name.trim().replace(/^'+|'+$/g, '') || 'Dados'
}

function columnName(index: number): string {
  let value = index + 1
  let name = ''
  while (value > 0) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name
    value = Math.floor((value - 1) / 26)
  }
  return name
}

function worksheet(data: GridExportData): string {
  const hasHeader = data.includeHeaders && data.columns.length > 0
  const count = data.rows.length + (hasHeader ? 1 : 0)
  if (count > MAX_ROWS || data.columns.length > MAX_COLUMNS) {
    throw new Error('O resultado excede o limite do Excel de 1.048.576 linhas ou 16.384 colunas. Refine a consulta antes de exportar.')
  }
  const lines: string[] = []
  const row = (values: readonly string[], index: number, header = false) => {
    const cells = values.map((text, column) =>
      `<c r="${columnName(column)}${index}" t="inlineStr" s="${header ? 1 : 0}"><is><t xml:space="preserve">${cellText(text)}</t></is></c>`)
    lines.push(`<row r="${index}">${cells.join('')}</row>`)
  }
  if (hasHeader) row(data.columns.map((column) => column.header), 1, true)
  data.rows.forEach((values, index) => {
    if (values.length !== data.columns.length) throw new Error('A quantidade de células não corresponde às colunas da exportação.')
    // All values are explicit strings. This preserves formatted text, leading zeros,
    // Oracle decimal precision, and literal formula-like text without executing it.
    row(values.map((cell) => cell.text), index + (hasHeader ? 2 : 1))
  })
  const range = count > 0 && data.columns.length > 0 ? `A1:${columnName(data.columns.length - 1)}${count}` : 'A1'
  return `${XML_HEADER}<worksheet xmlns="${MAIN_NS}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${lines.join('')}</sheetData>${hasHeader && count > 1 ? `<autoFilter ref="${range}"/>` : ''}</worksheet>`
}

const CRC_TABLE = Array.from({ length: 256 }, (_, initial) => {
  let value = initial
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xEDB88320 ^ value >>> 1 : value >>> 1
  return value >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ crc >>> 8
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function zipStored(parts: ReadonlyArray<readonly [string, string]>): ArrayBuffer {
  const entries = parts.map(([name, content]) => {
    const filename = encoder.encode(name), bytes = encoder.encode(content)
    return { filename, bytes, crc: crc32(bytes), offset: 0 }
  })
  const localSize = entries.reduce((sum, entry) => sum + 30 + entry.filename.length + entry.bytes.length, 0)
  const directorySize = entries.reduce((sum, entry) => sum + 46 + entry.filename.length, 0)
  const totalSize = localSize + directorySize + 22
  if (entries.length > 65535 || totalSize >= 0xFFFFFFFF) throw new Error('O arquivo excede o tamanho suportado pela exportação Excel no navegador.')
  const output = new Uint8Array(totalSize)
  const view = new DataView(output.buffer)
  const u16 = (offset: number, value: number) => { view.setUint16(offset, value, true) }
  const u32 = (offset: number, value: number) => { view.setUint32(offset, value, true) }
  let offset = 0
  for (const entry of entries) {
    entry.offset = offset
    u32(offset, 0x04034B50); u16(offset + 4, 20); u16(offset + 6, 0x0800)
    u16(offset + 8, 0); u16(offset + 10, 0); u16(offset + 12, 33)
    u32(offset + 14, entry.crc); u32(offset + 18, entry.bytes.length); u32(offset + 22, entry.bytes.length)
    u16(offset + 26, entry.filename.length); u16(offset + 28, 0)
    output.set(entry.filename, offset + 30); output.set(entry.bytes, offset + 30 + entry.filename.length)
    offset += 30 + entry.filename.length + entry.bytes.length
  }
  for (const entry of entries) {
    u32(offset, 0x02014B50); u16(offset + 4, 20); u16(offset + 6, 20); u16(offset + 8, 0x0800)
    u16(offset + 10, 0); u16(offset + 12, 0); u16(offset + 14, 33)
    u32(offset + 16, entry.crc); u32(offset + 20, entry.bytes.length); u32(offset + 24, entry.bytes.length)
    u16(offset + 28, entry.filename.length); u16(offset + 30, 0); u16(offset + 32, 0)
    u16(offset + 34, 0); u16(offset + 36, 0); u32(offset + 38, 0); u32(offset + 42, entry.offset)
    output.set(entry.filename, offset + 46)
    offset += 46 + entry.filename.length
  }
  u32(offset, 0x06054B50); u16(offset + 4, 0); u16(offset + 6, 0)
  u16(offset + 8, entries.length); u16(offset + 10, entries.length)
  u32(offset + 12, directorySize); u32(offset + 16, localSize); u16(offset + 20, 0)
  return output.buffer
}

/** OOXML workbook in a ZIP package (STORED). No macros, formulas or external links. */
export function buildXlsxArchive(data: GridExportData): ArrayBuffer {
  const sheet = worksheet(data)
  const name = spreadsheetText(sheetName(data.title), true)
  return zipStored([
    ['[Content_Types].xml', `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `${XML_HEADER}<Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${DOCUMENT_REL_NS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML_HEADER}<workbook xmlns="${MAIN_NS}" xmlns:r="${DOCUMENT_REL_NS}"><bookViews><workbookView/></bookViews><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML_HEADER}<Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${DOCUMENT_REL_NS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${DOCUMENT_REL_NS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/styles.xml', `${XML_HEADER}<styleSheet xmlns="${MAIN_NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ['docProps/core.xml', `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(data.title)}</dc:title><dc:creator>3Ton</dc:creator></cp:coreProperties>`],
  ])
}

export function toXlsx(data: GridExportData): Blob {
  return new Blob([buildXlsxArchive(data)], { type: XLSX_MIME_TYPE })
}

export const XLSX_EXPORT_PROVIDER: GridExportProvider = {
  id: 'xlsx', label: 'Excel (.xlsx)', extension: 'xlsx', mimeType: XLSX_MIME_TYPE, build: toXlsx,
}
