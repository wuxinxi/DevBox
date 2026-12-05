export type ThreadState =
  | 'Runnable'
  | 'Blocked'
  | 'Waiting'
  | 'TimedWaiting'
  | 'Native'
  | 'Sleeping'
  | 'Unknown'

export interface LockWaitInfo {
  address: string
  className: string
  heldByTid: number | null
}

export interface StackFrameLine {
  raw: string
  isBusiness: boolean
  isLockLine: boolean
}

export interface AnrThreadInfo {
  name: string
  tid: number
  sysTid?: number
  prio?: number
  daemon: boolean
  state: ThreadState
  isMain: boolean
  waitingLock: LockWaitInfo | null
  heldLocks: Array<{ address: string; className: string }>
  frames: StackFrameLine[]
  raw: string
}

export interface LockChainNode {
  tid: number
  name: string
  state: ThreadState
  waitingAddress?: string
  waitingClass?: string
}

export interface LockChainDiagnosis {
  isDeadlock: boolean
  nodes: LockChainNode[]
  blockerThread: AnrThreadInfo | null
}

export interface AnrAnalysisResult {
  processName: string
  pid: string
  timestamp: string
  threads: AnrThreadInfo[]
  mainThread: AnrThreadInfo | null
  lockChain: LockChainDiagnosis | null
  stateCounts: Record<ThreadState, number>
  mainDiagnosis: {
    severity: 'critical' | 'warning' | 'info'
    category: string
    summary: string
    advice: string
  }
}

function normalizeState(raw: string): ThreadState {
  const s = raw.trim().toLowerCase()
  if (s === 'runnable') return 'Runnable'
  if (s === 'blocked' || s === 'monitor') return 'Blocked'
  if (s === 'waiting' || s === 'waitingperforminggc') return 'Waiting'
  if (s === 'timedwaiting' || s === 'timed_waiting') return 'TimedWaiting'
  if (s === 'native') return 'Native'
  if (s === 'sleeping') return 'Sleeping'
  return 'Unknown'
}

