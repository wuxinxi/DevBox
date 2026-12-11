import { createServer } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Test configs differ from the app config, so their optimizers must never share the dev cache. */
export async function createTestViteServer(config) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'devbox-vite-test-cache-'))
  try {
    const server = await createServer({ ...config, cacheDir })
    const close = server.close.bind(server)
    server.close = async () => {
      try { await close() } finally { await rm(cacheDir, { recursive: true, force: true }) }
    }
    return server
  } catch (error) {
    await rm(cacheDir, { recursive: true, force: true })
    throw error
  }
}
