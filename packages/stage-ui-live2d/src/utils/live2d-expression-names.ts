export interface ExtractedExpressionFile {
  name: string
  fileName: string
  data: any
}

export interface ExpressionSourceEntry {
  fileName: string
  readText: () => Promise<string>
}

function stripExpressionSuffix(fileName: string): string {
  return fileName.replace(/\.exp3?\.json$/i, '')
}

function shortExpressionName(fileName: string): string {
  const base = fileName.split('/').pop() || fileName
  return stripExpressionSuffix(base) || fileName
}

function isLive2DExpressionPayload(parsed: unknown): parsed is Record<string, any> {
  if (!parsed || typeof parsed !== 'object')
    return false
  const candidate = parsed as Record<string, unknown>
  return candidate.Type === 'Live2D Expression' || candidate.type === 'Live2D Expression'
}

/**
 * Assigns deterministic, collision-free expression names independent of ZIP entry order.
 * Entries are sorted lexically by `fileName` so the first path always claims the short basename
 * and subsequent collisions fall back to their relative path (with numeric suffixes if needed).
 */
export function resolveUniqueExpressionNames(
  entries: Array<{ fileName: string, data: any }>,
  reservedNames: Iterable<string> = [],
): ExtractedExpressionFile[] {
  const usedNames = new Set(reservedNames)
  const sorted = [...entries].sort((a, b) => (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0))

  return sorted.map(({ fileName, data }) => {
    let name = shortExpressionName(fileName)
    if (usedNames.has(name)) {
      const pathName = stripExpressionSuffix(fileName)
      name = pathName
      for (let suffix = 2; usedNames.has(name); suffix++)
        name = `${pathName} (${suffix})`
    }

    usedNames.add(name)
    return { name, fileName, data }
  })
}

/**
 * Reads candidate JSON sources, keeps valid Live2D expression payloads, and resolves stable names.
 */
export async function collectExpressionFiles(
  sources: ExpressionSourceEntry[],
  reservedNames: Iterable<string> = [],
): Promise<ExtractedExpressionFile[]> {
  const matched: Array<{ fileName: string, data: any }> = []

  for (const source of sources) {
    try {
      const parsed = JSON.parse(await source.readText())
      if (isLive2DExpressionPayload(parsed))
        matched.push({ fileName: source.fileName, data: parsed })
    }
    catch {
      // Ignore non-JSON or malformed expression files during archive scanning
    }
  }

  return resolveUniqueExpressionNames(matched, reservedNames)
}