export function parseAnrTraces(rawText: string, businessPkg = ''): AnrAnalysisResult {
  const lines = rawText.split(/\r?\n/)
  let processName = ''
  let pid = ''
  let timestamp = ''

  for (const line of lines.slice(0, 30)) {
    const pidMatch = line.match(/-----\s*pid\s+(\d+)\s+at\s+(.+?)\s*-----/)
    if (pidMatch) {
      pid = pidMatch[1]
      timestamp = pidMatch[2]
    }
    const cmdMatch = line.match(/^Cmd line:\s*(.+)$/)
    if (cmdMatch) {
      processName = cmdMatch[1].trim()
    }
  }

  const effectivePkg = businessPkg.trim() || processName.trim()

  // Split into thread blocks starting with `"threadName" ...`
  const threadBlocks: string[][] = []
  let current: string[] | null = null

  for (const line of lines) {
    if (/^"[^"]+"\s+/.test(line)) {
      if (current) threadBlocks.push(current)
      current = [line]
    } else if (current) {
      if (line.startsWith('----- end ')) {
        threadBlocks.push(current)
        current = null
      } else {
        current.push(line)
      }
    }
  }
  if (current) threadBlocks.push(current)

  const threads: AnrThreadInfo[] = []

  for (const block of threadBlocks) {
    const header = block[0]
    const nameMatch = header.match(/^"([^"]+)"/)
    if (!nameMatch) continue
    const name = nameMatch[1]
    const daemon = /\bdaemon\b/.test(header)
    const prioMatch = header.match(/\bprio=(\d+)/)
    const tidMatch = header.match(/\btid=(\d+)/)
    const stateMatch = header.match(/\btid=\d+\s+([A-Za-z_]+)/)

    let sysTid: number | undefined
    let waitingLock: LockWaitInfo | null = null
    const heldLocks: Array<{ address: string; className: string }> = []
    const frames: StackFrameLine[] = []

    for (let i = 1; i < block.length; i++) {
      const l = block[i]
      const trimmed = l.trim()
      if (!trimmed) continue

      const sysMatch = trimmed.match(/\bsysTid=(\d+)/)
      if (sysMatch) {
        sysTid = Number(sysMatch[1])
        continue
      }

      if (trimmed.startsWith('|')) continue

      const waitLockMatch = trimmed.match(
        /waiting to lock\s+<([^>]+)>\s*\((?:a\s+)?([^)]+)\)(?:\s+held by thread\s+(\d+))?/i,
      )
      if (waitLockMatch) {
        waitingLock = {
          address: waitLockMatch[1],
          className: waitLockMatch[2],
          heldByTid: waitLockMatch[3] ? Number(waitLockMatch[3]) : null,
        }
        frames.push({ raw: trimmed, isBusiness: false, isLockLine: true })
        continue
      }

      const lockedMatch = trimmed.match(/locked\s+<([^>]+)>\s*\((?:a\s+)?([^)]+)\)/i)
      if (lockedMatch) {
        heldLocks.push({ address: lockedMatch[1], className: lockedMatch[2] })
        frames.push({ raw: trimmed, isBusiness: false, isLockLine: true })
        continue
      }

      if (trimmed.startsWith('at ') || trimmed.startsWith('native:') || trimmed.startsWith('kernel:')) {
        const isBusiness = !!effectivePkg && trimmed.includes(effectivePkg)
        frames.push({ raw: trimmed, isBusiness, isLockLine: false })
      }
    }

    const tid = tidMatch ? Number(tidMatch[1]) : threads.length + 1
    const state = stateMatch ? normalizeState(stateMatch[1]) : 'Unknown'
    const isMain = name === 'main' || tid === 1

    threads.push({
      name,
      tid,
      sysTid,
      prio: prioMatch ? Number(prioMatch[1]) : undefined,
      daemon,
      state,
      isMain,
      waitingLock,
      heldLocks,
      frames,
      raw: block.join('\n'),
    })
  }

  const tidMap = new Map<number, AnrThreadInfo>(threads.map((t) => [t.tid, t]))
  const mainThread = threads.find((t) => t.isMain) ?? null

  // Trace lock contention / deadlock chain starting from main thread (or first Blocked thread)
  let lockChain: LockChainDiagnosis | null = null
  const startThread =
    (mainThread?.waitingLock ? mainThread : null) ??
    threads.find((t) => t.state === 'Blocked' && t.waitingLock) ??
    null

  if (startThread && startThread.waitingLock) {
    const nodes: LockChainNode[] = []
    const visited = new Set<number>()
    let cur: AnrThreadInfo | undefined = startThread
    let isDeadlock = false
    let blockerThread: AnrThreadInfo | null = null

    while (cur) {
      if (visited.has(cur.tid)) {
        isDeadlock = true
        break
      }
      visited.add(cur.tid)
      nodes.push({
        tid: cur.tid,
        name: cur.name,
        state: cur.state,
        waitingAddress: cur.waitingLock?.address,
        waitingClass: cur.waitingLock?.className,
      })
      const holderTid = cur.waitingLock?.heldByTid
      if (!holderTid) break
      const holder = tidMap.get(holderTid)
      if (!holder) {
        nodes.push({ tid: holderTid, name: `thread-${holderTid}`, state: 'Unknown' })
        break
      }
      blockerThread = holder
      if (!holder.waitingLock) {
        nodes.push({ tid: holder.tid, name: holder.name, state: holder.state })
        break
      }
      cur = holder
    }

    lockChain = { isDeadlock, nodes, blockerThread }
  }

  // State counts
  const stateCounts: Record<ThreadState, number> = {
    Runnable: 0,
    Blocked: 0,
    Waiting: 0,
    TimedWaiting: 0,
    Native: 0,
    Sleeping: 0,
    Unknown: 0,
  }
  for (const t of threads) stateCounts[t.state]++

  // Main thread diagnosis
  const mainDiagnosis = diagnoseMainThread(mainThread, lockChain)

  // Sort threads: main first, then Blocked, then Runnable, then others
  const order = (t: AnrThreadInfo) =>
    t.isMain ? 0 : t.state === 'Blocked' ? 1 : t.state === 'Runnable' ? 2 : 3
  threads.sort((a, b) => order(a) - order(b) || a.tid - b.tid)

  return {
    processName,
    pid,
    timestamp,
    threads,
    mainThread,
    lockChain,
    stateCounts,
    mainDiagnosis,
  }
}

