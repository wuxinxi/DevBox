<p align="center">
  <a href="https://devbox.xxstudy.cn">
    <img src="./public/og-cover.png" alt="DevBox 离线开发者工具箱" width="760" />
  </a>
</p>

<h1 align="center">DevBox · 离线开发者工具箱</h1>

<p align="center">
  <strong>100% 纯前端本地运行的开发者工作台 · 零数据上传 · 46 款高频工具开箱即用</strong>
</p>

<p align="center">
  🌐 <strong>在线访问：</strong><a href="https://devbox.xxstudy.cn">https://devbox.xxstudy.cn</a>
</p>

<p align="center">
  <a href="https://devbox.xxstudy.cn"><img src="https://img.shields.io/badge/在线体验-devbox.xxstudy.cn-ff4d00?style=flat-square" alt="Online Demo" /></a>
  <img src="https://img.shields.io/badge/Vue-3.5-42b883?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3.5" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Vite-7-646cff?style=flat-square&logo=vite&logoColor=white" alt="Vite 7" />
  <img src="https://img.shields.io/badge/License-MIT-18181b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="./README_EN.md">English</a>
</p>

---

## 为什么做 DevBox？

日常开发中经常要处理敏感数据（私钥、JWT、内网 cURL、APK 安装包、AI API Key、生产 SQL），把它们贴进未知后端的在线工具既不安全又充满广告。

**DevBox** 将 46 款高频开发工具全部装进一个纯静态单页应用里：
- **100% 本地运行，隐私优先**：所有解析、加解密、格式化与分析均在浏览器本地完成，无自有后端，私钥 / API Key / Broker 密码仅驻留内存不落盘。
- **不仅做基础小工具，更做深度工作台**：覆盖 **SQLite 离线数据库工作台（WASM）**、**LLM 协议解剖与流式调试**、**WebSocket / MQTT over WS 实时调试**、**APK 离线解包与 DEX 扫描**、**R8 混淆反解 / Compose 重组 / ANR 分析**、**X.509 / JWT / SAML / SSH / TOTP 安全套件**、**Iconify 全量图标库与多端导出**、**语义主题与染色阴影生成**。
- **IDE 级交互体验**：支持顶部多标签页与历史前进/后退（`<KeepAlive>` 保留状态）、侧边栏收起（`⌘/Ctrl+B`）、命令面板全局检索（`⌘/Ctrl+K`）、4 套明暗风格预设与 `13px–22px` 全局字号滑块。
- **开箱即用的静态 SEO**：内置零依赖 Vite 构建插件，构建时自动产出 `robots.txt`、`sitemap.xml`、PNG 社交分享图及 46 个工具的独立静态 HTML，兼容 Vercel / Nginx / Cloudflare Pages / 任意静态服务器。

---

## 效果演示与界面预览

<p align="center">
  <img src="./docs/screenshots/devbox-demo.gif" alt="DevBox 动态演示" width="840" />
</p>

> 需要更高清的 1440×900 30fps 原片可查看仓库内 [`docs/media/devbox-demo.mp4`](./docs/media/devbox-demo.mp4)（仅 949 KB）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/01-home-light.png" alt="首页总览（浅色模式）" /><br />
      <sub><strong>首页总览（浅色暖纸风格）</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/02-home-dark.png" alt="首页总览（暗色模式）" /><br />
      <sub><strong>首页总览（暗色护眼模式）</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/03-llm-protocol.png" alt="LLM 协议工作台" /><br />
      <sub><strong>LLM 协议工作台（OpenAI / Anthropic 结构解剖）</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/04-icon-hub.png" alt="图标库与多端导出" /><br />
      <sub><strong>图标库与多端导出（右侧滑出抽屉 + 1x/2x/3x/自定义 PNG）</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/05-color-semantic.png" alt="颜色转换与语义主题台" /><br />
      <sub><strong>颜色转换与语义主题台（5 态交互色 + 微染灰 + 染色阴影）</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/06-ws-mqtt.png" alt="WebSocket / MQTT 调试台" /><br />
      <sub><strong>WebSocket / MQTT 调试台（隔离命名空间 + 本机起服命令）</strong></sub>
    </td>
  </tr>
</table>

---

## 46 款工具全览（10 大分类）

### AI 开发（1）
| 工具 | 核心能力 |
| :--- | :--- |
| **LLM 协议工作台** | OpenAI Chat / Responses 与 Anthropic Messages 一站式工作台：字段结构解剖、50ms–1.5s SSE 流式模拟回放、任意兼容 API 真机直连解析与协议互转 |

### 网络运维（3）
| 工具 | 核心能力 |
| :--- | :--- |
| **WebSocket / MQTT 调试台** | 浏览器直连 WebSocket 与 MQTT 3.1.1（over WS），内置公共测试节点、临时隔离命名空间、自动心跳、JSON 美化与 HTTPS/WS/MQTT 本机 3 秒起服命令 |
| **cURL 解析与调试** | cURL ↔ HTTP 原始报文双向互转、一键去噪脱敏、JWT/Basic 解码、8 种语言代码生成、浏览器直连试发 |
| **IP & CIDR 计算** | IPv4 子网掩码计算、32 位二进制可视化、批量 IP 归属检测与子网等分拆解 |

