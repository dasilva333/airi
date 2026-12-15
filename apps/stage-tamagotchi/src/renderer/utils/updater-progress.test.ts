import { describe, expect, it } from 'vitest'

import { formatDownloadPercentAndSize, formatDownloadSizeProgress } from './updater-progress'

describe('updater-progress', () => {
  it('omits size when progress is missing or total is zero/non-finite', () => {
    expect(formatDownloadSizeProgress(undefined)).toBe('')
    expect(formatDownloadSizeProgress({ percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 })).toBe('')
    expect(formatDownloadSizeProgress({ percent: 50, bytesPerSecond: 0, transferred: 100, total: Number.NaN })).toBe('')
    expect(formatDownloadPercentAndSize({ percent: 42.34, bytesPerSecond: 0, transferred: 0, total: 0 })).toBe('42.3%')
  })

  it('formats transferred and total bytes and clamps overflow', () => {
    expect(formatDownloadSizeProgress({
      percent: 50,
      bytesPerSecond: 1024,
      transferred: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
    })).toBe('5.0 MB / 10.0 MB')

    expect(formatDownloadPercentAndSize({
      percent: 100,
      bytesPerSecond: 1024,
      transferred: 12 * 1024 * 1024,
      total: 10 * 1024 * 1024,
    })).toBe('100.0% · 10.0 MB / 10.0 MB')
  })
})