function diagnoseMainThread(
  main: AnrThreadInfo | null,
  lockChain: LockChainDiagnosis | null,
): AnrAnalysisResult['mainDiagnosis'] {
  if (!main) {
    return {
      severity: 'info',
      category: '未找到主线程',
      summary: '日志中未匹配到 "main" (tid=1) 线程堆栈，请确认已粘贴完整的 traces.txt。',
      advice: '可使用 adb shell su -c "cat /data/anr/traces.txt" 或 adb bugreport 提取完整堆栈。',
    }
  }

  const stackStr = main.frames.map((f) => f.raw).join('\n')

  if (lockChain?.isDeadlock) {
    return {
      severity: 'critical',
      category: '循环死锁 (Deadlock)',
      summary: `检测到死锁环路：${lockChain.nodes.map((n) => `${n.name}(tid=${n.tid})`).join(' → ')}！`,
      advice: '立刻统一加锁顺序、缩小 synchronized 锁粒度，或改用无锁/协程 Mutex 异步化。',
    }
  }

  if (main.state === 'Blocked' && main.waitingLock) {
    const holder = lockChain?.blockerThread
    return {
      severity: 'critical',
      category: '主线程锁竞争阻塞 (Blocked)',
      summary: `主线程正在等待锁 <${main.waitingLock.address}> (${main.waitingLock.className})，该锁当前被线程「${holder ? `${holder.name} (tid=${holder.tid})` : `tid=${main.waitingLock.heldByTid}`}」持有！`,
      advice: '查看下方持锁线程堆栈，切勿在持锁区间执行磁盘 IO、数据库查询、网络/串口读写等耗时操作。',
    }
  }

  if (/BinderProxy\.transactNative|IPCThreadState/i.test(stackStr)) {
    return {
      severity: 'critical',
      category: '主线程同步 Binder IPC 阻塞',
      summary: '主线程卡在同步 Binder 跨进程调用（BinderProxy.transactNative），等待对端系统服务或远端进程返回。',
      advice: '将跨进程查询移至 Dispatchers.IO 异步执行，并对高频系统服务查询（如 PackageManager / ConnectivityManager）增加内存缓存。',
    }
  }

  if (/SharedPreferencesImpl|SQLiteConnection|FileInputStream|FileOutputStream|Os\.fsync|QueuedWork\.waitToFinish/i.test(stackStr)) {
    return {
      severity: 'critical',
      category: '主线程磁盘 IO / 数据库阻塞',
      summary: '主线程直接执行了磁盘 IO、SQLite 读写或 SharedPreferences 同步等待（QueuedWork.waitToFinish）。',
      advice: '将数据库/文件读写迁出主线程，避免在主线程调用 SharedPreferences.commit()，改用 DataStore 或异步加载。',
    }
  }

  if (/SocketInputStream|RealCall\.execute|HttpURLConnection|SerialPort/i.test(stackStr)) {
    return {
      severity: 'critical',
      category: '主线程同步网络 / 串口阻塞',
      summary: '主线程在执行同步 Socket / HTTP 或串口读取，导致 UI 渲染与事件分发完全卡死。',
      advice: '必须将网络/串口阻塞读写放入独立 IO 协程或 HandlerThread，通过 StateFlow/Channel 回传主线程。',
    }
  }

  if (/MessageQueue\.nativePollOnce|epoll_wait/i.test(stackStr)) {
    return {
      severity: 'info',
      category: '采样时刻主线程空闲 (Idle)',
      summary: '抓取 traces 时主线程正停在 MessageQueue.nativePollOnce（空闲等待下一条消息）。',
      advice: '这通常意味着：① 真正卡顿的耗时任务在抓取前刚刚结束；② 整机 CPU 满载/IO 饥饿导致调度延迟；③ 跨进程 Input 分发超时。建议结合 gfxinfo framestats 或抓取前序日志排查。',
    }
  }

  if (main.state === 'Runnable') {
    return {
      severity: 'warning',
      category: '主线程高负载计算 / 渲染 (Runnable)',
      summary: '主线程处于 Runnable 状态，可能正在执行密集计算、JSON 解析、复杂布局测量或 Compose 同步重组。',
      advice: '重点关注主线程堆栈中标亮的业务方法，若多次采样都停在同一业务帧，需将计算移至 Dispatchers.Default 或拆分渲染任务。',
    }
  }

  return {
    severity: 'warning',
    category: `主线程处于 ${main.state}`,
    summary: `主线程当前状态为 ${main.state}，共捕获 ${main.frames.length} 层调用栈。`,
    advice: '展开主线程堆栈并结合业务包名高亮，定位最顶层的业务调用点。',
  }
}
