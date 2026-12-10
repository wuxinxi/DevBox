export interface WsPreset {
  id: string
  label: string
  url: string
  desc: string
}

export interface MqttPreset {
  id: string
  label: string
  url: string
  desc: string
}

export const WS_PRESETS: WsPreset[] = [
  {
    id: 'postman-echo',
    label: 'Postman Echo (公网)',
    url: 'wss://ws.postman-echo.com/raw',
    desc: '公共免费回声服务，发送什么原样返回',
  },
  {
    id: 'websocket-org',
    label: 'Echo.WebSocket.org',
    url: 'wss://echo.websocket.org',
    desc: '经典 WebSocket 公共测试节点',
  },
  {
    id: 'local-ws',
    label: '本地 ws://8080',
    url: 'ws://localhost:8080',
    desc: '连接本机临时启动的 WebSocket 服务',
  },
]

export const MQTT_PRESETS: MqttPreset[] = [
  {
    id: 'emqx',
    label: 'EMQX 公共节点',
    url: 'wss://broker.emqx.io:8084/mqtt',
    desc: 'EMQX 官方公共 WSS Broker，稳定快速',
  },
  {
    id: 'hivemq',
    label: 'HiveMQ 公共节点',
    url: 'wss://broker.hivemq.com:8884/mqtt',
    desc: 'HiveMQ 官方公共 WSS Broker',
  },
  {
    id: 'local-mqtt',
    label: '本地 ws://8083',
    url: 'ws://localhost:8083/mqtt',
    desc: '连接本机 Docker Mosquitto / EMQX',
  },
]

export function randomSandboxId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}

export type LocalServerProtocol = 'https' | 'ws' | 'mqtt'

export interface ServerRecipe {
  id: string
  title: string
  runtime: string
  desc: string
  command: string
}

export function buildLocalServerRecipes(
  protocol: LocalServerProtocol,
  port: number,
  mockJson: string,
): ServerRecipe[] {
  const safePort = Math.max(1024, Math.min(65535, Math.round(port || 8443)))
  const cleanJson = mockJson.trim() || '{"ok":true,"from":"devbox-mock"}'

  if (protocol === 'https') {
    const escaped = cleanJson.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '')
    return [
      {
        id: 'https-node',
        title: 'Node.js 自签名 HTTPS Mock 服务（带 CORS + 请求回显）',
        runtime: 'OpenSSL + Node 18+',
        desc: '自动生成临时证书并监听 HTTPS，打印每个请求的方法、Header 和 Body，并返回自定义 JSON。',
        command: `openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/devbox.key -out /tmp/devbox.crt -days 7 -subj "/CN=localhost" && node -e 'const https=require("https"),fs=require("fs");https.createServer({key:fs.readFileSync("/tmp/devbox.key"),cert:fs.readFileSync("/tmp/devbox.crt")},(req,res)=>{let b="";req.on("data",c=>b+=c);req.on("end",()=>{console.log(req.method,req.url,b);res.writeHead(200,{"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"*"});res.end(${JSON.stringify(escaped)});});}).listen(${safePort},()=>console.log("HTTPS Mock -> https://localhost:${safePort}"));'`,
      },
      {
        id: 'https-caddy',
        title: 'Caddy 一行起本机受信任 HTTPS（自动本地 CA）',
        runtime: 'Caddy',
        desc: 'Caddy 会自动签发并信任本地 HTTPS 证书，浏览器零红色警告，支持直接返回 JSON。',
        command: `caddy respond --listen :${safePort} --header "Content-Type: application/json" --header "Access-Control-Allow-Origin: *" --body '${escaped}'`,
      },
      {
        id: 'http-python',
        title: 'Python 极速静态目录 HTTP 服务',
        runtime: 'Python 3',
        desc: '零依赖把当前目录暴露为临时 HTTP 测试服务，适合局域网手机下载测试文件。',
        command: `python3 -m http.server ${safePort} --bind 0.0.0.0`,
      },
    ]
  }

  if (protocol === 'ws') {
    return [
      {
        id: 'ws-node',
        title: 'Node.js 临时 WebSocket Echo & 广播服务端',
        runtime: 'Node.js + npx',
        desc: '无需建项目，自动临时拉起 ws 服务端：收到任何消息回显并广播给所有已连接客户端。',
        command: `npx -y --package=ws node -e 'const {WebSocketServer}=require("ws");const wss=new WebSocketServer({port:${safePort}});wss.on("connection",ws=>{ws.send(JSON.stringify({event:"connected",time:Date.now()}));ws.on("message",d=>{const msg=d.toString();console.log("[WS]",msg);wss.clients.forEach(c=>{if(c.readyState===1)c.send(msg);});});});console.log("WS Server -> ws://localhost:${safePort}");'`,
      },
      {
        id: 'ws-python',
        title: 'Python websockets 极简 Echo 服务',
        runtime: 'Python 3 + websockets',
        desc: '适合 Python 开发环境，收到客户端消息后附带时间戳原样返回。',
        command: `python3 -c 'import asyncio,websockets\nasync def echo(ws):\n async for m in ws: print("[WS]",m); await ws.send(m)\nasync def main():\n async with websockets.serve(echo,"0.0.0.0",${safePort}): print("WS -> ws://localhost:${safePort}"); await asyncio.Future()\nasyncio.run(main())'`,
      },
    ]
  }

  return [
    {
      id: 'mqtt-mosquitto',
      title: 'Docker Eclipse Mosquitto（同时开启 TCP 1883 + WebSocket）',
      runtime: 'Docker',
      desc: '一条命令拉起允许匿名连接的本地 MQTT Broker，DevBox 可直接连 ws://localhost:' + safePort + '。',
      command: `printf "listener 1883\\nallow_anonymous true\\nlistener ${safePort}\\nprotocol websockets\\nallow_anonymous true\\n" > /tmp/devbox-mosquitto.conf && docker run --rm -it -p 1883:1883 -p ${safePort}:${safePort} -v /tmp/devbox-mosquitto.conf:/mosquitto/config/mosquitto.conf eclipse-mosquitto:2`,
    },
    {
      id: 'mqtt-emqx',
      title: 'Docker EMQX（自带 Dashboard 18083 + WS 8083）',
      runtime: 'Docker',
      desc: '开箱即用的完整 EMQX 测试节点，内置 WebSocket 端口 8083（/mqtt）与管理后台。',
      command: `docker run --rm -it --name devbox-emqx -p 1883:1883 -p 8083:8083 -p 18083:18083 emqx/emqx:latest`,
    },
  ]
}
