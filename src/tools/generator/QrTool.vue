<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import {
  QrCode,
  ScanLine,
  Download,
  Copy,
  Check,
  ImagePlus,
  Trash2,
  Camera,
  CameraOff,
  RefreshCw,
  ExternalLink,
  ArrowRightLeft,
  Wifi,
  Contact,
  Mail,
  Type,
  Eye,
  EyeOff,
  AlertTriangle,
  Sparkles,
  FileCode2,
  Upload,
  History,
  Binary,
  FileUp,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { useRouter } from 'vue-router'
import { useOtpTransfer } from '@/core/composables/useOtpTransfer'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import {
  QR_BYTE_CAPACITY,
  buildContactString,
  buildVcardString,
  buildWifiString,
  bytesToBase64,
  bytesToHex,
  canvasToPngBlob,
  decodeFrameData,
  decodeImageBlob,
  drawDecodeOverlay,
  encodeBinaryText,
  formatHexDump,
  generateQrSvg,
  parseBase64ToBytes,
  parseHexToBytes,
  renderQrToCanvas,
  type ContactPayload,
  type QrDecodeResult,
  type QrErrorLevel,
  type QrTemplateType,
  type VcardPayload,
  type WifiPayload,
} from './qr/qrEngine'

const tool = getTool('qr')!
const router = useRouter()
const otpTransfer = useOtpTransfer()
const isOtpText = (value: string) => /^otpauth:/i.test(value.trim())

const state = usePersisted('tool:qr', {
  mode: 'generate' as 'generate' | 'scan',
  template: 'text' as QrTemplateType,
  text: 'https://github.com/wuxinxi/DevBox',
  size: 512,
  margin: 2,
  errorLevel: 'M' as QrErrorLevel,
  fgColor: '#111827',
  bgColor: '#ffffff',
  transparentBg: false,
  logoRatio: 0.2,
})

const qrText = ref(state.text)
watch(qrText, (value) => { state.text = isOtpText(value) ? '' : value }, { immediate: true, flush: 'sync' })

const wifi = ref<WifiPayload>({
  ssid: '',
  password: '',
  encryption: 'WPA',
  hidden: false,
})
const showWifiPwd = ref(false)

const vcard = ref<VcardPayload>({
  name: '',
  org: '',
  title: '',
  phone: '',
  email: '',
  url: '',
})

const contact = ref<ContactPayload>({
  kind: 'mailto',
  target: '',
  subject: '',
  body: '',
})

// Binary Byte-mode input state (persisted for text/hex drafts; uploaded file stays in memory)
const binaryDraft = usePersisted('tool:qr:binary', {
  mode: 'text' as 'text' | 'hex' | 'base64' | 'file',
  text: 'Hello DevBox · 普通相机扫不出的二进制二维码',
  hex: '44 45 56 42 00 01 80 FF DE AD BE EF CA FE BA BE',
  base64: '',
})
const binaryInputMode = computed({
  get: () => binaryDraft.mode,
  set: (v) => (binaryDraft.mode = v),
})
const binaryTextInput = computed({
  get: () => binaryDraft.text,
  set: (v) => (binaryDraft.text = v),
})
const binaryHexInput = computed({
  get: () => binaryDraft.hex,
  set: (v) => (binaryDraft.hex = v),
})
const binaryBase64Input = computed({
  get: () => binaryDraft.base64,
  set: (v) => (binaryDraft.base64 = v),
})
const binaryFileBytes = ref<Uint8Array | null>(null)
const binaryFileName = ref('')
const binaryFileInputRef = ref<HTMLInputElement | null>(null)

const binaryParsed = computed<{ bytes: Uint8Array; error?: string }>(() => {
  if (binaryInputMode.value === 'text') return { bytes: encodeBinaryText(binaryTextInput.value) }
  if (binaryInputMode.value === 'hex') return parseHexToBytes(binaryHexInput.value)
  if (binaryInputMode.value === 'base64') return parseBase64ToBytes(binaryBase64Input.value)
  return { bytes: binaryFileBytes.value ?? new Uint8Array(0) }
})

const activeBinaryBytes = computed<Uint8Array | null>(() => {
  if (state.template !== 'binary') return null
  if (binaryParsed.value.error || binaryParsed.value.bytes.length === 0) return null
  return binaryParsed.value.bytes
})

const maxByteCapacity = computed(() => QR_BYTE_CAPACITY[state.errorLevel])

const logoDataUrl = ref<string | null>(null)
const logoInputRef = ref<HTMLInputElement | null>(null)
const qrCanvasRef = ref<HTMLCanvasElement | null>(null)
const renderError = ref('')
const copiedKey = ref('')

function flashCopy(key: string) {
  copiedKey.value = key
  setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1500)
}

const activePayload = computed(() => {
  if (state.template === 'text') return qrText.value
  if (state.template === 'wifi') return buildWifiString(wifi.value)
  if (state.template === 'vcard') return buildVcardString(vcard.value)
  if (state.template === 'contact') return buildContactString(contact.value)
  return ''
})

const hasContent = computed(() =>
  state.template === 'binary'
    ? !!(activeBinaryBytes.value && activeBinaryBytes.value.length > 0)
    : activePayload.value.length > 0,
)

const payloadBytes = computed(() =>
  state.template === 'binary'
    ? binaryParsed.value.bytes.length
    : new TextEncoder().encode(activePayload.value).length,
)

const overCapacity = computed(() => payloadBytes.value > maxByteCapacity.value)

const colorPresets = [
  { name: '经典黑', fg: '#111827', bg: '#ffffff' },
  { name: '深海蓝', fg: '#1d4ed8', bg: '#eff6ff' },
  { name: '森林绿', fg: '#047857', bg: '#ecfdf5' },
  { name: '焦糖橙', fg: '#c2410c', bg: '#fff7ed' },
  { name: '暗夜白', fg: '#f8fafc', bg: '#0f172a' },
]

const sizeOptions = [256, 384, 512, 1024]
const errorLevels: Array<{ value: QrErrorLevel; label: string; hint: string }> = [
  { value: 'L', label: 'L · 7%', hint: '最紧凑' },
  { value: 'M', label: 'M · 15%', hint: '默认推荐' },
  { value: 'Q', label: 'Q · 25%', hint: '较高容错' },
  { value: 'H', label: 'H · 30%', hint: 'Logo 推荐' },
]

let renderSeq = 0
async function updatePreview() {
  const seq = ++renderSeq
  await nextTick()
  const canvas = qrCanvasRef.value
  if (!canvas) return
  renderError.value = ''
  if (state.template === 'binary' && binaryParsed.value.error) {
    renderError.value = binaryParsed.value.error
    return
  }
  if (overCapacity.value) {
    renderError.value = `数据共 ${payloadBytes.value} B，超出 ${state.errorLevel} 级纠错上限（${maxByteCapacity.value} B），请缩减数据或切到更低纠错等级`
    return
  }
  try {
    await renderQrToCanvas(canvas, {
      text: activePayload.value,
      binaryData: activeBinaryBytes.value,
      size: state.size,
      margin: state.margin,
      errorCorrectionLevel: state.errorLevel,
      fgColor: state.fgColor,
      bgColor: state.bgColor,
      transparentBg: state.transparentBg,
      logoDataUrl: logoDataUrl.value,
      logoRatio: state.logoRatio,
    })
  } catch (err) {
    if (seq !== renderSeq) return
    renderError.value = err instanceof Error ? err.message : '二维码生成失败，请检查内容长度'
  }
}

