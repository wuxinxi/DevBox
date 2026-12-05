export type BottleneckStage = 'vsync' | 'input-anim' | 'ui-draw' | 'sync-upload' | 'gpu-swap'

export interface FrameBreakdown {
  index: number
  flags: number
  totalMs: number
  vsyncDelayMs: number
  inputAnimMs: number
  uiDrawMs: number
  syncUploadMs: number
  gpuSwapMs: number
  bottleneck: BottleneckStage
  bottleneckLabel: string
}

export interface HistogramBucket {
  ms: number
  count: number
}

export interface GfxInfoSummaryHeader {
  totalFrames?: number
  jankyFrames?: number
  jankyPercent?: number
  p50?: number
  p90?: number
  p95?: number
  p99?: number
  missedVsync?: number
  highInputLatency?: number
  slowUiThread?: number
  slowBitmapUploads?: number
  slowIssueDraw?: number
}

export interface GfxInfoAnalysis {
  frames: FrameBreakdown[]
  skippedFrames: number
  histogram: HistogramBucket[]
  headerSummary: GfxInfoSummaryHeader
  stats: {
    totalFrames: number
    jankyCount: number
    jankyRate: number
    severeJankCount: number
    frozenCount: number
    p50: number
    p90: number
    p95: number
    p99: number
    maxMs: number
    avgMs: number
    primaryBottleneck: BottleneckStage | null
    primaryBottleneckLabel: string
    bottleneckBreakdown: Array<{
      stage: BottleneckStage
      label: string
      count: number
      pct: number
    }>
    diagnosis: string
  }
}

export const STAGE_META: Record<
  BottleneckStage,
  { label: string; color: string; advice: string }
> = {
  vsync: {
    label: 'Vsync 调度延迟',
    color: '#8b5cf6',
    advice: '主线程被上一帧或后台任务抢占 CPU，未能及时响应 Vsync 信号；请检查主线程消息队列堆积或 CPU 抢占。',
  },
  'input-anim': {
    label: 'Input / Animation',
    color: '#3b82f6',
    advice: '触摸事件分发或属性动画回调耗时偏高，建议排查 onTouch / Compose pointerInput / 动画状态计算。',
  },
  'ui-draw': {
    label: '主线程 Measure / Layout / Draw',
    color: '#e11d48',
    advice: '主线程布局测量与绘制（或 Compose 重组）是首要瓶颈；建议减少嵌套层级、避免在 Composition/onDraw 中分配对象与重计算。',
  },
  'sync-upload': {
    label: 'Sync / 纹理上传',
    color: '#d97706',
    advice: 'DisplayList 同步与 Bitmap 纹理上传耗时偏长，请检查是否加载了超大未压缩 Bitmap 或频繁创建新图片纹理。',
  },
  'gpu-swap': {
    label: 'RenderThread / GPU 渲染',
    color: '#0d9488',
    advice: 'GPU 绘制指令提交或帧缓冲交换阻塞，建议检查过度绘制（Overdraw）、大面积毛玻璃/阴影/圆角裁剪（clip/blur）与硬件层滥用。',
  },
}

function nsToMs(ns: number): number {
  if (!Number.isFinite(ns) || ns < 0) return 0
  return Math.round((ns / 1_000_000) * 100) / 100
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] * 100) / 100
}

