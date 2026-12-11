<p align="center">
  <a href="https://devbox.xxstudy.cn">
    <img src="./public/og-cover.png" alt="DevBox Offline Developer Toolbox" width="760" />
  </a>
</p>

<h1 align="center">DevBox · Offline Developer Toolbox</h1>

<p align="center">
  <strong>100% Client-Side Developer Workbench · Zero Data Upload · 46 Essential Tools Out of the Box</strong>
</p>

<p align="center">
  🌐 <strong>Live Demo:</strong> <a href="https://devbox.xxstudy.cn">https://devbox.xxstudy.cn</a>
</p>

<p align="center">
  <a href="https://devbox.xxstudy.cn"><img src="https://img.shields.io/badge/Live_Demo-devbox.xxstudy.cn-ff4d00?style=flat-square" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Vue-3.5-42b883?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3.5" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Vite-7-646cff?style=flat-square&logo=vite&logoColor=white" alt="Vite 7" />
  <img src="https://img.shields.io/badge/License-MIT-18181b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

---

## Why DevBox?

Developers routinely work with sensitive payloads — private keys, JWTs, internal cURL dumps, APK builds, AI API keys, and production SQL — where pasting into unknown backend web tools is neither safe nor pleasant.

**DevBox** packs **46 practical developer tools** into a pure static web application:
- **100% Client-Side & Privacy-First**: All parsing, encryption, formatting, and analysis run locally in your browser with zero backend. Private keys, API keys, and broker passwords stay strictly in memory and are never persisted.
- **Deep Workbenches, Not Just Toy Utilities**: Includes an **Offline SQLite Browser (WASM)**, **LLM Protocol Workbench** (OpenAI / Anthropic SSE inspector), **WebSocket & MQTT over WS real-time debugger**, **Offline APK & R8 Retrace Analyzers**, **Jetpack Compose Recomposition & ANR Analyzer**, **X.509 / JWT / SAML / SSH / TOTP Security Suite**, **Iconify Multi-Platform Icon Hub**, and **Semantic Color & Tinted Shadow Studio**.
- **IDE-Grade Ergonomics**: Multi-tab bar with history back/forward (`<KeepAlive>` state preservation), collapsible sidebar (`⌘/Ctrl+B`), global command palette (`⌘/Ctrl+K`), 4 Light/Dark theme presets, and a `13px–22px` global font-scale slider.
- **Built-In Static SEO**: Zero-dependency Vite plugin automatically generates `robots.txt`, `sitemap.xml`, PNG OG cover, `404.html`, and 46 pre-rendered per-tool static HTML pages on every build — portable across Vercel, Nginx, Cloudflare Pages, and any static host.

---

## Live Preview & Screenshots

<p align="center">
  <img src="./docs/screenshots/devbox-demo.gif" alt="DevBox Live Demo" width="840" />
</p>

> A crisp 1440×900 30fps MP4 version is also available at [`docs/media/devbox-demo.mp4`](./docs/media/devbox-demo.mp4) (949 KB).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/01-home-light.png" alt="Home Overview (Light)" /><br />
      <sub><strong>Home Overview (Warm Light Theme)</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/02-home-dark.png" alt="Home Overview (Dark)" /><br />
      <sub><strong>Home Overview (Dark Theme)</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/03-llm-protocol.png" alt="LLM Protocol Workbench" /><br />
      <sub><strong>LLM Protocol Workbench (OpenAI / Anthropic Anatomy)</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/04-icon-hub.png" alt="Icon Hub & Multi-Platform Export" /><br />
      <sub><strong>Icon Hub (Slide-Over Drawer + 1x/2x/3x/Custom PNG)</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/05-color-semantic.png" alt="Color & Semantic Theme Studio" /><br />
      <sub><strong>Color & Semantic Theme Studio (Tinted Neutrals & Shadows)</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/06-ws-mqtt.png" alt="WebSocket / MQTT Debugger" /><br />
      <sub><strong>WebSocket / MQTT Debugger (Isolated Sandbox & Local Server Recipes)</strong></sub>
    </td>
  </tr>
</table>

---

## All 46 Tools Across 10 Categories