### 视觉设计（3）
| 工具 | 核心能力 |
| :--- | :--- |
| **图标库与多端导出** | 聚合 Material Symbols / Lucide / Tabler / Heroicons / Phosphor / Solar 全量图标，中英文检索、实时调色/尺寸/线宽，导出 SVG、1x/2x/3x/自定义 PNG、Vue/React、Compose 与 SwiftUI |
| **颜色转换与语义主题台** | 多端色值互转、透明度 16 进制速算、粘贴截图放大镜取色与灰度检验、品牌微染灰、5 态交互色与染色阴影生成（CSS / Tailwind v4 / Compose / SwiftUI） |
| **SVG 预览与多端导出** | 实时预览、右侧源码清洗抽屉，一键生成 Compose ImageVector、SwiftUI Shape、Android Drawable ZIP、Xcode `.imageset` 与 Vue/React 组件 |

### 移动开发（4）
| 工具 | 核心能力 |
| :--- | :--- |
| **APK 离线分析台** | 纯离线解析 `arsc` 真图标与资源表、V1/V2/V3 签名、发版体检、Activity 路由、Drawable 转 SVG、DEX 类树/URL 扫描与双包对比 |
| **R8 混淆映射反解** | 离线解析 `mapping.txt`（支持 `.gz`/`.zip` 大文件 Web Worker 惰性索引），还原崩溃堆栈、展开内联帧与 `SourceFile` 并支持正反双向检索 |
| **Compose 重组分析台** | 离线解析 Compose Compiler 报告（`composables.txt` / `classes.txt`），定位不可跳过函数、双向溯源 Unstable 字段与优化前后 Diff |
| **卡顿与 ANR 分析台** | 离线解析 `dumpsys gfxinfo framestats` 逐帧瀑布图与 ANR `traces.txt` 主线程卡死/死锁链追踪 |

### 安全与密码学（7）
| 工具 | 核心能力 |
| :--- | :--- |
| **X.509 证书 / PEM / JWK** | 离线解析 X.509 证书链与 CSR（SAN/有效期/指纹/ASN.1 树）、PEM ↔ JWK/JWKS 双向互转与证书私钥配对校验 |
| **AES / HMAC 加解密** | 纯本地 Web Crypto：AES-256-GCM（PBKDF2 + AAD）认证加解密与 HMAC-SHA256/384/512 签名校验 |
| **JWT 签名与验签** | `HS / RS / PS / ES`（256/384/512）本地签发与验签，支持 Secret / PEM / JWK / JWKS（按 `kid` 选钥）、`Bearer` 剥离与声明条件校验 |
| **SAML 报文解码** | 解码 Base64 / Deflate / zlib / Redirect URL，安全格式化 XML 并提取摘要与 `AttributeStatement` 用户属性 |
| **SSH 密钥与指纹** | 本地生成 Ed25519 / RSA 密钥对，导出 OpenSSH / PKCS#8，支持 OpenSSH / ECDSA / PEM / JWK 及私钥指纹核验 |
| **TOTP 动态口令** | 实时生成与验证 6/8 位口令，支持 `otpauth://` 解析、时间窗口、时钟校正及二维码工具无落盘联动 |
| **哈希计算** | MD5 / SHA-1 / SHA-256 / SHA-512 实时摘要计算 |

### 数据与格式（7）
| 工具 | 核心能力 |
| :--- | :--- |
| **SQLite 离线浏览器** | 基于 WASM 与 Web Worker 的 `.db/.sqlite/.gz/.zip` 离线工作台：嵌套筛选排序、行级/行内编辑、可视化建表/索引/视图、数据浏览与 DML 全场景 SQL 复制、`EXPLAIN QUERY PLAN` 执行计划树、空间占用体检（`VACUUM`）、可缩放拖拽 ER 关系图与 SVG/PNG/CSV/JSON/SQL/`.db` 导出 |
| **JSON 格式化** | 格式化/压缩/校验、语法高亮、折叠、错误定位、按键排序与结构统计 |
| **JSON 转类型** | 递归生成 TypeScript `interface` / `type`，自动合并数组字段与可选属性 |
| **JSON ↔ YAML / .env** | 三向互转，支持双下划线嵌套还原、`export` 前缀与配置文件导出 |
| **JSON ↔ XML** | 双向转换，支持属性、数组、CDATA 与自闭合标签 |
| **JSON 转义** | 文本与 JSON 字符串字面量互转 |
| **SQL 格式化** | MySQL / PostgreSQL / SQLite / T-SQL 多方言美化压缩、表名提取与无 WHERE 预警 |

