import JSZip from 'jszip'

import { describe, expect, it } from 'vitest'

import { collectExpressionFiles, resolveUniqueExpressionNames } from './live2d-expression-names'

describe('live2d-expression-names', () => {
  it('keeps expression names stable across ZIP entry orders', async () => {
    const paths = ['avatar/faces/smile.exp3.json', 'avatar/variants/smile.exp3.json']
    for (const entries of [paths, [...paths].reverse()]) {
      const zip = new JSZip()
      zip.file('avatar/avatar.model3.json', '{}')
      for (const path of entries)
        zip.file(path, JSON.stringify({ Type: 'Live2D Expression', Parameters: [] }))

      const buffer = await zip.generateAsync({ type: 'uint8array' })
      const loaded = await JSZip.loadAsync(buffer)
      const jsonPaths = Object.keys(loaded.files).filter(f => !loaded.files[f].dir && f.toLowerCase().endsWith('.json'))

      const result = await collectExpressionFiles(
        jsonPaths.map(fileName => ({
          fileName,
          readText: () => loaded.file(fileName)!.async('text'),
        })),
      )

      expect(result.map(e => ({ name: e.name, fileName: e.fileName }))).toEqual([
        { name: 'smile', fileName: 'avatar/faces/smile.exp3.json' },
        { name: 'avatar/variants/smile', fileName: 'avatar/variants/smile.exp3.json' },
      ])
    }
  })

  it('appends numeric suffixes when reserved names occupy the relative path and early suffixes', () => {
    const result = resolveUniqueExpressionNames(
      [
        { fileName: 'faces/smile.exp3.json', data: { Type: 'Live2D Expression' } },
        { fileName: 'variants/smile.exp3.json', data: { Type: 'Live2D Expression' } },
      ],
      ['smile', 'faces/smile', 'faces/smile (2)'],
    )

    expect(result.map(e => ({ name: e.name, fileName: e.fileName }))).toEqual([
      { name: 'faces/smile (3)', fileName: 'faces/smile.exp3.json' },
      { name: 'variants/smile', fileName: 'variants/smile.exp3.json' },
    ])
  })

  it('skips malformed JSON and non-expression JSON files', async () => {
    const result = await collectExpressionFiles([
      { fileName: 'avatar.model3.json', readText: async () => '{}' },
      { fileName: 'broken.exp3.json', readText: async () => '{invalid' },
      { fileName: 'happy.exp3.json', readText: async () => JSON.stringify({ Type: 'Live2D Expression', Parameters: [] }) },
    ])

    expect(result).toEqual([
      { name: 'happy', fileName: 'happy.exp3.json', data: { Type: 'Live2D Expression', Parameters: [] } },
    ])
  })
})