### AI Development (1)
| Tool | Highlights |
| :--- | :--- |
| **LLM Protocol Workbench** | OpenAI Chat / Responses & Anthropic Messages inspector: interactive field anatomy, 50ms–1.5s SSE stream playback, direct browser API calls, and cross-protocol conversion |

### Network & Protocols (3)
| Tool | Highlights |
| :--- | :--- |
| **WebSocket / MQTT Debugger** | Direct browser WebSocket & MQTT 3.1.1 (over WS) client with public test brokers, isolated temporary topic namespaces, auto-heartbeat, JSON pretty-print, and 3-second local HTTPS/WS/MQTT server one-liners |
| **cURL Parser & Debugger** | Bidirectional cURL ↔ Raw HTTP conversion, header denoising/redaction, JWT/Basic decoding, 8-language codegen, and live browser request runner |
| **IP & CIDR Calculator** | IPv4 subnet calculator, 32-bit binary visualization, batch IP membership checks, and subnet splitting |

### Visual Design (3)
| Tool | Highlights |
| :--- | :--- |
| **Icon Hub & Multi-Platform Export** | Aggregates full catalogs of Material Symbols, Lucide, Tabler, Heroicons, Phosphor, and Solar with live color/size/stroke controls and SVG, 1x/2x/3x/custom PNG, Vue/React, Compose, and SwiftUI export |
| **Color & Semantic Theme Studio** | Multi-platform color converter, Alpha Hex calculator, screenshot pixel loupe & greyscale check, brand-tinted neutrals, 5 interactive states, and tinted shadow generator (CSS / Tailwind v4 / Compose / SwiftUI) |
| **SVG Preview & Multi-Platform Export** | Live preview + right slide-over source optimizer; exports Compose `ImageVector`, SwiftUI `Shape`, Android Drawable ZIP, Xcode `.imageset`, and Vue/React components |

### Mobile Development (4)
| Tool | Highlights |
| :--- | :--- |
| **Offline APK Analyzer** | Client-side `arsc` icon & resource table decoding, V1/V2/V3 signature inspection, release health checks, Activity routes, Drawable-to-SVG, DEX class tree/URL scan, and dual-APK diff |
| **R8 Retrace Workbench** | Offline parser for large `mapping.txt` / `.gz` / `.zip` files with Web Worker lazy indexing, crash stacktrace deobfuscation, inline frame expansion, and bidirectional mapping lookup |
| **Compose Stability Analyzer** | Offline parser for Compose Compiler reports (`composables.txt` / `classes.txt`) with non-skippable detection, unstable field tracing, fix suggestions, and before/after diff |
| **Jank & ANR Analyzer** | Offline parser for `dumpsys gfxinfo framestats` (6-stage per-frame waterfall & 60/90/120 FPS thresholds) and ANR `traces.txt` (main thread stall & deadlock chain tracking) |

### Security & Cryptography (7)
| Tool | Highlights |
| :--- | :--- |
| **X.509 / PEM / JWK Toolkit** | Offline X.509 certificate chain & CSR parser (SAN, validity, fingerprints, ASN.1 tree), bidirectional PEM ↔ JWK/JWKS conversion, and cert/private-key pair verification |
| **AES / HMAC Crypto** | Web Crypto AES-256-GCM (PBKDF2 + AAD) authenticated encryption and HMAC-SHA256/384/512 signing |
| **JWT Signing & Verification** | Local `HS / RS / PS / ES` signing and verification with Secret / PEM / JWK / JWKS (`kid` lookup), `Bearer` prefix support, and time, issuer, and audience checks |
| **SAML Decoder** | Decodes Base64 / Deflate / zlib / Redirect URLs, safely formats XML, and extracts message summaries plus `AttributeStatement` attributes |
| **SSH Keys & Fingerprints** | Generates Ed25519 / RSA key pairs locally, exports OpenSSH / PKCS#8, and checks SHA-256 / MD5 fingerprints across OpenSSH, ECDSA, PEM, JWK, and OpenSSH private keys |
| **TOTP Authenticator** | Generates and checks live 6/8-digit codes with `otpauth://` parsing, time windows, clock offsets, and in-memory QR tool integration |
| **Hash Calculator** | Real-time MD5 / SHA-1 / SHA-256 / SHA-512 digest computation |

