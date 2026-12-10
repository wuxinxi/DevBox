/**
 * Minimal, spec-compliant MQTT 3.1.1 over WebSocket client (zero dependencies).
 * Supports CONNECT, CONNACK, PUBLISH (QoS 0 & 1), PUBACK, SUBSCRIBE, SUBACK,
 * UNSUBSCRIBE, UNSUBACK, PINGREQ, PINGRESP, DISCONNECT.
 */

export type MqttQos = 0 | 1

export interface MqttConnectOptions {
  url: string
  clientId: string
  username?: string
  password?: string
  keepAlive?: number
  cleanSession?: boolean
}

export interface MqttIncomingMessage {
  topic: string
  payload: string
  qos: number
  retain: boolean
  bytes: number
}

export interface MqttClientCallbacks {
  onConnect?: () => void
  onMessage?: (msg: MqttIncomingMessage) => void
  onSystem?: (text: string) => void
  onError?: (err: string) => void
  onClose?: (reason: string) => void
}

const enc = new TextEncoder()
const dec = new TextDecoder()

const CONNACK_ERRORS: Record<number, string> = {
  1: '连接被拒绝：不支持的协议版本',
  2: '连接被拒绝：Client ID 不合法',
  3: '连接被拒绝：Broker 服务不可用',
  4: '连接被拒绝：用户名或密码错误',
  5: '连接被拒绝：未授权访问',
}

export function encodeRemainingLength(len: number): Uint8Array {
  const bytes: number[] = []
  let x = len
  do {
    let encodedByte = x % 128
    x = Math.floor(x / 128)
    if (x > 0) encodedByte |= 128
    bytes.push(encodedByte)
  } while (x > 0)
  return new Uint8Array(bytes)
}

export function decodeRemainingLength(buf: Uint8Array, offset: number): { value: number; bytesRead: number } | null {
  let multiplier = 1
  let value = 0
  let bytesRead = 0
  while (true) {
    if (offset + bytesRead >= buf.length) return null
    const encodedByte = buf[offset + bytesRead]!
    value += (encodedByte & 127) * multiplier
    bytesRead++
    if ((encodedByte & 128) === 0) break
    multiplier *= 128
    if (bytesRead > 4) throw new Error('Malformed MQTT remaining length')
  }
  return { value, bytesRead }
}

function encodeUtf8String(str: string): Uint8Array {
  const raw = enc.encode(str)
  const out = new Uint8Array(2 + raw.length)
  out[0] = (raw.length >> 8) & 0xff
  out[1] = raw.length & 0xff
  out.set(raw, 2)
  return out
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

export function buildConnectPacket(opts: MqttConnectOptions): Uint8Array {
  const keepAlive = opts.keepAlive ?? 30
  const cleanSession = opts.cleanSession ?? true
  const hasUser = Boolean(opts.username && opts.username.length > 0)
  const hasPass = Boolean(opts.password && opts.password.length > 0)

  let connectFlags = 0
  if (cleanSession) connectFlags |= 0x02
  if (hasUser) connectFlags |= 0x80
  if (hasPass) connectFlags |= 0x40

  // Variable header: Protocol Name "MQTT", Level 4 (3.1.1), Flags, KeepAlive
  const varHeader = new Uint8Array([
    0x00, 0x04, 0x4d, 0x51, 0x54, 0x54,
    0x04,
    connectFlags,
    (keepAlive >> 8) & 0xff,
    keepAlive & 0xff,
  ])

  const payloadParts: Uint8Array[] = [encodeUtf8String(opts.clientId)]
  if (hasUser) payloadParts.push(encodeUtf8String(opts.username!))
  if (hasPass) payloadParts.push(encodeUtf8String(opts.password!))

  const body = concatBytes(varHeader, ...payloadParts)
  return concatBytes(new Uint8Array([0x10]), encodeRemainingLength(body.length), body)
}

export function buildSubscribePacket(packetId: number, topic: string, qos: MqttQos): Uint8Array {
  const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])
  const topicBytes = encodeUtf8String(topic)
  const qosByte = new Uint8Array([qos])
  const body = concatBytes(varHeader, topicBytes, qosByte)
  return concatBytes(new Uint8Array([0x82]), encodeRemainingLength(body.length), body)
}

export function buildUnsubscribePacket(packetId: number, topic: string): Uint8Array {
  const varHeader = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])
  const topicBytes = encodeUtf8String(topic)
  const body = concatBytes(varHeader, topicBytes)
  return concatBytes(new Uint8Array([0xa2]), encodeRemainingLength(body.length), body)
}

export function buildPublishPacket(
  topic: string,
  payload: string,
  qos: MqttQos,
  retain: boolean,
  packetId?: number,
): Uint8Array {
  const headerByte = 0x30 | ((qos & 0x03) << 1) | (retain ? 0x01 : 0x00)
  const topicBytes = encodeUtf8String(topic)
  const payloadBytes = enc.encode(payload)
  const parts: Uint8Array[] = [topicBytes]
  if (qos > 0) {
    const pid = packetId ?? 1
    parts.push(new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]))
  }
  parts.push(payloadBytes)
  const body = concatBytes(...parts)
  return concatBytes(new Uint8Array([headerByte]), encodeRemainingLength(body.length), body)
}

export function buildPubackPacket(packetId: number): Uint8Array {
  return new Uint8Array([0x40, 0x02, (packetId >> 8) & 0xff, packetId & 0xff])
}

export function buildPingreqPacket(): Uint8Array {
  return new Uint8Array([0xc0, 0x00])
}

export function buildDisconnectPacket(): Uint8Array {
  return new Uint8Array([0xe0, 0x00])
}

export interface ParsedMqttPacket {
  type: number
  flags: number
  payload: Uint8Array
}

