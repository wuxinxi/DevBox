import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { createTestViteServer } from './helpers/vite-server.mjs'

const require = createRequire(import.meta.url)

test('temporary test servers cannot invalidate dependencies in a running Vite dev server', { timeout: 10000 }, async () => {
  const fixture = await realpath(await mkdtemp(join(tmpdir(), 'devbox-vite-regression-')))
  let dev, ssr
  try {
    await mkdir(join(fixture, 'node_modules'))
    await writeFile(join(fixture, 'package.json'), JSON.stringify({ name: 'devbox-dev-deps-fixture', private: true, type: 'module' }))
    for (const name of ['qrcode', 'jsqr']) {
      const packageRoot = require.resolve(`${name}/package.json`).replace(/\/package\.json$/, '')
      await symlink(packageRoot, join(fixture, 'node_modules', name))
    }
    await writeFile(join(fixture, 'index.html'), '<script type="module" src="/main.js"></script>')
    await writeFile(join(fixture, 'main.js'), 'import QRCode from "qrcode"; import jsQR from "jsqr"; export { QRCode, jsQR }')
    dev = await createServer({ configFile: false, root: fixture, logLevel: 'silent', optimizeDeps: { include: ['qrcode', 'jsqr'] }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } })
    await dev.listen()
    const origin = `http://127.0.0.1:${dev.httpServer.address().port}`
    await fetch(`${origin}/`)
    const moduleResponse = await fetch(`${origin}/main.js?import`)
    const module = await moduleResponse.text()
    assert.equal(moduleResponse.status, 200, module.slice(0, 500))
    const paths = [...module.matchAll(/"(\/node_modules\/\.vite\/deps\/(?:qrcode|jsqr)\.js\?v=[^"]+)"/g)].map((match) => match[1])
    assert.equal(paths.length, 2, module.slice(0, 1500))
    for (const path of paths) {
      const response = await fetch(origin + path + '&baseline=1')
      await response.text()
      assert.equal(response.status, 200, 'baseline dependency request')
    }
    ssr = await createTestViteServer({ configFile: false, root: fixture, logLevel: 'silent', server: { middlewareMode: true, watch: null } })
    await ssr.environments.client.listen(ssr)
    await ssr.ssrLoadModule('/main.js')
    await ssr.close()
    ssr = null
    // A source update forces a cold transform, exposing a deleted shared prebundle cache.
    dev.environments.client.moduleGraph.invalidateAll()
    for (const path of paths) {
      const response = await fetch(origin + path)
      assert.equal(response.status, 200, `${path} returned ${response.status} ${response.statusText} after test server startup`)
    }
  } finally {
    await ssr?.close()
    await dev?.close()
    await rm(fixture, { recursive: true, force: true })
  }
})