### Data & Formats (7)
- **Offline SQLite Browser** (WASM & Web Worker `.db/.sqlite/.gz/.zip` workbench: nested filters & sorting, row/inline CRUD, BLOB/JSON preview, visual table/index/view builders, SQL copy across browse/drawer/schema flows, `EXPLAIN QUERY PLAN` tree, storage analyzer + `VACUUM`, zoomable ER diagram & SVG/PNG/CSV/JSON/SQL/`.db` export) · **JSON Formatter** · **JSON to TypeScript Types** · **JSON ↔ YAML / `.env`** · **JSON ↔ XML** · **JSON Escape** · **Multi-Dialect SQL Formatter** (MySQL / PostgreSQL / SQLite / T-SQL with missing-`WHERE` warning)

### Encoding & Decoding (6)
- **URL Encode/Decode** · **Base64 (UTF-8 & URL-safe)** · **Unicode Escape** · **HTML Entities** · **Arbitrary Base Converter (2–36 with BigInt)** · **Image to Base64 / Data URI**

### String & Text (9)
- **Markdown Studio** (multi-theme preview, TOC, Callouts, Pangu spacing, rich-text copy, PDF/HTML export) · **Regex Tester** · **Line-by-Line LCS Diff** · **11-Style Case Converter** · **Line Operations** · **Trim** · **Whitespace Minifier** · **LZString Compression** · **Character & Frequency Stats**

### Generators (4) & Date/Time (2)
- **Generators**: Cryptographic UUID v4/v7 · Strong Password Generator (with entropy score) · Mock Data Generator (JSON/CSV) · Offline QR Code Generator & Scanner (Text/Wi-Fi/vCard/Raw Bytes, Logo, SVG, Paste & Camera scan)
- **Date & Time**: Smart Timestamp Converter (s/ms/µs/ns) · 5/6-Field Cron Expression Parser

---

## Quick Start

Requires Node.js `>= 18`.

```bash
# 1. Clone the repository
git clone https://github.com/wuxinxi/DevBox.git
cd DevBox

# 2. Install dependencies
npm install

# 3. Start local dev server
npm run dev

# 4. Type-check & production build (also generates static SEO pages, sitemap.xml & robots.txt)
npm run build

# 5. Run regression tests (SQLite / security / Vite isolation)
npm run test:sqlite && npm run test:security && npm run test:dev

# 6. Preview production bundle locally
npm run preview
```

---

## Deployment

DevBox outputs a **100% static bundle (`dist/`)** compatible with any static hosting provider:

### Vercel
[`vercel.json`](./vercel.json) is pre-configured with `cleanUrls: true` and `trailingSlash: false` — import and deploy directly.

### Nginx / Self-Hosted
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

### Custom Domain Build
Pass `VITE_SITE_URL` at build time to automatically rewrite all `sitemap.xml`, `robots.txt`, `canonical`, `og:url`, and JSON-LD URLs:

```bash
VITE_SITE_URL=https://your-domain.com npm run build
```

---

## Project Structure

```text
DevBox/
├── public/                 # Static assets (favicon.svg, og-cover.png)
├── scripts/
│   └── viteSeoPlugin.ts    # Zero-dependency build-time SEO generator
├── src/
│   ├── components/         # Layout (Sidebar, ToolTabBar, SettingsDrawer) & shared UI kit
│   ├── core/
│   │   ├── composables/    # Settings, tabs, recents, persisted state, toast
│   │   ├── registry/       # categories.ts & tools.ts (single source of truth)
│   │   └── seo/            # Runtime head & JSON-LD synchronization
│   ├── router/             # Vue Router setup
│   ├── styles/             # Tailwind v4 themes & presets
│   └── tools/              # 46 modular tools grouped by category
├── tests/                  # SQLite, security & Vite isolation regression tests
├── index.html
├── vercel.json
└── vite.config.ts
```

### Adding a New Tool
1. Create your Vue component under `src/tools/<category>/` wrapped in `<ToolShell :tool="tool">`.
2. Register it in [`src/core/registry/tools.ts`](./src/core/registry/tools.ts) with `id`, `name`, `category`, `icon`, `keywords`, `description`, and `component`.

Routing, homepage cards, global search, `sitemap.xml`, and its static SEO HTML page are automatically wired up.

---

## License

[MIT](./LICENSE) © DevBox
