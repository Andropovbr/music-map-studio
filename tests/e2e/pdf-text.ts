import { inflateSync } from 'node:zlib'

function readPdfObjects(pdf: Buffer) {
  const raw = pdf.toString('latin1')
  const objects = new Map<string, string>()
  for (const match of raw.matchAll(/(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g)) {
    objects.set(match[1]!, match[2]!)
  }
  return objects
}

function readStream(body: string): string {
  const match = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/)
  if (!match) return ''
  const bytes = Buffer.from(match[1]!, 'latin1')
  try {
    return inflateSync(bytes).toString('latin1')
  } catch {
    return match[1]!
  }
}

function parseToUnicodeMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>()
  for (const block of cmap.matchAll(/beginbfchar\s*([\s\S]*?)\s*endbfchar/g)) {
    for (const entry of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const code = Number.parseInt(entry[1]!, 16)
      const chars = entry[2]!.match(/.{4}/g)?.map(hex => String.fromCharCode(Number.parseInt(hex, 16))).join('') ?? ''
      map.set(code, chars)
    }
  }
  for (const block of cmap.matchAll(/beginbfrange\s*([\s\S]*?)\s*endbfrange/g)) {
    for (const entry of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const start = Number.parseInt(entry[1]!, 16)
      const end = Number.parseInt(entry[2]!, 16)
      let target = Number.parseInt(entry[3]!, 16)
      for (let code = start; code <= end; code++, target++) {
        map.set(code, String.fromCharCode(target))
      }
    }
  }
  return map
}

// Skia emits text positions in the content streams of Chromium's printed PDFs.
export function extractPdfTextRuns(pdf: Buffer) {
  type TextRun = { text: string; x?: number; y?: number }
  const objects = readPdfObjects(pdf)
  const cmaps = new Map<string, Map<number, string>>()
  for (const [id, body] of objects) {
    const ref = body.match(/\/ToUnicode\s+(\d+)\s+0\s+R/)
    if (ref) cmaps.set(id, parseToUnicodeMap(readStream(objects.get(ref[1]!) ?? '')))
  }

  const pages: TextRun[][] = []
  for (const body of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(body)) continue
    const fontSection = body.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? ''
    const pageFonts = new Map<string, Map<number, string>>()
    for (const fontRef of fontSection.matchAll(/\/(\S+)\s+(\d+)\s+0\s+R/g)) {
      const map = cmaps.get(fontRef[2]!)
      if (map) pageFonts.set(fontRef[1]!, map)
    }
    const contentRef = body.match(/\/Contents\s+(\d+)\s+0\s+R/)?.[1]
    const content = contentRef ? readStream(objects.get(contentRef) ?? '') : ''
    const runs: TextRun[] = []
    let activeMap = new Map<number, string>()
    for (const block of content.matchAll(/\bBT\s+([\s\S]*?)\bET\b/g)) {
      const commands = block[1]!
      const position = commands.match(/(?:-?[\d.]+\s+){4}(-?[\d.]+)\s+(-?[\d.]+)\s+Tm\b/)
      let text = ''
      for (const token of commands.matchAll(/\/(\S+)\s+[\d.]+\s+Tf|\[([\s\S]*?)\]\s*TJ|<([0-9A-Fa-f]+)>\s*Tj/g)) {
        if (token[1]) {
          activeMap = pageFonts.get(token[1]) ?? activeMap
        } else {
          const hexSource = token[2] ?? `<${token[3]}>`
          for (const hex of hexSource.matchAll(/<([0-9A-Fa-f]+)>/g)) {
            for (const glyph of hex[1]!.match(/.{4}/g) ?? []) {
              text += activeMap.get(Number.parseInt(glyph, 16)) ?? ''
            }
          }
        }
      }
      if (text !== '') runs.push({ text, x: position ? Number(position[1]) : undefined, y: position ? Number(position[2]) : undefined })
    }
    pages.push(runs)
  }
  return pages
}

export function extractPdfPagesText(pdf: Buffer): string[] {
  return extractPdfTextRuns(pdf).map(page => page.map(run => run.text).join(''))
}