### 编码解码（6）
| 工具 | 核心能力 |
| :--- | :--- |
| **URL 编解码** | `encodeURIComponent` / `encodeURI` 双向编解码 |
| **Base64 编解码** | UTF-8 安全 Base64 与 URL-safe 变体，支持中文与 Emoji |
| **Unicode 转义** | 文本与 `\uXXXX` / `\u{...}` 互转，支持增补平面码点 |
| **HTML 实体** | 特殊字符与命名实体互转 |
| **进制转换** | 2–36 任意进制互转（BigInt 精确整数 + 小数展开 + 短除法演示） |
| **图片转 Base64** | 拖入/粘贴图片转 Base64 / Data URI，输出 HTML/CSS 片段 |

### 字符串（9）
| 工具 | 核心能力 |
| :--- | :--- |
| **Markdown 写作台** | 多主题排版、大纲目录、同步滚动、Callouts、盘古排版、公众号/飞书富文本复制与 PDF/HTML 导出 |
| **正则测试** | 实时高亮匹配、捕获组与索引、6 类 Flag 与替换模板预览 |
| **文本对比** | 逐行 LCS Diff，增删高亮与双行号，支持忽略空白/大小写 |
| **命名转换** | 一键生成 `camelCase` / `PascalCase` / `snake_case` / `kebab-case` 等 11 种命名 |
| **行处理 / 去空格 / 空白压缩 / LZString 压缩 / 字符串统计** | 日志去重排序、引号保护压缩、浏览器端 LZ 压缩与字符频率分析 |

### 生成器（4） & 时间日期（2）
- **生成器**：UUID v4/v7 批量生成 · 强随机密码（含熵值评级） · 中文占位数据（JSON/CSV） · 离线二维码生成与识别（文本/Wi-Fi/名片/二进制 Byte、Logo、SVG、截图/摄像头扫码）
- **时间日期**：时间戳转换（自动识别秒/毫秒/微秒/纳秒） · Cron 表达式解析（5/6 段中文释义与未来 5 次触发时间）

---

## 快速开始

环境要求：Node.js `>= 18`

```bash
# 1. 克隆仓库
git clone https://github.com/wuxinxi/DevBox.git
cd DevBox

# 2. 安装依赖
npm install

# 3. 启动本地开发服务器
npm run dev

# 4. 类型检查 + 生产构建（自动产出 SEO 静态页、sitemap.xml、robots.txt）
npm run build

# 5. 运行自动化回归测试（SQLite / 安全套件 / Vite 隔离）
npm run test:sqlite && npm run test:security && npm run test:dev

# 6. 本地预览生产产物
npm run preview
```

---

## 部署指南

项目为 **100% 纯静态产物（`dist/`）**，可部署到任意静态托管或自有服务器：

### 1. Vercel（开箱即用）
仓库已配置 [`vercel.json`](./vercel.json)（`cleanUrls: true` + `trailingSlash: false`），导入仓库即可自动部署。

### 2. Nginx / Docker 自有服务器
```nginx
server {
  listen 80;
  server_name your-domain.com;
  root /path/to/dist;
  index index.html;

  location / {
    try_files $uri $uri.html $uri/ =404;
  }

  error_page 404 /404.html;
}
```

### 3. 自定义域名构建
构建时传入 `VITE_SITE_URL`，所有 `sitemap.xml`、`robots.txt`、`canonical`、`og:url` 与 JSON-LD 会自动切换至目标域名：

```bash
VITE_SITE_URL=https://your-domain.com npm run build
```

---

## 项目结构与扩展

```text
DevBox/
├── public/                 # 静态资源（favicon.svg、og-cover.png）
├── scripts/
│   └── viteSeoPlugin.ts    # 构建期零依赖 SEO 插件（静态工具页 / Sitemap / 404）
├── src/
│   ├── components/         # 全局布局（侧边栏、多标签栏、设置抽屉）与通用工具组件
│   ├── core/
│   │   ├── composables/    # 全局设置、标签页、最近访问、持久化、Toast
│   │   ├── registry/       # categories.ts & tools.ts（唯一工具注册源）
│   │   └── seo/            # 运行时动态 Head 与 JSON-LD 同步
│   ├── router/             # Vue Router 路由配置
│   ├── styles/             # Tailwind v4 主题与 4 套明暗配色变量
│   └── tools/              # 按分类组织的 46 个独立工具模块
├── tests/                  # SQLite、密码学工具与 Vite 隔离回归测试
├── index.html
├── vercel.json
└── vite.config.ts
```

### 如何新增一个工具？
1. 在 `src/tools/<category>/` 下新建工具组件（使用 `<ToolShell :tool="tool">` 包裹）；
2. 在 [`src/core/registry/tools.ts`](./src/core/registry/tools.ts) 中追加一条注册项（`id`、`name`、`category`、`icon`、`keywords`、`description`、`component`）。

路由、首页卡片、全局搜索、`sitemap.xml` 以及对应工具的静态 SEO 页面都会在构建时自动生效。

---

## License

[MIT](./LICENSE) © DevBox
