import type { ComposableInfo } from './parser'

export interface RuntimeLogEvent {
  tag: string
  timestampMs: number | null
  count?: number
  deltaMs?: number
  costMs?: number
  changedReasons: string[]
  rawLine: string
}

export type RuntimePriority = 'P0' | 'P1' | 'P2'

export interface RuntimeHotspot {
  tag: string
  eventCount: number
  reportedMaxCount: number
  effectiveCount: number
  durationMs: number
  peakRatePerSec: number
  avgIntervalMs: number | null
  totalCostMs: number
  avgCostMs: number | null
  isStorm: boolean
  topReasons: Array<{ reason: string; count: number }>
  matchedStatic: ComposableInfo | null
  priority: RuntimePriority
  diagnosis: string
  prescription: string
}

export interface RuntimeAnalysisResult {
  totalEvents: number
  uniqueComposables: number
  stormCount: number
  p0Count: number
  p1Count: number
  hotspots: RuntimeHotspot[]
}

export const KOTLIN_RECOMPOSITION_TRACKER_SNIPPET = `// 放进 Debug 源码集（如 debug/java/.../TrackRecomposition.kt），零第三方依赖，不进 Release 包
package com.yourapp.debug

import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember

private class Ref<T>(var value: T)

/**
 * 轻量重组打点：在疑似卡顿的 Composable 顶部调用即可：
 * TrackRecomposition("ProductGridCard", "product" to product, "isFav" to isFavorite)
 */
@Composable
fun TrackRecomposition(tag: String, vararg tracked: Pair<String, Any?>) {
    val countRef = remember { Ref(0) }
    val lastTsRef = remember { Ref(0L) }
    val prevArgsRef = remember { Ref<Map<String, Any?>>(emptyMap()) }

    SideEffect {
        val now = System.currentTimeMillis()
        val count = ++countRef.value
        val delta = if (lastTsRef.value == 0L) 0L else now - lastTsRef.value
        lastTsRef.value = now

        val changed = buildList {
            for ((k, v) in tracked) {
                val prev = prevArgsRef.value[k]
                if (prev !== v) {
                    val sameEq = prev == v
                    add(if (sameEq) "$k(引用变但值相等)" else k)
                }
            }
        }
        prevArgsRef.value = tracked.toMap()
        val reasonStr = if (changed.isEmpty()) "none" else changed.joinToString(",")
        Log.d("ComposeTrack", "[ComposeTrack] tag=$tag count=$count deltaMs=$delta changed=[$reasonStr]")
    }
}`

export const SAMPLE_RUNTIME_LOG = `12-04 20:14:01.012 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=1 deltaMs=0 changed=[product]
12-04 20:14:01.045 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=2 deltaMs=33 changed=[product(引用变但值相等)]
12-04 20:14:01.079 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=3 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.112 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=4 deltaMs=33 changed=[product(引用变但值相等)]
12-04 20:14:01.146 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=5 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.180 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=6 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.213 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=7 deltaMs=33 changed=[product(引用变但值相等)]
12-04 20:14:01.247 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=8 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.281 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=9 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.314 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=10 deltaMs=33 changed=[product(引用变但值相等)]
12-04 20:14:01.348 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=11 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.382 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=12 deltaMs=34 changed=[product(引用变但值相等)]
12-04 20:14:01.020 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=1 deltaMs=0 changed=[summary]
12-04 20:14:01.090 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=2 deltaMs=70 changed=[summary,updatedAt]
12-04 20:14:01.160 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=3 deltaMs=70 changed=[summary,updatedAt]
12-04 20:14:01.230 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=4 deltaMs=70 changed=[summary,updatedAt]
12-04 20:14:01.300 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=5 deltaMs=70 changed=[summary,updatedAt]
12-04 20:14:01.370 14201 14201 D ComposeTrack: [ComposeTrack] tag=CartCheckoutBar count=6 deltaMs=70 changed=[summary,updatedAt]
12-04 20:14:01.015 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=1 deltaMs=0 changed=[priceCents]
12-04 20:14:01.035 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=2 deltaMs=20 changed=[priceCents]
12-04 20:14:01.055 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=3 deltaMs=20 changed=[priceCents]
12-04 20:14:01.075 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=4 deltaMs=20 changed=[priceCents]
12-04 20:14:01.095 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=5 deltaMs=20 changed=[priceCents]
12-04 20:14:01.115 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=6 deltaMs=20 changed=[priceCents]
12-04 20:14:01.135 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=7 deltaMs=20 changed=[priceCents]
12-04 20:14:01.155 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=8 deltaMs=20 changed=[priceCents]
12-04 20:14:01.175 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=9 deltaMs=20 changed=[priceCents]
12-04 20:14:01.195 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=10 deltaMs=20 changed=[priceCents]
12-04 20:14:01.215 14201 14201 D ComposeTrack: [ComposeTrack] tag=PriceLabel count=11 deltaMs=20 changed=[priceCents]
12-04 20:14:01.400 14201 14201 D Rebugger: TopSearchBar recomposed because query changed
12-04 20:14:02.100 14201 14201 D Rebugger: TopSearchBar recomposed because query changed`