watch(
  () => [
    state.mode,
    state.template,
    activePayload.value,
    activeBinaryBytes.value,
    binaryParsed.value.error,
    state.size,
    state.margin,
    state.errorLevel,
    state.fgColor,
    state.bgColor,
    state.transparentBg,
    state.logoRatio,
    logoDataUrl.value,
  ],
  () => {
    if (state.mode === 'generate') {
      void updatePreview()
    }
  },
  { immediate: true },
)

function fillBinarySample(kind: 'text' | 'frame' | 'random') {
  state.template = 'binary'
  if (kind === 'text') {
    binaryInputMode.value = 'text'
    binaryTextInput.value = 'Hello DevBox · 普通相机扫不出的二进制二维码'
  } else if (kind === 'frame') {
    binaryInputMode.value = 'hex'
    binaryHexInput.value = '44 45 56 42 00 01 80 FF DE AD BE EF CA FE BA BE'
  } else {
    binaryInputMode.value = 'hex'
    const buf = new Uint8Array(32)
    crypto.getRandomValues(buf)
    binaryHexInput.value = bytesToHex(buf, true)
  }
}

async function onBinaryFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 4096) {
    renderError.value = `文件体积为 ${file.size} B，超过 QR 二维码最大容量（2953 B）`
    binaryFileBytes.value = null
    binaryFileName.value = ''
    input.value = ''
    return
  }
  const ab = await file.arrayBuffer()
  binaryFileBytes.value = new Uint8Array(ab)
  binaryFileName.value = file.name
  input.value = ''
}

function clearBinaryFile() {
  binaryFileBytes.value = null
  binaryFileName.value = ''
}

function onLogoFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (!file.type.startsWith('image/')) return
  const reader = new FileReader()
  reader.onload = () => {
    logoDataUrl.value = typeof reader.result === 'string' ? reader.result : null
    if (logoDataUrl.value && state.errorLevel !== 'H') {
      state.errorLevel = 'H'
    }
  }
  reader.readAsDataURL(file)
  input.value = ''
}

function removeLogo() {
  logoDataUrl.value = null
}

function applyPreset(fg: string, bg: string) {
  state.fgColor = fg
  state.bgColor = bg
  state.transparentBg = false
}

function fillSample(kind: 'url' | 'json') {
  state.template = 'text'
  if (kind === 'url') {
    qrText.value = 'https://github.com/wuxinxi/DevBox'
  } else {
    qrText.value = JSON.stringify({ app: 'DevBox', env: 'prod', version: '1.0.0' })
  }
}

async function downloadPng() {
  const canvas = qrCanvasRef.value
  if (!canvas || !hasContent.value) return
  const blob = await canvasToPngBlob(canvas)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `qrcode-${state.size}px.png`
  a.click()
  URL.revokeObjectURL(url)
}

async function copyPng() {
  const canvas = qrCanvasRef.value
  if (!canvas || !hasContent.value) return
  try {
    const blob = await canvasToPngBlob(canvas)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    flashCopy('png')
  } catch {
    renderError.value = '当前浏览器不支持复制图片到剪贴板，请使用「下载 PNG」'
  }
}

async function downloadSvg() {
  if (!hasContent.value) return
  const svg = await generateQrSvg({
    text: activePayload.value,
    binaryData: activeBinaryBytes.value,
    size: state.size,
    margin: state.margin,
    errorCorrectionLevel: state.errorLevel,
    fgColor: state.fgColor,
    bgColor: state.bgColor,
    transparentBg: state.transparentBg,
    logoDataUrl: logoDataUrl.value,
    logoRatio: state.logoRatio,
  })
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'qrcode.svg'
  a.click()
  URL.revokeObjectURL(url)
}

async function copySvgCode() {
  if (!hasContent.value) return
  const svg = await generateQrSvg({
    text: activePayload.value,
    binaryData: activeBinaryBytes.value,
    size: state.size,
    margin: state.margin,
    errorCorrectionLevel: state.errorLevel,
    fgColor: state.fgColor,
    bgColor: state.bgColor,
    transparentBg: state.transparentBg,
    logoDataUrl: logoDataUrl.value,
    logoRatio: state.logoRatio,
  })
  await copyText(svg, 'svg')
}

async function copyText(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text)
    flashCopy(key)
  } catch {
    // ignore clipboard errors
  }
}

// ---------------- Scan / Decode Mode ----------------
const scanSource = ref<'image' | 'camera'>('image')
const scanFileInputRef = ref<HTMLInputElement | null>(null)
const decodeCanvasRef = ref<HTMLCanvasElement | null>(null)
const isDragging = ref(false)
const scanError = ref('')
const scanResult = ref<QrDecodeResult | null>(null)
const hasDecodedImage = ref(false)
const decodedImageMeta = ref<{ width: number; height: number } | null>(null)
const revealedSecrets = ref<Record<string, boolean>>({})
const binaryViewMode = ref<'text' | 'dump' | 'hex' | 'base64'>('dump')
const showRawHexForText = ref(false)
interface ScanHistoryItem {
  display: string
  copyValue: string
  label: string
  time: string
  kind: 'binary-text' | 'binary-raw' | 'text'
}

const MAX_SCAN_HISTORY = 20
const scanHistoryStore = usePersisted('tool:qr:history', {
  items: [] as ScanHistoryItem[],
})
scanHistoryStore.items = scanHistoryStore.items.filter((item) => !isOtpText(item.copyValue))
const scanHistory = computed(() => scanHistoryStore.items)

let currentObjectUrl: string | null = null
const lastDecodedImage = ref<HTMLImageElement | null>(null)

watch(
  () => [decodeCanvasRef.value, lastDecodedImage.value, scanResult.value] as const,
  ([canvas, img, res]) => {
    if (canvas && img && hasDecodedImage.value) {
      drawDecodeOverlay(canvas, img, res?.location ?? null)
    }
  },
  { flush: 'post' },
)

function recordHistory(res: QrDecodeResult) {
  if (isOtpText(res.decodedBinaryText ?? res.raw)) {
    binaryViewMode.value = res.decodedBinaryText ? 'text' : 'dump'
    return
  }
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  const hexSummary = bytesToHex(res.binaryData, true)
  const kind: ScanHistoryItem['kind'] =
    res.decodedBinaryText !== null ? 'binary-text' : res.isBinary ? 'binary-raw' : 'text'
  const display = res.decodedBinaryText
    ? `[二进制文本] ${res.decodedBinaryText}`
    : res.isBinary
      ? `[${res.binaryData.length} B] ${hexSummary}`
      : res.raw
  const copyValue = res.decodedBinaryText ?? (res.isBinary ? hexSummary : res.raw)
  const existingIdx = scanHistoryStore.items.findIndex((h) => h.copyValue === copyValue)
  if (existingIdx >= 0) scanHistoryStore.items.splice(existingIdx, 1)
  scanHistoryStore.items.unshift({ display, copyValue, label: res.parsed.label, time, kind })
  if (scanHistoryStore.items.length > MAX_SCAN_HISTORY) {
    scanHistoryStore.items.splice(MAX_SCAN_HISTORY)
  }
  binaryViewMode.value = res.decodedBinaryText ? 'text' : 'dump'
}

function removeHistoryItem(idx: number) {
  scanHistoryStore.items.splice(idx, 1)
}

