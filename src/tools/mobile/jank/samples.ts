function buildSampleGfxInfo(): string {
  const header = `Applications Graphics Acceleration Info:
Uptime: 184291024 Realtime: 184291024

** Graphics info for pid 14201 [com.example.device] **

Stats since: 184201024000000ns
Total frames rendered: 72
Janky frames: 11 (15.28%)
50th percentile: 9ms
90th percentile: 22ms
95th percentile: 34ms
99th percentile: 58ms
Number Missed Vsync: 2
Number High input latency: 1
Number Slow UI thread: 7
Number Slow bitmap uploads: 2
Number Slow issue draw commands: 3
HISTOGRAM: 5ms=8 6ms=10 7ms=11 8ms=9 9ms=10 10ms=7 11ms=4 12ms=2 18ms=2 22ms=2 27ms=2 34ms=2 42ms=1 58ms=2

---PROFILEDATA---
Flags,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,`

  const rows: string[] = []
  let baseNs = 184201024000000
  const ms = (v: number) => Math.round(v * 1_000_000)

  // Deterministic realistic frame timeline (72 frames)
  for (let i = 0; i < 72; i++) {
    let vsyncDelay = 0.4 + (i % 3) * 0.2
    let inputAnim = 0.8 + (i % 4) * 0.25
    let uiDraw = 3.2 + (i % 5) * 0.6
    let syncUpload = 0.9 + (i % 3) * 0.2
    let gpuSwap = 2.6 + (i % 4) * 0.45

    // Inject realistic jank episodes
    if (i === 14 || i === 15 || i === 16) {
      // Main-thread Compose/Layout spike
      uiDraw = i === 15 ? 36.5 : 21.4
      syncUpload = 2.4
    } else if (i === 31 || i === 32) {
      // Bitmap texture upload + GPU spike
      syncUpload = 14.8
      gpuSwap = i === 32 ? 26.2 : 11.5
    } else if (i === 47 || i === 48) {
      // Vsync scheduling delay (CPU contention)
      vsyncDelay = i === 47 ? 15.6 : 9.8
      uiDraw = 8.2
    } else if (i === 59 || i === 60 || i === 61) {
      // Severe main-thread measurement + draw jank
      uiDraw = i === 60 ? 48.2 : 26.8
      gpuSwap = 6.4
    } else if (i === 67) {
      // GPU blur/overdraw spike
      gpuSwap = 24.5
    }

    const intended = baseNs
    const vsync = intended + ms(vsyncDelay)
    const handleInput = vsync + ms(0.15)
    const animStart = handleInput + ms(inputAnim * 0.4)
    const traversals = handleInput + ms(inputAnim)
    const drawStart = traversals + ms(uiDraw * 0.55)
    const syncQueued = traversals + ms(uiDraw)
    const syncStart = syncQueued + ms(0.15)
    const issueDraw = syncStart + ms(syncUpload)
    const swapBuffers = issueDraw + ms(gpuSwap * 0.65)
    const completed = issueDraw + ms(gpuSwap)

    rows.push(
      `0,${intended},${vsync},9223372036854775807,0,${handleInput},${animStart},${traversals},${drawStart},${syncQueued},${syncStart},${issueDraw},${swapBuffers},${completed},`,
    )
    baseNs += ms(16.666)
  }

  return `${header}\n${rows.join('\n')}\n---PROFILEDATA---`
}

export const SAMPLE_GFXINFO_FRAMESTATS = buildSampleGfxInfo()