function parseLogcatTimestampMs(line: string): number | null {
  // Matches "MM-DD HH:MM:SS.mmm" or "HH:MM:SS.mmm"
  const m = line.match(/(?:\d{2}-\d{2}\s+)?(\d{2}):(\d{2}):(\d{2})\.(\d{3})/)
  if (!m) return null
  const hh = Number(m[1])
  const mm = Number(m[2])
  const ss = Number(m[3])
  const ms = Number(m[4])
  return ((hh * 60 + mm) * 60 + ss) * 1000 + ms
}

export function parseRuntimeLogs(logText: string): RuntimeLogEvent[] {
  const events: RuntimeLogEvent[] = []
  const lines = logText.split(/\r?\n/)

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    const timestampMs = parseLogcatTimestampMs(line)

    // Format 1: [ComposeTrack] tag=Foo count=12 deltaMs=33 costMs=2.1 changed=[a,b]
    if (line.includes('[ComposeTrack]') || /\btag=[^\s]+/.test(line)) {
      const tagMatch = line.match(/\btag=([^\s,\]]+)/)
      if (tagMatch) {
        const countMatch = line.match(/\bcount=(\d+)/)
        const deltaMatch = line.match(/\bdeltaMs=(\d+(?:\.\d+)?)/)
        const costMatch = line.match(/\bcost(?:Ms)?=(\d+(?:\.\d+)?)/)
        const changedMatch = line.match(/\bchanged=\[([^\]]*)\]/)
        const changedReasons = changedMatch
          ? changedMatch[1]
              .split(',')
              .map((s) => s.trim())
              .filter((s) => s && s !== 'none')
          : []
        events.push({
          tag: tagMatch[1],
          timestampMs,
          count: countMatch ? Number(countMatch[1]) : undefined,
          deltaMs: deltaMatch ? Number(deltaMatch[1]) : undefined,
          costMs: costMatch ? Number(costMatch[1]) : undefined,
          changedReasons,
          rawLine: line,
        })
        continue
      }
    }

    // Format 2: Rebugger ("Rebugger: FooBar recomposed because x changed")
    const rebuggerMatch = line.match(
      /Rebugger[^:]*:\s*([A-Za-z_][A-Za-z0-9_]*)\s+recomposed(?:\s+because\s+(.+?)(?:\s+changed)?)?$/i,
    )
    if (rebuggerMatch) {
      const reasons = rebuggerMatch[2]
        ? rebuggerMatch[2]
            .split(/[,，\s]+and\s+|[,，]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : []
      events.push({
        tag: rebuggerMatch[1],
        timestampMs,
        changedReasons: reasons,
        rawLine: line,
      })
      continue
    }

    // Format 3: Generic "Recomposing FooBar #15" or "Composition: FooBar count=12"
    const genericMatch = line.match(
      /\b(?:Recomposing|Recomposed|Composition:?)\s+([A-Za-z_][A-Za-z0-9_]*)(?:.*?(?:#|count=)(\d+))?/i,
    )
    if (genericMatch) {
      events.push({
        tag: genericMatch[1],
        timestampMs,
        count: genericMatch[2] ? Number(genericMatch[2]) : undefined,
        changedReasons: [],
        rawLine: line,
      })
    }
  }

  return events
}

export function analyzeRuntimeRecomposition(
  logText: string,
  staticComposables: ComposableInfo[],
): RuntimeAnalysisResult {
  const events = parseRuntimeLogs(logText)
  if (!events.length) {
    return {
      totalEvents: 0,
      uniqueComposables: 0,
      stormCount: 0,
      p0Count: 0,
      p1Count: 0,
      hotspots: [],
    }
  }

  const staticMap = new Map<string, ComposableInfo>()
  for (const fn of staticComposables) {
    if (!staticMap.has(fn.name)) staticMap.set(fn.name, fn)
    const simple = fn.name.split('.').pop() ?? fn.name
    if (!staticMap.has(simple)) staticMap.set(simple, fn)
  }

  const grouped = new Map<string, RuntimeLogEvent[]>()
  for (const ev of events) {
    if (!grouped.has(ev.tag)) grouped.set(ev.tag, [])
    grouped.get(ev.tag)!.push(ev)
  }

  const hotspots: RuntimeHotspot[] = []

  for (const [tag, list] of grouped.entries()) {
    const timestamps = list
      .map((e) => e.timestampMs)
      .filter((t): t is number => t !== null)
      .sort((a, b) => a - b)

    const durationMs =
      timestamps.length >= 2 ? Math.max(1, timestamps[timestamps.length - 1] - timestamps[0]) : 0

    // Compute peak 1-second burst rate via sliding window
    let peakRatePerSec = list.length
    if (timestamps.length >= 2) {
      let maxInWindow = 1
      let left = 0
      for (let right = 0; right < timestamps.length; right++) {
        while (timestamps[right] - timestamps[left] > 1000) left++
        maxInWindow = Math.max(maxInWindow, right - left + 1)
      }
      peakRatePerSec = maxInWindow
    }

    const deltas = list
      .map((e) => e.deltaMs)
      .filter((d): d is number => d !== undefined && d > 0)
    const avgIntervalMs =
      deltas.length > 0
        ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length)
        : timestamps.length >= 2
          ? Math.round(durationMs / (timestamps.length - 1))
          : null

    const costs = list.map((e) => e.costMs).filter((c): c is number => c !== undefined && c >= 0)
    const totalCostMs = Math.round(costs.reduce((a, b) => a + b, 0) * 10) / 10
    const avgCostMs = costs.length ? Math.round((totalCostMs / costs.length) * 10) / 10 : null

    const reportedMaxCount = list.reduce((m, e) => Math.max(m, e.count ?? 0), 0)
    const effectiveCount = Math.max(list.length, reportedMaxCount)

    const reasonFreq = new Map<string, number>()
    for (const e of list) {
      for (const r of e.changedReasons) {
        reasonFreq.set(r, (reasonFreq.get(r) ?? 0) + 1)
      }
    }
    const topReasons = Array.from(reasonFreq.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    const isStorm =
      peakRatePerSec >= 10 ||
      effectiveCount >= 15 ||
      (avgIntervalMs !== null && avgIntervalMs > 0 && avgIntervalMs <= 80 && list.length >= 5)

    const matchedStatic = staticMap.get(tag) ?? null
    const hasSameValueRefChurn = topReasons.some((r) => r.reason.includes('引用变但值相等'))

    let priority: RuntimePriority = 'P2'
    let diagnosis = '低频正常重组，暂未观察到明显重组风暴。'
    let prescription = '保持观察即可，无需优先改造。'

    if (isStorm && matchedStatic?.isHighRisk) {
      priority = 'P0'
      diagnosis = `致命热点：运行时触发高频重组风暴（峰值 ${peakRatePerSec} 次/秒），且编译期判定为「不可跳过」！`
      prescription = hasSameValueRefChurn
        ? '日志显示参数「引用变但值相等」，请立即修复该组件的 unstable 参数/根因类，使 Compose 可按值跳过无效重组。'
        : `优先修复 ${matchedStatic.unstableParams.map((p) => p.name).join(', ') || '不稳定参数'}，消除不可跳过状态；并检查上游是否过于频繁地发射新 State。`
    } else if (isStorm && matchedStatic?.skippable) {
      priority = 'P1'
      diagnosis = `状态粒度风暴：编译期已可跳过（skippable），但运行时仍高频重组（峰值 ${peakRatePerSec} 次/秒），说明入参值本身在高频变化。`
      prescription =
        '将高频变化字段拆出到更小的叶子 Composable，或改用 Lambda 延迟读取（如 `() -> Float` / `Modifier.offset { ... }` / `drawBehind`）跳过 Composition 阶段。'
    } else if (isStorm) {
      priority = 'P0'
      diagnosis = `运行时高频重组风暴（峰值 ${peakRatePerSec} 次/秒，平均间隔 ${avgIntervalMs ?? '-'} ms），尚未关联到静态报告。`
      prescription =
        '建议同时拖入项目的 compose_compiler 报告目录进行静态联合诊断，确认是否存在 unstable 参数或高频 State 订阅范围过大。'
    } else if (matchedStatic?.isHighRisk) {
      priority = 'P1'
      diagnosis = '编译期不可跳过，当前采样窗口内重组频率中等，存在列表滑动或高频刷新时放大卡顿的风险。'
      prescription = `建议点击跳转到静态靶点修复 ${matchedStatic.unstableParams.map((p) => p.name).join(', ') || '不稳定参数'}。`
    }

    hotspots.push({
      tag,
      eventCount: list.length,
      reportedMaxCount,
      effectiveCount,
      durationMs,
      peakRatePerSec,
      avgIntervalMs,
      totalCostMs,
      avgCostMs,
      isStorm,
      topReasons,
      matchedStatic,
      priority,
      diagnosis,
      prescription,
    })
  }

  const pRank = (p: RuntimePriority) => (p === 'P0' ? 0 : p === 'P1' ? 1 : 2)
  hotspots.sort(
    (a, b) =>
      pRank(a.priority) - pRank(b.priority) ||
      b.peakRatePerSec - a.peakRatePerSec ||
      b.effectiveCount - a.effectiveCount,
  )

  return {
    totalEvents: events.length,
    uniqueComposables: hotspots.length,
    stormCount: hotspots.filter((h) => h.isStorm).length,
    p0Count: hotspots.filter((h) => h.priority === 'P0').length,
    p1Count: hotspots.filter((h) => h.priority === 'P1').length,
    hotspots,
  }
}