function clearHistory() {
  scanHistoryStore.items.splice(0, scanHistoryStore.items.length)
}

function sendHistoryToGenerate(item: ScanHistoryItem) {
  if (item.kind === 'binary-text') {
    state.template = 'binary'
    binaryInputMode.value = 'text'
    binaryTextInput.value = item.copyValue
  } else if (item.kind === 'binary-raw') {
    state.template = 'binary'
    binaryInputMode.value = 'hex'
    binaryHexInput.value = item.copyValue
  } else {
    state.template = 'text'
    qrText.value = item.copyValue
  }
  state.mode = 'generate'
}

async function handleImageBlob(blob: Blob) {
  stopCamera()
  scanSource.value = 'image'
  scanError.value = ''
  revealedSecrets.value = {}

  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = null
  }

  try {
    const { result, image, objectUrl } = await decodeImageBlob(blob)
    currentObjectUrl = objectUrl
    lastDecodedImage.value = image
    hasDecodedImage.value = true
    decodedImageMeta.value = { width: image.naturalWidth, height: image.naturalHeight }
    scanResult.value = result
    await nextTick()
    if (decodeCanvasRef.value) {
      drawDecodeOverlay(decodeCanvasRef.value, image, result?.location ?? null)
    }
    if (result) {
      recordHistory(result)
    } else {
      scanError.value = '未在图片中识别到二维码，请尝试更清晰或裁剪后重试'
    }
  } catch {
    lastDecodedImage.value = null
    hasDecodedImage.value = false
    scanResult.value = null
    scanError.value = '图片解析失败，请确认文件为常见图片格式'
  }
}

function onScanFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleImageBlob(file)
  input.value = ''
}

function onDropImage(e: DragEvent) {
  isDragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file && file.type.startsWith('image/')) {
    void handleImageBlob(file)
  }
}

function clearScanImage() {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = null
  }
  lastDecodedImage.value = null
  hasDecodedImage.value = false
  decodedImageMeta.value = null
  scanResult.value = null
  scanError.value = ''
}

function onGlobalPaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of Array.from(items)) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        e.preventDefault()
        state.mode = 'scan'
        void handleImageBlob(file)
        return
      }
    }
  }
}

// ---------------- Live Camera Scanner ----------------
const videoRef = ref<HTMLVideoElement | null>(null)
const cameraActive = ref(false)
const cameraStarting = ref(false)
const cameraError = ref('')
const cameraDevices = ref<MediaDeviceInfo[]>([])
const selectedDeviceId = ref('')
const pauseOnScan = ref(true)

let mediaStream: MediaStream | null = null
let scanRafId = 0
let lastScanTs = 0
let offscreenCanvas: HTMLCanvasElement | null = null

const cameraSupported = computed(
  () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
)

async function refreshCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    cameraDevices.value = devices.filter((d) => d.kind === 'videoinput')
  } catch {
    cameraDevices.value = []
  }
}

async function startCamera(deviceId?: string) {
  if (!cameraSupported.value) {
    cameraError.value = '当前浏览器或非 HTTPS 环境不支持调用摄像头（localhost 与 HTTPS 下可用）'
    return
  }
  stopCamera()
  cameraError.value = ''
  cameraStarting.value = true

  try {
    const constraints: MediaStreamConstraints = {
      audio: false,
      video: deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    }
    mediaStream = await navigator.mediaDevices.getUserMedia(constraints)
    cameraActive.value = true
    await refreshCameras()
    const activeTrack = mediaStream.getVideoTracks()[0]
    const activeId = activeTrack?.getSettings().deviceId
    if (activeId) selectedDeviceId.value = activeId

    await nextTick()
    const video = videoRef.value
    if (!video) {
      stopCamera()
      return
    }
    video.srcObject = mediaStream
    await video.play()
    lastScanTs = 0
    scanRafId = requestAnimationFrame(scanVideoLoop)
  } catch (err) {
    stopCamera()
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      cameraError.value = '未获得摄像头权限，请在浏览器地址栏允许访问摄像头后重试'
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      cameraError.value = '未检测到可用摄像头设备'
    } else {
      cameraError.value = '无法启动摄像头，请确认未被其他应用占用'
    }
  } finally {
    cameraStarting.value = false
  }
}

function scanVideoLoop(ts: number) {
  if (!cameraActive.value) return
  const video = videoRef.value
  if (video && video.readyState >= 2 && video.videoWidth > 0 && ts - lastScanTs >= 120) {
    lastScanTs = ts
    if (!offscreenCanvas) offscreenCanvas = document.createElement('canvas')
    const maxW = 720
    const scale = Math.min(1, maxW / video.videoWidth)
    const w = Math.round(video.videoWidth * scale)
    const h = Math.round(video.videoHeight * scale)
    if (offscreenCanvas.width !== w || offscreenCanvas.height !== h) {
      offscreenCanvas.width = w
      offscreenCanvas.height = h
    }
    const ctx = offscreenCanvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(video, 0, 0, w, h)
      const frame = ctx.getImageData(0, 0, w, h)
      const res = decodeFrameData(frame)
      if (res) {
        scanResult.value = res
        scanError.value = ''
        revealedSecrets.value = {}
        recordHistory(res)
        if (pauseOnScan.value) {
          stopCamera()
          return
        }
      }
    }
  }
  scanRafId = requestAnimationFrame(scanVideoLoop)
}

function stopCamera() {
  if (scanRafId) {
    cancelAnimationFrame(scanRafId)
    scanRafId = 0
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) track.stop()
    mediaStream = null
  }
  if (videoRef.value) {
    videoRef.value.srcObject = null
  }
  cameraActive.value = false
}

function onCameraDeviceChange() {
  if (cameraActive.value && selectedDeviceId.value) {
    void startCamera(selectedDeviceId.value)
  }
}

watch(
  () => [state.mode, scanSource.value],
  ([mode, src]) => {
    if (mode !== 'scan' || src !== 'camera') {
      stopCamera()
    }
  },
)

function sendToGenerate(res: QrDecodeResult) {
  if (isOtpText(res.decodedBinaryText ?? res.raw)) {
    state.template = 'text'
    qrText.value = res.decodedBinaryText ?? res.raw
  } else if (res.decodedBinaryText !== null) {
    state.template = 'binary'
    binaryInputMode.value = 'text'
    binaryTextInput.value = res.decodedBinaryText
  } else if (res.isBinary) {
    state.template = 'binary'
    binaryInputMode.value = 'hex'
    binaryHexInput.value = bytesToHex(res.binaryData, true)
  } else {
    state.template = 'text'
    qrText.value = res.raw
  }
  state.mode = 'generate'
}