export const SAMPLE_ANR_TRACES = `----- pid 14201 at 2026-12-04 21:18:42.315 -----
Cmd line: com.example.device

DALVIK THREADS (18):
"main" prio=5 tid=1 Blocked
  | group="main" sCount=1 ucsCount=0 flags=1 obj=0x72a1c020 self=0xb400007a12004c00
  | sysTid=14201 nice=-10 cgrp=top-app sched=0/0 handle=0x7b3e4204f8
  | state=S schedstat=( 4182901120 120481920 8241 ) utm=312 stm=106 core=2 HZ=100
  at com.example.device.cook.CookStateStore.getSnapshot(CookStateStore.kt:84)
  - waiting to lock <0x08f2a1c0> (a java.lang.Object) held by thread 24
  at com.example.device.ui.CookDashboardScreenKt.CookDashboardScreen(CookDashboardScreen.kt:129)
  at androidx.compose.runtime.internal.ComposableLambdaImpl.invoke(ComposableLambda.jvm.kt:108)
  at androidx.compose.runtime.Recomposer.performRecompose(Recomposer.kt:1145)
  at androidx.compose.ui.platform.AndroidUiFrameClock$withFrameNanos$2$callback$1.doFrame(AndroidUiFrameClock.android.kt:41)
  at android.view.Choreographer.doCallbacks(Choreographer.java:945)
  at android.view.Choreographer.doFrame(Choreographer.java:870)
  at android.os.Handler.dispatchMessage(Handler.java:106)
  at android.os.Looper.loopOnce(Looper.java:205)
  at android.app.ActivityThread.main(ActivityThread.java:8241)

"SerialIoWorker" prio=5 tid=24 Native
  | group="main" sCount=1 ucsCount=0 flags=1 obj=0x132c0410 self=0xb400007a1218a000
  | sysTid=14289 nice=0 cgrp=top-app sched=0/0 handle=0x7a01240cb0
  | state=D schedstat=( 82011204 429102810 912 ) utm=4 stm=4 core=1 HZ=100
  native: #00 pc 00000000000a2c14  /system/lib64/libc.so (fdatasync+4)
  native: #01 pc 000000000012c488  /system/lib64/libsqlite.so (unixSync+96)
  at android.database.sqlite.SQLiteConnection.nativeExecuteForChangedRowCount(Native method)
  at android.database.sqlite.SQLiteConnection.executeForChangedRowCount(SQLiteConnection.java:891)
  at android.database.sqlite.SQLiteSession.executeForChangedRowCount(SQLiteSession.java:756)
  at com.example.device.cook.CookHistoryDao.insertFrameSync(CookHistoryDao.kt:52)
  at com.example.device.cook.CookStateStore.onSerialFrameReceived(CookStateStore.kt:61)
  - locked <0x08f2a1c0> (a java.lang.Object)
  at com.example.device.uart.UartDispatcher.dispatchFrame(UartDispatcher.kt:94)
  at java.lang.Thread.run(Thread.java:1012)

"RenderThread" prio=7 tid=12 Native
  | group="main" sCount=1 ucsCount=0 flags=1 obj=0x132c0980 self=0xb400007a12098c00
  | sysTid=14228 nice=-10 cgrp=top-app sched=0/0 handle=0x7a12904cb0
  | state=S schedstat=( 1290481020 310294810 4102 ) utm=98 stm=31 core=3 HZ=100
  native: #00 pc 00000000000a1b20  /system/lib64/libc.so (__epoll_pwait+8)
  native: #01 pc 0000000000018094  /system/lib64/libutils.so (android::Looper::pollInner+192)

"DefaultDispatcher-worker-1" daemon prio=5 tid=19 TimedWaiting
  | group="main" sCount=1 ucsCount=0 flags=1 obj=0x132c1120 self=0xb400007a120f1200
  | sysTid=14245 nice=0 cgrp=top-app sched=0/0 handle=0x7a08120cb0
  | state=S schedstat=( 39102840 12049102 312 ) utm=3 stm=0 core=0 HZ=100
  at sun.misc.Unsafe.park(Native method)
  at kotlinx.coroutines.scheduling.CoroutineScheduler$Worker.park(CoroutineScheduler.kt:842)
  at kotlinx.coroutines.scheduling.CoroutineScheduler$Worker.run(CoroutineScheduler.kt:703)

"Binder:14201_2" prio=5 tid=15 Native
  | group="main" sCount=1 ucsCount=0 flags=1 obj=0x132c1440 self=0xb400007a120b2400
  | sysTid=14233 nice=0 cgrp=top-app sched=0/0 handle=0x7a0f880cb0
  | state=S schedstat=( 20194810 8910240 184 ) utm=1 stm=1 core=1 HZ=100
  native: #00 pc 00000000000a2810  /system/lib64/libc.so (__ioctl+8)
  native: #01 pc 0000000000059210  /system/lib64/libbinder.so (android::IPCThreadState::talkWithDriver+280)
----- end 14201 -----`

export const ADB_GFXINFO_COMMANDS = `# 1. 先清空旧帧统计（把包名替换为你的应用包名）
adb shell dumpsys gfxinfo com.example.device reset

# 2. 在真机上滑动/操作 5~10 秒复现卡顿

# 3. 导出逐帧纳秒级时间戳（framestats）到本地文件
adb shell dumpsys gfxinfo com.example.device framestats > gfxinfo.txt

# 拖入或粘贴 gfxinfo.txt 到左侧即可查看逐帧 6 阶段耗时瀑布图`

export const ADB_ANR_COMMANDS = `# 方式 1：导出最近一次 ANR 堆栈（需 root 或 debug 设备）
adb shell su -c "cat /data/anr/traces.txt" > traces.txt

# 方式 2：无需等待 ANR，主动向目标进程发送 SIGQUIT 抓取当前卡顿瞬间所有线程堆栈
adb shell kill -3 $(adb shell pidof com.example.device)
adb shell ls -lt /data/anr/

# 方式 3：直接导出完整 bugreport（解压后在 FS/data/anr/ 下获取 anr_* 文件）
adb bugreport bugreport.zip`