export function parseGfxInfo(rawText: string, targetFps = 60): GfxInfoAnalysis {
  const budgetMs = 1000 / targetFps
  const lines = rawText.split(/\r?\n/)

  // 1. Parse summary header metrics
  const headerSummary: GfxInfoSummaryHeader = {}
  const histogram: HistogramBucket[] = []

  for (const line of lines) {
    const t = line.trim()
    let m: RegExpMatchArray | null
    if ((m = t.match(/^Total frames rendered:\s*(\d+)/i))) {
      headerSummary.totalFrames = Number(m[1])
    } else if ((m = t.match(/^Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/i))) {
      headerSummary.jankyFrames = Number(m[1])
      headerSummary.jankyPercent = Number(m[2])
    } else if ((m = t.match(/^50th percentile:\s*(\d+)ms/i))) {
      headerSummary.p50 = Number(m[1])
    } else if ((m = t.match(/^90th percentile:\s*(\d+)ms/i))) {
      headerSummary.p90 = Number(m[1])
    } else if ((m = t.match(/^95th percentile:\s*(\d+)ms/i))) {
      headerSummary.p95 = Number(m[1])
    } else if ((m = t.match(/^99th percentile:\s*(\d+)ms/i))) {
      headerSummary.p99 = Number(m[1])
    } else if ((m = t.match(/^Number Missed Vsync:\s*(\d+)/i))) {
      headerSummary.missedVsync = Number(m[1])
    } else if ((m = t.match(/^Number High input latency:\s*(\d+)/i))) {
      headerSummary.highInputLatency = Number(m[1])
    } else if ((m = t.match(/^Number Slow UI thread:\s*(\d+)/i))) {
      headerSummary.slowUiThread = Number(m[1])
    } else if ((m = t.match(/^Number Slow bitmap uploads:\s*(\d+)/i))) {
      headerSummary.slowBitmapUploads = Number(m[1])
    } else if ((m = t.match(/^Number Slow issue draw commands:\s*(\d+)/i))) {
      headerSummary.slowIssueDraw = Number(m[1])
    } else if (t.startsWith('HISTOGRAM:')) {
      const pairs = t.slice(10).trim().split(/\s+/)
      for (const pair of pairs) {
        const pm = pair.match(/^(\d+)ms=(\d+)$/)
        if (pm && Number(pm[2]) > 0) {
          histogram.push({ ms: Number(pm[1]), count: Number(pm[2]) })
        }
      }
    }
  }

  // 2. Parse PROFILEDATA CSV blocks
  const frames: FrameBreakdown[] = []
  let skippedFrames = 0
  let inProfileData = false
  let colIdx: Record<string, number> = {}

  for (const line of lines) {
    const t = line.trim()
    if (t === '---PROFILEDATA---') {
      inProfileData = !inProfileData
      if (inProfileData) colIdx = {}
      continue
    }
    if (!inProfileData && t.startsWith('Flags,IntendedVsync,')) {
      inProfileData = true
      colIdx = {}
    }
    if (!inProfileData || !t) continue

    if (t.startsWith('Flags,')) {
      const cols = t
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
      colIdx = {}
      cols.forEach((c, i) => {
        colIdx[c] = i
      })
      continue
    }

    const parts = t.split(',').map((p) => p.trim())
    if (parts.length < 13 || !/^\d+$/.test(parts[0])) continue

    const num = (colName: string, fallbackIdx: number): number => {
      const idx = colIdx[colName] ?? fallbackIdx
      const v = Number(parts[idx])
      return Number.isFinite(v) ? v : 0
    }

    const flags = num('Flags', 0)
    // Flags & 1 means outlier/first frame (not reliable for normal jank)
    if ((flags & 1) !== 0) {
      skippedFrames++
      continue
    }

    const intendedVsync = num('IntendedVsync', 1)
    const vsync = num('Vsync', 2)
    const handleInputStart = num('HandleInputStart', 5)
    const performTraversalsStart = num('PerformTraversalsStart', 7)
    const syncQueued = num('SyncQueued', 9)
    const syncStart = num('SyncStart', 10)
    const issueDrawCommandsStart = num('IssueDrawCommandsStart', 11)
    const frameCompleted = num('FrameCompleted', 13)

    if (!intendedVsync || !frameCompleted || frameCompleted < intendedVsync) {
      skippedFrames++
      continue
    }

    const totalMs = nsToMs(frameCompleted - intendedVsync)
    // Guard against bogus corrupted timestamps (> 30s single frame)
    if (totalMs > 30_000) {
      skippedFrames++
      continue
    }

    const vsyncDelayMs = nsToMs(Math.max(0, vsync - intendedVsync))
    const inputAnimMs = nsToMs(
      Math.max(0, performTraversalsStart - (handleInputStart || vsync)),
    )
    const uiDrawMs = nsToMs(Math.max(0, syncQueued - performTraversalsStart))
    const syncUploadMs = nsToMs(
      Math.max(0, issueDrawCommandsStart - (syncStart || syncQueued)),
    )
    const gpuSwapMs = nsToMs(Math.max(0, frameCompleted - issueDrawCommandsStart))

    const stages: Array<{ stage: BottleneckStage; ms: number }> = [
      { stage: 'vsync', ms: vsyncDelayMs },
      { stage: 'input-anim', ms: inputAnimMs },
      { stage: 'ui-draw', ms: uiDrawMs },
      { stage: 'sync-upload', ms: syncUploadMs },
      { stage: 'gpu-swap', ms: gpuSwapMs },
    ]
    stages.sort((a, b) => b.ms - a.ms)
    const bottleneck = stages[0].stage

    frames.push({
      index: frames.length + 1,
      flags,
      totalMs,
      vsyncDelayMs,
      inputAnimMs,
      uiDrawMs,
      syncUploadMs,
      gpuSwapMs,
      bottleneck,
      bottleneckLabel: STAGE_META[bottleneck].label,
    })
  }

  // 3. Aggregate statistics
  const totals = frames.map((f) => f.totalMs).sort((a, b) => a - b)
  const jankyFrames = frames.filter((f) => f.totalMs > budgetMs)
  const severeJankCount = frames.filter((f) => f.totalMs > budgetMs * 2).length
  const frozenCount = frames.filter((f) => f.totalMs >= 700).length
  const totalCount = frames.length || headerSummary.totalFrames || 0
  const jankyCount = frames.length ? jankyFrames.length : headerSummary.jankyFrames ?? 0
  const jankyRate =
    frames.length > 0
      ? Math.round((jankyFrames.length / frames.length) * 1000) / 10
      : headerSummary.jankyPercent ?? 0

  const bottleneckFreq = new Map<BottleneckStage, number>()
  for (const f of jankyFrames) {
    bottleneckFreq.set(f.bottleneck, (bottleneckFreq.get(f.bottleneck) ?? 0) + 1)
  }

  const bottleneckBreakdown = Array.from(bottleneckFreq.entries())
    .map(([stage, count]) => ({
      stage,
      label: STAGE_META[stage].label,
      count,
      pct: jankyFrames.length ? Math.round((count / jankyFrames.length) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const primaryBottleneck = bottleneckBreakdown[0]?.stage ?? null
  const primaryBottleneckLabel = primaryBottleneck ? STAGE_META[primaryBottleneck].label : '无明显瓶颈'

  let diagnosis = '帧率表现平稳，未检测到明显掉帧瓶颈。'
  if (jankyFrames.length > 0 && primaryBottleneck) {
    const top = bottleneckBreakdown[0]
    diagnosis = `在 ${frames.length} 帧中检出 ${jankyFrames.length} 帧掉帧（>${budgetMs.toFixed(1)}ms），其中 ${top.pct}% 的卡顿帧主要耗时在「${top.label}」。${STAGE_META[primaryBottleneck].advice}`
  } else if (!frames.length && headerSummary.jankyPercent) {
    diagnosis = `已解析汇总指标（掉帧率 ${headerSummary.jankyPercent}%）。建议采集时加上 framestats 参数（adb shell dumpsys gfxinfo <pkg> framestats）以获取逐帧 6 阶段耗时瀑布图。`
  }

  const avgMs = totals.length
    ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100
    : 0

  return {
    frames,
    skippedFrames,
    histogram,
    headerSummary,
    stats: {
      totalFrames: totalCount,
      jankyCount,
      jankyRate,
      severeJankCount,
      frozenCount,
      p50: totals.length ? percentile(totals, 50) : headerSummary.p50 ?? 0,
      p90: totals.length ? percentile(totals, 90) : headerSummary.p90 ?? 0,
      p95: totals.length ? percentile(totals, 95) : headerSummary.p95 ?? 0,
      p99: totals.length ? percentile(totals, 99) : headerSummary.p99 ?? 0,
      maxMs: totals.length ? totals[totals.length - 1] : 0,
      avgMs,
      primaryBottleneck,
      primaryBottleneckLabel,
      bottleneckBreakdown,
      diagnosis,
    },
  }
}