function downloadBinaryResult(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  const blob = new Blob([copy], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `qr-payload-${bytes.length}b.bin`
  a.click()
  URL.revokeObjectURL(url)
}

function isSafeHref(href?: string): boolean {
  return !!href && /^(https?:|mailto:|tel:)/i.test(href)
}

async function openTotp(value: string) {
  stopCamera()
  otpTransfer.send('totp', value)
  await router.push('/tool/totp')
}
function activateQr() {
  const incoming = otpTransfer.take('qr')
  if (incoming) {
    state.mode = incoming.mode ?? 'generate'
    if (incoming.mode !== 'scan') { state.template = 'text'; qrText.value = incoming.value }
  }
  window.addEventListener('paste', onGlobalPaste)
}
onMounted(activateQr)
onActivated(activateQr)
onDeactivated(() => { window.removeEventListener('paste', onGlobalPaste); stopCamera() })

onBeforeUnmount(() => {
  window.removeEventListener('paste', onGlobalPaste)
  stopCamera()
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = null
  }
})
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'generate', label: '生成二维码' },
          { value: 'scan', label: '本地扫码识别' },
        ]"
      />
      <span class="font-mono text-[0.6875rem] text-ink-3">
        {{ state.mode === 'generate' ? '100% 本地渲染 · 支持 Logo、二进制与矢量 SVG' : '支持 ⌘V 粘贴截图 · 本地图片 · 摄像头实时扫码' }}
      </span>
    </div>

    <!-- ==================== GENERATE MODE ==================== -->
    <div v-if="state.mode === 'generate'" class="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <!-- Left: Content & Style Config -->
      <div class="space-y-4 lg:col-span-7">
        <!-- Template Tabs & Form -->
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="tpl in [
                  { id: 'text', label: '文本 / 链接', icon: Type },
                  { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
                  { id: 'vcard', label: '电子名片', icon: Contact },
                  { id: 'contact', label: '邮箱 / 电话', icon: Mail },
                  { id: 'binary', label: '二进制 (Byte)', icon: Binary },
                ]"
                :key="tpl.id"
                class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[0.7813rem] font-medium transition-colors"
                :class="
                  state.template === tpl.id
                    ? 'border-accent/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="state.template = tpl.id as QrTemplateType"
              >
                <component :is="tpl.icon" :size="13" />
                {{ tpl.label }}
              </button>
            </div>

            <div v-if="state.template === 'text'" class="flex items-center gap-1.5">
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="fillSample('url')"
              >
                <Sparkles :size="11" /> 链接示例
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="fillSample('json')"
              >
                JSON 示例
              </button>
            </div>

            <div v-else-if="state.template === 'binary'" class="flex items-center gap-1.5">
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="fillBinarySample('text')"
              >
                <Sparkles :size="11" /> 文本示例
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="fillBinarySample('frame')"
              >
                协议帧 Hex
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="fillBinarySample('random')"
              >
                随机 32B
              </button>
            </div>
          </div>

          <!-- Text / URL -->
          <div v-if="state.template === 'text'">
            <textarea
              v-model="qrText"
              rows="4"
              class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.8125rem] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50"
              placeholder="输入任意文本、URL、JSON 或自定义协议字符串…"
            />
            <div class="mt-2 flex items-center justify-between text-[0.7188rem] text-ink-3">
              <span class="font-mono">{{ qrText.length }} 字符 · {{ payloadBytes }} B</span>
              <button v-if="isOtpText(qrText)" class="font-medium text-accent-ink hover:underline" @click="openTotp(qrText)">验证动态口令</button>
              <span v-if="payloadBytes > 1000" class="flex items-center gap-1 text-amber">
                <AlertTriangle :size="12" /> 内容较长，建议调大导出尺寸以提高扫码率
              </span>
            </div>
          </div>

          <!-- Wi-Fi -->
          <div v-else-if="state.template === 'wifi'" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">网络名称 (SSID) *</label>
              <input
                v-model="wifi.ssid"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="例如：Office-5G"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">加密方式</label>
              <select
                v-model="wifi.encryption"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
              >
                <option value="WPA">WPA / WPA2 / WPA3</option>
                <option value="WEP">WEP</option>
                <option value="nopass">无密码（开放网络）</option>
              </select>
            </div>
            <div v-if="wifi.encryption !== 'nopass'" class="sm:col-span-2">
              <label class="mb-1 block text-[0.75rem] text-ink-2">Wi-Fi 密码</label>
              <div class="relative">
                <input
                  v-model="wifi.password"
                  :type="showWifiPwd ? 'text' : 'password'"
                  class="w-full rounded-lg border border-line bg-surface-2 py-2 pl-3 pr-9 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                  placeholder="输入无线网络密码"
                />
                <button
                  type="button"
                  class="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
                  @click="showWifiPwd = !showWifiPwd"
                >
                  <EyeOff v-if="showWifiPwd" :size="15" />
                  <Eye v-else :size="15" />
                </button>
              </div>
            </div>
            <div class="sm:col-span-2">
              <ToggleSwitch v-model="wifi.hidden" label="隐藏 SSID 网络" />
            </div>
          </div>

          <!-- vCard -->
          <div v-else-if="state.template === 'vcard'" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">姓名 *</label>
              <input
                v-model="vcard.name"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="张三"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">手机号</label>
              <input
                v-model="vcard.phone"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="+86 138 0000 0000"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">公司 / 组织</label>
              <input
                v-model="vcard.org"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="TangRen Studio"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">职位</label>
              <input
                v-model="vcard.title"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="全栈工程师"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">邮箱</label>
              <input
                v-model="vcard.email"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="dev@example.com"
              />
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">个人主页 / 网址</label>
              <input
                v-model="vcard.url"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="https://example.com"
              />
            </div>
          </div>

          <!-- Contact -->
          <div v-else-if="state.template === 'contact'" class="space-y-3">
            <div class="flex flex-wrap gap-2">
              <button
                v-for="k in [
                  { id: 'mailto', label: '电子邮箱' },
                  { id: 'tel', label: '拨打电话' },
                  { id: 'sms', label: '发送短信' },
                ]"
                :key="k.id"
                class="rounded-lg border px-3 py-1 text-[0.75rem] transition-colors"
                :class="
                  contact.kind === k.id
                    ? 'border-accent/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="contact.kind = k.id as ContactPayload['kind']"
              >
                {{ k.label }}
              </button>
            </div>
            <div>
              <label class="mb-1 block text-[0.75rem] text-ink-2">
                {{ contact.kind === 'mailto' ? '收件人邮箱 *' : '手机 / 电话号码 *' }}
              </label>
              <input
                v-model="contact.target"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                :placeholder="contact.kind === 'mailto' ? 'hello@example.com' : '+86 138 0000 0000'"
              />
            </div>
            <div v-if="contact.kind === 'mailto'">
              <label class="mb-1 block text-[0.75rem] text-ink-2">邮件主题（可选）</label>
              <input
                v-model="contact.subject"
                class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="项目合作咨询"
              />
            </div>
            <div v-if="contact.kind !== 'tel'">
              <label class="mb-1 block text-[0.75rem] text-ink-2">预设正文（可选）</label>
              <textarea
                v-model="contact.body"
                rows="2"
                class="w-full resize-none rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-accent/50"
                placeholder="你好，…"
              />
            </div>
          </div>

          <!-- Binary (Raw Byte Mode) -->
          <div v-else class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="bm in [
                    { id: 'text', label: '文本转二进制' },
                    { id: 'hex', label: 'Hex 十六进制' },
                    { id: 'base64', label: 'Base64' },
                    { id: 'file', label: '上传小文件' },
                  ]"
                  :key="bm.id"
                  class="rounded-lg border px-2.5 py-1 text-[0.75rem] transition-colors"
                  :class="
                    binaryInputMode === bm.id
                      ? 'border-accent/40 bg-accent-soft text-accent-ink'
                      : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                  "
                  @click="binaryInputMode = bm.id as 'text' | 'hex' | 'base64' | 'file'"
                >
                  {{ bm.label }}
                </button>
              </div>
              <span class="font-mono text-[0.6875rem]" :class="overCapacity ? 'text-rose' : 'text-ink-3'">
                {{ payloadBytes }} / {{ maxByteCapacity }} B ({{ state.errorLevel }} 级上限)
              </span>
            </div>

            <div v-if="binaryInputMode === 'text'" class="space-y-2">
              <textarea
                v-model="binaryTextInput"
                rows="3"
                class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 text-[0.8125rem] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50"
                placeholder="直接输入任意文本（中英文、链接、密钥等），内部自动转为非 UTF-8 原始字节写入二维码…"
              />
              <div
                v-if="activeBinaryBytes && activeBinaryBytes.length"
                class="rounded-lg border border-line bg-surface-2/80 px-3 py-2"
              >
                <div class="mb-1 flex items-center justify-between">
                  <span class="font-mono text-[0.6875rem] text-ink-3">自动编码后的二进制字节 (Hex)</span>
                  <button
                    class="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-ink-2 hover:text-accent-ink"
                    @click="copyText(bytesToHex(activeBinaryBytes, true), 'bin-gen-hex')"
                  >
                    <Check v-if="copiedKey === 'bin-gen-hex'" :size="11" class="text-teal" />
                    <Copy v-else :size="11" />
                    {{ copiedKey === 'bin-gen-hex' ? '已复制' : '复制 Hex' }}
                  </button>
                </div>
                <p class="max-h-14 overflow-auto break-all font-mono text-[0.6875rem] text-ink-2">
                  {{ bytesToHex(activeBinaryBytes, true) }}
                </p>
              </div>
            </div>

            <div v-else-if="binaryInputMode === 'hex'">
              <textarea
                v-model="binaryHexInput"
                rows="4"
                class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.7813rem] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50"
                placeholder="输入十六进制字节，例如：44 45 56 42 00 01 80 FF DE AD BE EF（自动忽略空格、换行与 0x）"
              />
            </div>

            <div v-else-if="binaryInputMode === 'base64'">
              <textarea
                v-model="binaryBase64Input"
                rows="4"
                class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.7813rem] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50"
                placeholder="粘贴标准或 URL-safe Base64 字符串，将解码为原始字节写入 QR Byte 模式…"
              />
            </div>

            <div v-else>
              <input
                ref="binaryFileInputRef"
                type="file"
                class="hidden"
                @change="onBinaryFileChange"
              />
              <div
                v-if="!binaryFileBytes"
                class="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-line-2 bg-surface-2/60 p-6 text-center transition-colors hover:border-accent/50"
                @click="binaryFileInputRef?.click()"
              >
                <FileUp :size="22" class="mb-2 text-ink-3" />
                <p class="text-[0.8125rem] font-medium text-ink">点击选择任意二进制小文件</p>
                <p class="mt-1 text-[0.7188rem] text-ink-3">建议 ≤ {{ maxByteCapacity }} B（如小型密钥、证书、协议载荷）</p>
              </div>
              <div v-else class="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
                <div class="min-w-0">
                  <p class="truncate font-mono text-[0.7813rem] font-medium text-ink">{{ binaryFileName }}</p>
                  <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">{{ binaryFileBytes.length }} 字节</p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <button
                    class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                    @click="binaryFileInputRef?.click()"
                  >
                    更换
                  </button>
                  <button
                    class="rounded-lg border border-line bg-surface p-1.5 text-rose hover:border-rose/40"
                    @click="clearBinaryFile"
                  >
                    <Trash2 :size="13" />
                  </button>
                </div>
              </div>
            </div>

            <!-- Capacity Progress Bar -->
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                class="h-full rounded-full transition-all"
                :class="overCapacity ? 'bg-rose' : payloadBytes / maxByteCapacity > 0.8 ? 'bg-amber' : 'bg-teal'"
                :style="{ width: `${Math.min(100, Math.round((payloadBytes / maxByteCapacity) * 100))}%` }"
              />
            </div>

            <p class="rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[0.7188rem] leading-relaxed text-ink-3">
              以 QR Byte 模式直接写入原始字节（<code class="font-mono">0x00–0xFF</code>）。当包含非 UTF-8 字节或控制字符时，普通手机相机/微信无法识别，可通过本工具「本地扫码识别」无损还原。
            </p>
          </div>

          <!-- Encoded protocol preview for structured templates -->
          <div
            v-if="state.template !== 'text' && activePayload"
            class="mt-3 rounded-lg border border-line bg-surface-2 px-3 py-2"
          >
            <div class="mb-1 flex items-center justify-between">
              <span class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">
                编码内容预览 · {{ payloadBytes }} B
              </span>
              <button
                class="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-ink-2 hover:text-accent-ink"
                @click="copyText(activePayload, 'payload')"
              >
                <Check v-if="copiedKey === 'payload'" :size="11" class="text-teal" />
                <Copy v-else :size="11" />
                {{ copiedKey === 'payload' ? '已复制' : '复制' }}
              </button>
            </div>
            <pre class="max-h-20 overflow-auto whitespace-pre-wrap break-all font-mono text-[0.7188rem] text-ink-2">{{ activePayload }}</pre>
          </div>
        </section>

        <!-- Appearance & Error Correction -->
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h3 class="mb-4 font-display text-[0.875rem] font-bold tracking-tight">样式与容错参数</h3>

          <div class="space-y-4">
            <!-- Error Correction -->
            <div>
              <div class="mb-1.5 flex items-center justify-between">
                <span class="text-[0.75rem] font-medium text-ink-2">纠错等级（容错率）</span>
                <button
                  v-if="logoDataUrl && state.errorLevel !== 'H'"
                  class="inline-flex items-center gap-1 rounded-md bg-amber/15 px-2 py-0.5 text-[0.6875rem] font-medium text-amber"
                  @click="state.errorLevel = 'H'"
                >
                  <AlertTriangle :size="11" /> 含 Logo 建议切到 H 级
                </button>
              </div>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button
                  v-for="lv in errorLevels"
                  :key="lv.value"
                  class="rounded-lg border px-2.5 py-2 text-left transition-colors"
                  :class="
                    state.errorLevel === lv.value
                      ? 'border-accent/50 bg-accent-soft text-accent-ink'
                      : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                  "
                  @click="state.errorLevel = lv.value"
                >
                  <div class="font-mono text-[0.7813rem] font-semibold">{{ lv.label }}</div>
                  <div class="text-[0.6875rem] opacity-75">{{ lv.hint }}</div>
                </button>
              </div>
            </div>

            <!-- Size & Margin -->
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span class="mb-1.5 block text-[0.75rem] font-medium text-ink-2">导出尺寸</span>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="sz in sizeOptions"
                    :key="sz"
                    class="rounded-lg border px-2.5 py-1.5 font-mono text-[0.75rem] transition-colors"
                    :class="
                      state.size === sz
                        ? 'border-accent/50 bg-accent-soft text-accent-ink'
                        : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                    "
                    @click="state.size = sz"
                  >
                    {{ sz }}px
                  </button>
                </div>
              </div>

              <div>
                <div class="mb-1.5 flex items-center justify-between text-[0.75rem]">
                  <span class="font-medium text-ink-2">静区边距 (Quiet Zone)</span>
                  <span class="font-mono text-ink-3">{{ state.margin }} 模块</span>
                </div>
                <input
                  v-model.number="state.margin"
                  type="range"
                  min="0"
                  max="6"
                  step="1"
                  class="w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            <!-- Colors -->
            <div class="space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-[0.75rem] font-medium text-ink-2">前景色 / 背景色</span>
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    v-for="p in colorPresets"
                    :key="p.name"
                    class="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    :title="p.name"
                    @click="applyPreset(p.fg, p.bg)"
                  >
                    <span
                      class="h-2.5 w-2.5 rounded-full border border-black/15"
                      :style="{ background: p.fg }"
                    />
                    {{ p.name }}
                  </button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-3">
                <label class="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem]">
                  <input v-model="state.fgColor" type="color" class="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0" />
                  <span class="text-ink-3">前景</span>
                  <span class="font-mono text-ink">{{ state.fgColor }}</span>
                </label>

                <label
                  class="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem]"
                  :class="{ 'opacity-45': state.transparentBg }"
                >
                  <input
                    v-model="state.bgColor"
                    type="color"
                    :disabled="state.transparentBg"
                    class="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span class="text-ink-3">背景</span>
                  <span class="font-mono text-ink">{{ state.bgColor }}</span>
                </label>

                <ToggleSwitch v-model="state.transparentBg" label="透明背景" />
              </div>
            </div>

            <!-- Center Logo -->
            <div class="rounded-xl border border-line bg-surface-2/60 p-3.5">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <div
                    class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface"
                  >
                    <img v-if="logoDataUrl" :src="logoDataUrl" alt="Logo" class="h-full w-full object-cover" />
                    <ImagePlus v-else :size="18" class="text-ink-3" />
                  </div>
                  <div>
                    <p class="text-[0.7813rem] font-medium text-ink">中心 Logo（可选）</p>
                    <p class="text-[0.6875rem] text-ink-3">自动加白底圆角边框并切换 H 级容错</p>
                  </div>
                </div>

                <div class="flex items-center gap-2">
                  <input
                    ref="logoInputRef"
                    type="file"
                    accept="image/*"
                    class="hidden"
                    @change="onLogoFileChange"
                  />
                  <button
                    class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                    @click="logoInputRef?.click()"
                  >
                    <Upload :size="13" />
                    {{ logoDataUrl ? '更换 Logo' : '上传图片' }}
                  </button>
                  <button
                    v-if="logoDataUrl"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-rose hover:border-rose/40"
                    @click="removeLogo"
                  >
                    <Trash2 :size="13" />
                  </button>
                </div>
              </div>

              <div v-if="logoDataUrl" class="mt-3 flex items-center gap-3">
                <span class="shrink-0 text-[0.7188rem] text-ink-2">Logo 占比</span>
                <input
                  v-model.number="state.logoRatio"
                  type="range"
                  min="0.14"
                  max="0.24"
                  step="0.01"
                  class="flex-1 accent-[var(--accent)]"
                />
                <span class="w-10 text-right font-mono text-[0.7188rem] text-ink-3">
                  {{ Math.round(state.logoRatio * 100) }}%
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Right: Preview & Export -->
      <div class="lg:col-span-5">
        <section class="sticky top-6 rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="mb-4 flex items-center justify-between">
            <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
              <QrCode :size="15" class="text-accent" />
              实时预览
            </h3>
            <span class="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[0.6875rem] text-ink-3">
              {{ state.errorLevel }} · {{ state.size }}×{{ state.size }}
            </span>
          </div>

          <div
            class="flex min-h-[290px] items-center justify-center rounded-xl border border-line p-5"
            :class="state.transparentBg ? 'qr-checkerboard' : 'bg-surface-2'"
          >
            <div v-if="!hasContent && !renderError" class="text-center text-[0.8125rem] text-ink-3">
              <QrCode :size="36" class="mx-auto mb-2 opacity-30" />
              请输入内容以生成二维码
            </div>
            <div v-else-if="renderError" class="max-w-xs text-center text-[0.7813rem] text-rose">
              <AlertTriangle :size="24" class="mx-auto mb-2" />
              {{ renderError }}
            </div>
            <canvas
              v-show="hasContent && !renderError"
              ref="qrCanvasRef"
              class="aspect-square h-auto w-full max-w-[280px] rounded-lg shadow-sm"
            />
          </div>

          <div class="mt-4 grid grid-cols-2 gap-2">
            <button
              :disabled="!hasContent || !!renderError"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-[0.8125rem] font-medium text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              @click="downloadPng"
            >
              <Download :size="14" />
              下载 PNG
            </button>
            <button
              :disabled="!hasContent || !!renderError"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[0.8125rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-45"
              @click="copyPng"
            >
              <Check v-if="copiedKey === 'png'" :size="14" class="text-teal" />
              <Copy v-else :size="14" />
              {{ copiedKey === 'png' ? '已复制图片' : '复制图片' }}
            </button>
            <button
              :disabled="!hasContent || !!renderError"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-45"
              @click="downloadSvg"
            >
              <Download :size="13" />
              导出 SVG
            </button>
            <button
              :disabled="!hasContent || !!renderError"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-45"
              @click="copySvgCode"
            >
              <Check v-if="copiedKey === 'svg'" :size="13" class="text-teal" />
              <FileCode2 v-else :size="13" />
              {{ copiedKey === 'svg' ? '已复制 SVG' : '复制 SVG 代码' }}
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- ==================== SCAN / DECODE MODE ==================== -->
    <div v-else class="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <!-- Left: Image Upload / Camera -->
      <div class="space-y-4 lg:col-span-6">
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <button
                class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[0.7813rem] font-medium transition-colors"
                :class="
                  scanSource === 'image'
                    ? 'border-accent/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="scanSource = 'image'"
              >
                <ImagePlus :size="14" />
                上传 / 粘贴图片
              </button>
              <button
                class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[0.7813rem] font-medium transition-colors"
                :class="
                  scanSource === 'camera'
                    ? 'border-accent/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="scanSource = 'camera'"
              >
                <Camera :size="14" />
                摄像头扫码
              </button>
            </div>

            <button
              v-if="scanSource === 'image' && hasDecodedImage"
              class="inline-flex items-center gap-1 text-[0.75rem] text-ink-3 hover:text-rose"
              @click="clearScanImage"
            >
              <Trash2 :size="13" /> 清除图片
            </button>
          </div>

          <!-- Image Upload / Drop / Preview -->
          <div v-if="scanSource === 'image'">
            <input
              ref="scanFileInputRef"
              type="file"
              accept="image/*"
              class="hidden"
              @change="onScanFileChange"
            />

            <div
              v-if="!hasDecodedImage"
              class="flex min-h-[290px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors"
              :class="
                isDragging
                  ? 'border-accent bg-accent-soft/50'
                  : 'border-line-2 bg-surface-2/60 hover:border-accent/50'
              "
              @click="scanFileInputRef?.click()"
              @dragover.prevent="isDragging = true"
              @dragleave.prevent="isDragging = false"
              @drop.prevent="onDropImage"
            >
              <span class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
                <ScanLine :size="22" />
              </span>
              <p class="text-[0.875rem] font-medium text-ink">拖拽二维码图片到这里，或点击选择文件</p>
              <p class="mt-1.5 text-[0.75rem] text-ink-3">
                支持直接按 <kbd class="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem]">⌘V / Ctrl+V</kbd> 粘贴截图即刻识别
              </p>
            </div>

            <div v-else class="space-y-3">
              <div
                class="relative flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-2 p-3"
                @dragover.prevent="isDragging = true"
                @dragleave.prevent="isDragging = false"
                @drop.prevent="onDropImage"
              >
                <canvas ref="decodeCanvasRef" class="max-h-[340px] max-w-full rounded-lg object-contain" />
              </div>
              <div class="flex items-center justify-between text-[0.7188rem] text-ink-3">
                <span v-if="decodedImageMeta" class="font-mono">
                  原图 {{ decodedImageMeta.width }} × {{ decodedImageMeta.height }}
                </span>
                <button
                  class="inline-flex items-center gap-1 font-medium text-accent-ink hover:underline"
                  @click="scanFileInputRef?.click()"
                >
                  <Upload :size="12" /> 更换图片
                </button>
              </div>
            </div>
          </div>

          <!-- Camera Scanner -->
          <div v-else class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <button
                  v-if="!cameraActive"
                  :disabled="cameraStarting"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-[0.7813rem] font-medium text-white hover:opacity-90 disabled:opacity-50"
                  @click="startCamera(selectedDeviceId || undefined)"
                >
                  <Camera :size="14" />
                  {{ cameraStarting ? '正在启动…' : '开启摄像头' }}
                </button>
                <button
                  v-else
                  class="inline-flex items-center gap-1.5 rounded-lg border border-rose/40 bg-rose/10 px-3.5 py-1.5 text-[0.7813rem] font-medium text-rose hover:bg-rose/15"
                  @click="stopCamera"
                >
                  <CameraOff :size="14" />
                  停止扫描
                </button>

                <select
                  v-if="cameraDevices.length > 1"
                  v-model="selectedDeviceId"
                  class="max-w-[180px] rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem] text-ink outline-none"
                  @change="onCameraDeviceChange"
                >
                  <option v-for="(d, idx) in cameraDevices" :key="d.deviceId" :value="d.deviceId">
                    {{ d.label || `摄像头 ${idx + 1}` }}
                  </option>
                </select>
              </div>

              <ToggleSwitch v-model="pauseOnScan" label="扫到即停" />
            </div>

            <div class="relative flex min-h-[290px] items-center justify-center overflow-hidden rounded-xl border border-line bg-black/90">
              <video
                v-show="cameraActive"
                ref="videoRef"
                autoplay
                playsinline
                muted
                class="max-h-[360px] w-full object-cover"
              />

              <!-- Scanning Reticle Overlay -->
              <div v-if="cameraActive" class="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div class="relative h-48 w-48 rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
                  <div class="qr-scan-line absolute left-2 right-2 h-0.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                </div>
              </div>

              <div v-if="!cameraActive" class="p-6 text-center text-white/75">
                <Camera :size="34" class="mx-auto mb-2.5 opacity-50" />
                <p class="text-[0.8125rem]">点击「开启摄像头」即可对准二维码实时识别</p>
                <p class="mt-1 text-[0.7188rem] text-white/45">画面仅在本地内存中解码，不录制、不上传</p>
              </div>
            </div>

            <p v-if="cameraError" class="flex items-center gap-1.5 rounded-lg border border-rose/30 bg-rose/10 px-3 py-2 text-[0.75rem] text-rose">
              <AlertTriangle :size="14" class="shrink-0" />
              {{ cameraError }}
            </p>
          </div>

          <p
            v-if="scanError"
            class="mt-3 flex items-center gap-1.5 rounded-lg border border-amber/30 bg-amber/10 px-3 py-2 text-[0.75rem] text-amber"
          >
            <AlertTriangle :size="14" class="shrink-0" />
            {{ scanError }}
          </p>
        </section>
      </div>

      <!-- Right: Decoded Result & History -->
      <div class="space-y-4 lg:col-span-6">
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="mb-4 flex items-center justify-between gap-2">
            <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
              <ScanLine :size="15" class="text-teal" />
              识别结果
            </h3>
            <span
              v-if="scanResult"
              class="rounded-full border border-teal/30 bg-teal-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-teal"
            >
              {{ scanResult.parsed.label }}
            </span>
          </div>

          <div v-if="!scanResult" class="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface-2/40 p-6 text-center">
            <QrCode :size="32" class="mb-2 text-ink-3 opacity-35" />
            <p class="text-[0.8125rem] text-ink-2">等待识别二维码</p>
            <p class="mt-1 text-[0.7188rem] text-ink-3">支持自动解析链接、Wi-Fi、2FA 令牌、电子名片与 JSON</p>
          </div>

          <div v-else class="space-y-4">
            <button v-if="isOtpText(scanResult.decodedBinaryText ?? scanResult.raw)" class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white" @click="openTotp(scanResult.decodedBinaryText ?? scanResult.raw)"><ArrowRightLeft :size="14" />验证动态口令</button>
            <p v-if="isOtpText(scanResult.decodedBinaryText ?? scanResult.raw)" class="text-[0.7188rem] text-ink-3">此配置包含 Secret，不保存到扫码历史。</p>
            <!-- Structured Fields -->
            <div v-if="scanResult.parsed.fields?.length" class="space-y-2">
              <div
                v-for="(f, idx) in scanResult.parsed.fields"
                :key="`${f.label}-${idx}`"
                class="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5"
              >
                <div class="min-w-0 flex-1">
                  <div class="text-[0.6875rem] text-ink-3">{{ f.label }}</div>
                  <div class="mt-0.5 truncate font-mono text-[0.8125rem] font-medium text-ink">
                    {{ f.secret && !revealedSecrets[f.label] ? '••••••••••••' : f.value }}
                  </div>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    v-if="f.secret"
                    class="rounded-md border border-line bg-surface p-1.5 text-ink-3 hover:text-ink"
                    :title="revealedSecrets[f.label] ? '隐藏' : '显示'"
                    @click="revealedSecrets[f.label] = !revealedSecrets[f.label]"
                  >
                    <EyeOff v-if="revealedSecrets[f.label]" :size="13" />
                    <Eye v-else :size="13" />
                  </button>
                  <button
                    v-if="f.copyable"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                    @click="copyText(f.value, `field-${idx}`)"
                  >
                    <Check v-if="copiedKey === `field-${idx}`" :size="12" class="text-teal" />
                    <Copy v-else :size="12" />
                    {{ copiedKey === `field-${idx}` ? '已复制' : '复制' }}
                  </button>
                </div>
              </div>
            </div>

            <!-- Binary Payload Viewer -->
            <div v-if="scanResult.isBinary" class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                  <button
                    v-if="scanResult.decodedBinaryText !== null"
                    class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                    :class="
                      binaryViewMode === 'text'
                        ? 'border-accent/40 bg-accent-soft text-accent-ink'
                        : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                    "
                    @click="binaryViewMode = 'text'"
                  >
                    还原文本
                  </button>
                  <button
                    v-for="m in [
                      { id: 'dump', label: 'Hex Dump' },
                      { id: 'hex', label: '纯 Hex' },
                      { id: 'base64', label: 'Base64' },
                    ]"
                    :key="m.id"
                    class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                    :class="
                      binaryViewMode === m.id
                        ? 'border-accent/40 bg-accent-soft text-accent-ink'
                        : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                    "
                    @click="binaryViewMode = m.id as 'text' | 'dump' | 'hex' | 'base64'"
                  >
                    {{ m.label }}
                  </button>
                </div>
                <span class="font-mono text-[0.6875rem] text-ink-3">{{ scanResult.binaryData.length }} 字节</span>
              </div>

              <pre
                v-if="binaryViewMode === 'text' && scanResult.decodedBinaryText !== null"
                class="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-teal/30 bg-teal-soft/40 p-3.5 text-[0.8125rem] leading-relaxed text-ink"
              >{{ scanResult.decodedBinaryText }}</pre>
              <pre
                v-else
                class="max-h-56 overflow-auto whitespace-pre rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink"
              >{{
                binaryViewMode === 'dump'
                  ? formatHexDump(scanResult.binaryData)
                  : binaryViewMode === 'hex'
                    ? bytesToHex(scanResult.binaryData, true)
                    : bytesToBase64(scanResult.binaryData)
              }}</pre>

              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-if="scanResult.decodedBinaryText !== null"
                  class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white hover:opacity-90"
                  @click="copyText(scanResult.decodedBinaryText, 'bin-text')"
                >
                  <Check v-if="copiedKey === 'bin-text'" :size="13" />
                  <Copy v-else :size="13" />
                  {{ copiedKey === 'bin-text' ? '已复制原文' : '复制原文' }}
                </button>

                <button
                  class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[0.7813rem] font-medium transition-colors"
                  :class="
                    scanResult.decodedBinaryText !== null
                      ? 'border border-line bg-surface-2 text-ink hover:border-accent/40 hover:text-accent-ink'
                      : 'bg-accent text-white hover:opacity-90'
                  "
                  @click="copyText(bytesToHex(scanResult.binaryData, true), 'bin-hex')"
                >
                  <Check v-if="copiedKey === 'bin-hex'" :size="13" />
                  <Copy v-else :size="13" />
                  {{ copiedKey === 'bin-hex' ? '已复制 Hex' : '复制 Hex' }}
                </button>

                <button
                  class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink"
                  @click="copyText(bytesToBase64(scanResult.binaryData), 'bin-b64')"
                >
                  <Check v-if="copiedKey === 'bin-b64'" :size="13" class="text-teal" />
                  <Copy v-else :size="13" />
                  {{ copiedKey === 'bin-b64' ? '已复制 Base64' : '复制 Base64' }}
                </button>

                <button
                  class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink"
                  @click="downloadBinaryResult(scanResult.binaryData)"
                >
                  <Download :size="13" />
                  下载 .bin
                </button>

                <button
                  class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                  @click="sendToGenerate(scanResult)"
                >
                  <ArrowRightLeft :size="13" />
                  带入二进制编辑
                </button>

                <button
                  v-if="scanSource === 'camera' && !cameraActive"
                  class="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-teal/35 bg-teal-soft px-3.5 py-2 text-[0.7813rem] font-medium text-teal hover:opacity-90"
                  @click="startCamera(selectedDeviceId || undefined)"
                >
                  <RefreshCw :size="13" />
                  继续扫码
                </button>
              </div>
            </div>

            <!-- Text / Structured Content -->
            <template v-else>
              <div>
                <div class="mb-1.5 flex items-center justify-between">
                  <span class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">
                    {{ showRawHexForText ? '原始字节 (Hex Dump)' : '原始内容' }}
                  </span>
                  <div class="flex items-center gap-2.5">
                    <button
                      class="font-mono text-[0.6875rem] text-ink-3 hover:text-accent-ink"
                      @click="showRawHexForText = !showRawHexForText"
                    >
                      {{ showRawHexForText ? '切回文本' : '查看 Hex' }}
                    </button>
                    <span class="font-mono text-[0.6875rem] text-ink-3">
                      {{ showRawHexForText ? `${scanResult.binaryData.length} B` : `${scanResult.raw.length} 字符` }}
                    </span>
                  </div>
                </div>
                <pre
                  v-if="showRawHexForText"
                  class="max-h-48 overflow-auto whitespace-pre rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink"
                >{{ formatHexDump(scanResult.binaryData) }}</pre>
                <pre
                  v-else
                  class="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.7813rem] leading-relaxed text-ink"
                >{{ scanResult.raw }}</pre>
              </div>

              <!-- Actions -->
              <div class="flex flex-wrap items-center gap-2">
                <button
                  class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white hover:opacity-90"
                  @click="copyText(scanResult.raw, 'raw')"
                >
                  <Check v-if="copiedKey === 'raw'" :size="13" />
                  <Copy v-else :size="13" />
                  {{ copiedKey === 'raw' ? '已复制全文' : '复制全文' }}
                </button>

                <a
                  v-if="isSafeHref(scanResult.parsed.href)"
                  :href="scanResult.parsed.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink"
                >
                  <ExternalLink :size="13" />
                  打开链接
                </a>

                <button
                  class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                  @click="sendToGenerate(scanResult)"
                >
                  <ArrowRightLeft :size="13" />
                  带入生成编辑
                </button>

                <button
                  v-if="scanSource === 'camera' && !cameraActive"
                  class="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-teal/35 bg-teal-soft px-3.5 py-2 text-[0.7813rem] font-medium text-teal hover:opacity-90"
                  @click="startCamera(selectedDeviceId || undefined)"
                >
                  <RefreshCw :size="13" />
                  继续扫码
                </button>
              </div>
            </template>
          </div>
        </section>

        <!-- Local Persisted History -->
        <section v-if="scanHistory.length" class="rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-2.5 flex items-center justify-between">
            <h4 class="flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">
              <History :size="12" /> 本地识别记录
              <span class="rounded-full bg-surface-2 px-1.5 py-0.5 text-[0.6875rem]">{{ scanHistory.length }} / {{ MAX_SCAN_HISTORY }}</span>
            </h4>
            <button class="text-[0.6875rem] text-ink-3 hover:text-rose" @click="clearHistory">清空</button>
          </div>
          <div class="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
            <div
              v-for="(item, idx) in scanHistory"
              :key="`${item.time}-${idx}`"
              class="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/70 px-3 py-2 text-[0.75rem]"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3">{{ item.label }}</span>
                  <span class="font-mono text-[0.6875rem] text-ink-3">{{ item.time }}</span>
                </div>
                <p class="mt-0.5 truncate font-mono text-ink">{{ item.display }}</p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <button
                  class="rounded-md border border-line bg-surface px-2 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                  @click="copyText(item.copyValue, `hist-${idx}`)"
                >
                  {{ copiedKey === `hist-${idx}` ? '已复制' : '复制' }}
                </button>
                <button
                  class="rounded-md border border-line bg-surface p-1 text-ink-3 hover:border-accent/40 hover:text-accent-ink"
                  title="带入生成编辑"
                  @click="sendHistoryToGenerate(item)"
                >
                  <ArrowRightLeft :size="12" />
                </button>
                <button
                  class="rounded-md border border-line bg-surface p-1 text-ink-3 hover:border-rose/40 hover:text-rose"
                  title="删除记录"
                  @click="removeHistoryItem(idx)"
                >
                  <Trash2 :size="12" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </ToolShell>
</template>

<style scoped>
.qr-checkerboard {
  background-color: #f8fafc;
  background-image:
    linear-gradient(45deg, #e2e8f0 25%, transparent 25%),
    linear-gradient(-45deg, #e2e8f0 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e2e8f0 75%),
    linear-gradient(-45deg, transparent 75%, #e2e8f0 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.qr-scan-line {
  animation: qrScanMove 2s ease-in-out infinite;
}

@keyframes qrScanMove {
  0%, 100% {
    top: 10%;
    opacity: 0.7;
  }
  50% {
    top: 88%;
    opacity: 1;
  }
}
</style>