export function parsePublishPayload(flags: number, body: Uint8Array): {
  topic: string
  payload: string
  qos: number
  retain: boolean
  packetId?: number
  bytes: number
} {
  const qos = (flags >> 1) & 0x03
  const retain = Boolean(flags & 0x01)
  const topicLen = ((body[0] ?? 0) << 8) | (body[1] ?? 0)
  const topic = dec.decode(body.subarray(2, 2 + topicLen))
  let offset = 2 + topicLen
  let packetId: number | undefined
  if (qos > 0) {
    packetId = ((body[offset] ?? 0) << 8) | (body[offset + 1] ?? 0)
    offset += 2
  }
  const msgBytes = body.subarray(offset)
  return {
    topic,
    payload: dec.decode(msgBytes),
    qos,
    retain,
    packetId,
    bytes: msgBytes.length,
  }
}

export class BrowserMqttClient {
  private ws: WebSocket | null = null
  private recvBuf: Uint8Array = new Uint8Array(0)
  private nextPacketId = 1
  private pingTimer: number | null = null
  private connected = false
  private closedByUser = false
  private opts: MqttConnectOptions
  private cbs: MqttClientCallbacks

  constructor(opts: MqttConnectOptions, cbs: MqttClientCallbacks) {
    this.opts = opts
    this.cbs = cbs
  }

  private allocPacketId(): number {
    const id = this.nextPacketId
    this.nextPacketId = this.nextPacketId >= 65535 ? 1 : this.nextPacketId + 1
    return id
  }

  connect() {
    this.closedByUser = false
    try {
      this.ws = new WebSocket(this.opts.url, 'mqtt')
      this.ws.binaryType = 'arraybuffer'
    } catch (err) {
      this.cbs.onError?.(err instanceof Error ? err.message : '无法创建 WebSocket 连接')
      return
    }

    this.ws.onopen = () => {
      const pkt = buildConnectPacket(this.opts)
      this.ws?.send(pkt)
    }

    this.ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return
      const chunk = new Uint8Array(ev.data)
      this.recvBuf = concatBytes(this.recvBuf, chunk)
      this.drainPackets()
    }

    this.ws.onerror = () => {
      this.cbs.onError?.('WebSocket 传输层错误（请检查 Broker 地址、TLS 证书或网络可达性）')
    }

    this.ws.onclose = (ev) => {
      this.stopPing()
      const wasConnected = this.connected
      this.connected = false
      const reason = this.closedByUser
        ? '已主动断开连接'
        : wasConnected
          ? `连接已断开（code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}）`
          : `握手失败（code ${ev.code}）`
      this.cbs.onClose?.(reason)
    }
  }

  private drainPackets() {
    while (this.recvBuf.length >= 2) {
      const header = this.recvBuf[0]!
      const type = (header >> 4) & 0x0f
      const flags = header & 0x0f
      const lenInfo = decodeRemainingLength(this.recvBuf, 1)
      if (!lenInfo) return

      const totalLen = 1 + lenInfo.bytesRead + lenInfo.value
      if (this.recvBuf.length < totalLen) return

      const body = this.recvBuf.subarray(1 + lenInfo.bytesRead, totalLen)
      this.recvBuf = this.recvBuf.subarray(totalLen)
      this.handlePacket({ type, flags, payload: body })
    }
  }

  private handlePacket(pkt: ParsedMqttPacket) {
    switch (pkt.type) {
      case 2: {
        // CONNACK
        const code = pkt.payload[1] ?? 0
        if (code === 0) {
          this.connected = true
          this.startPing()
          this.cbs.onConnect?.()
        } else {
          this.cbs.onError?.(CONNACK_ERRORS[code] ?? `连接被拒绝（返回码 ${code}）`)
          this.disconnect()
        }
        break
      }
      case 3: {
        // PUBLISH
        const msg = parsePublishPayload(pkt.flags, pkt.payload)
        if (msg.qos === 1 && msg.packetId !== undefined) {
          this.ws?.send(buildPubackPacket(msg.packetId))
        }
        this.cbs.onMessage?.({
          topic: msg.topic,
          payload: msg.payload,
          qos: msg.qos,
          retain: msg.retain,
          bytes: msg.bytes,
        })
        break
      }
      case 4: {
        // PUBACK
        const pid = ((pkt.payload[0] ?? 0) << 8) | (pkt.payload[1] ?? 0)
        this.cbs.onSystem?.(`Broker 已确认 QoS 1 消息 (PUBACK #${pid})`)
        break
      }
      case 9: {
        // SUBACK
        const granted = pkt.payload[2]
        if (granted === 0x80) {
          this.cbs.onError?.('Broker 拒绝了该 Topic 订阅')
        }
        break
      }
      case 13: {
        // PINGRESP
        break
      }
    }
  }

  private startPing() {
    this.stopPing()
    const sec = Math.max(10, this.opts.keepAlive ?? 30)
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(buildPingreqPacket())
      }
    }, sec * 800)
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
  }

  subscribe(topic: string, qos: MqttQos = 0) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const pid = this.allocPacketId()
    this.ws.send(buildSubscribePacket(pid, topic, qos))
  }

  unsubscribe(topic: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const pid = this.allocPacketId()
    this.ws.send(buildUnsubscribePacket(pid, topic))
  }

  publish(topic: string, payload: string, qos: MqttQos = 0, retain = false) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const pid = qos > 0 ? this.allocPacketId() : undefined
    this.ws.send(buildPublishPacket(topic, payload, qos, retain, pid))
  }

  disconnect() {
    this.closedByUser = true
    this.stopPing()
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(buildDisconnectPacket())
        } catch {
          // ignore
        }
      }
      this.ws.close()
      this.ws = null
    }
    this.connected = false
  }
}
