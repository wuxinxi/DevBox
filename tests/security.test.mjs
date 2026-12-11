import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createTestViteServer } from './helpers/vite-server.mjs'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { constants, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { deflateRawSync, deflateSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRenderer, nextTick, ssrContextKey } from 'vue'
import { routerKey } from 'vue-router'

const root = fileURLToPath(new URL('../', import.meta.url))
const server = await createTestViteServer({ configFile: false, root, logLevel: 'silent', resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, watch: null }, plugins: [vue(), {
  name: 'security-test-shell', enforce: 'pre', resolveId(id) { if (id.endsWith('/ToolShell.vue')) return '\0security-shell' }, load(id) { if (id === '\0security-shell') return 'export default {}' },
}] })
const jwt = await server.ssrLoadModule('/src/tools/hash/security/jwt.ts')
const otp = await server.ssrLoadModule('/src/tools/hash/security/totp.ts')
const saml = await server.ssrLoadModule('/src/tools/hash/security/saml.ts')
const ssh = await server.ssrLoadModule('/src/tools/hash/security/ssh.ts')
const bytes = await server.ssrLoadModule('/src/tools/hash/security/bytes.ts')
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })
after(async () => { await server.close(); if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage); else delete globalThis.localStorage })
const enc = new TextEncoder()
const header = (alg) => JSON.stringify({ alg, typ: 'JWT' })
const payload = JSON.stringify({ sub: '测试用户', iat: 1234567890, exp: 2000000000 })

for (const alg of jwt.JWT_ALGORITHMS) test(`JWT ${alg} interoperates with Node crypto signatures`, async () => {
  const generated = await jwt.generateJwtKey(alg)
  const key = { value: generated.privateKey, format: generated.format }
  const token = await jwt.signJwt(header(alg), payload, alg, key)
  const parts = token.split('.')
  const data = Buffer.from(`${parts[0]}.${parts[1]}`)
  const signature = Buffer.from(parts[2], 'base64url')
  const digest = `sha${alg.slice(2)}`
  let independent
  if (alg.startsWith('HS')) {
    independent = createHmac(digest, generated.privateKey).update(data).digest()
    assert.deepEqual(signature, independent)
  } else {
    const publicKey = createPublicKey(generated.publicKey)
    const verifyOpts = alg.startsWith('PS')
      ? { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(alg.slice(2)) / 8 }
      : { key: publicKey, dsaEncoding: 'ieee-p1363' }
    const signOpts = alg.startsWith('PS')
      ? { key: createPrivateKey(generated.privateKey), padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(alg.slice(2)) / 8 }
      : { key: createPrivateKey(generated.privateKey), dsaEncoding: 'ieee-p1363' }
    assert.equal(verify(digest, data, verifyOpts, signature), true)
    independent = sign(digest, data, signOpts)
  }
  const publicInput = alg.startsWith('HS') ? key : { value: generated.publicKey, format: 'pem' }
  assert.equal((await jwt.verifyJwt(token, alg, publicInput)).valid, true)
  assert.equal((await jwt.verifyJwt(`${parts[0]}.${parts[1]}.${independent.toString('base64url')}`, alg, publicInput)).valid, true)
  const tampered = `${parts[0]}.${Buffer.from('{"sub":"tampered"}').toString('base64url')}.${parts[2]}`
  assert.equal((await jwt.verifyJwt(tampered, alg, publicInput)).valid, false)
  assert.equal(jwt.decodeJwt(token).payload.sub, '测试用户')
})

test('JWT verifies a known jwt.io token and reports a short legacy secret without allowing weak issuance', async () => {
  const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  const key = { value: 'your-256-bit-secret', format: 'text' }
  assert.deepEqual(await jwt.verifyJwt(token, 'HS256', key), { valid: true, weak: true })
  await assert.rejects(jwt.signJwt(header('HS256'), payload, 'HS256', key), /至少需要 32/)
})

test('JWT enforces algorithm, key type, curve and JWK use/key_ops restrictions', async () => {
  const generated = await jwt.generateJwtKey('RS256')
  const rsa = createPrivateKey(generated.privateKey).export({ format: 'jwk' })
  const rsaPublic = createPublicKey(generated.publicKey).export({ format: 'jwk' })
  const rsaToken = await jwt.signJwt(header('RS256'), payload, 'RS256', { format: 'jwk', value: JSON.stringify({ ...rsa, alg: 'RS256', use: 'sig', key_ops: ['sign'] }) })
  assert.equal((await jwt.verifyJwt(rsaToken, 'RS256', { format: 'jwk', value: JSON.stringify({ ...rsaPublic, alg: 'RS256', key_ops: ['verify'] }) })).valid, true)
  for (const override of [{ alg: 'RS512' }, { use: 'enc' }, { key_ops: ['sign'] }]) await assert.rejects(jwt.verifyJwt(rsaToken, 'RS256', { format: 'jwk', value: JSON.stringify({ ...rsaPublic, ...override }) }))
  await assert.rejects(jwt.verifyJwt(rsaToken, 'HS256', { value: generated.publicKey, format: 'text' }), /算法/)
  await assert.rejects(jwt.signJwt(header('HS256'), payload, 'HS256', { value: generated.publicKey, format: 'text' }), /不可将 PEM/)
  await assert.rejects(jwt.signJwt(header('HS256'), payload, 'HS256', { value: JSON.stringify(rsa), format: 'jwk' }), /oct/)
  await assert.rejects(jwt.signJwt(header('RS256'), payload, 'RS256', { value: generated.publicKey, format: 'pem' }), /私钥/)
  const ec = await jwt.generateJwtKey('ES256')
  await assert.rejects(jwt.signJwt(header('ES384'), payload, 'ES384', { value: ec.privateKey, format: 'pem' }), /P-384/)
  for (const object of [{ alg: 'none' }, { alg: 'HS256', crit: ['unknown'] }, { alg: 'HS256', b64: false }]) await assert.rejects(jwt.signJwt(JSON.stringify(object), payload, 'HS256', { value: 'x'.repeat(32), format: 'text' }))
})

test('JWT supports oct JWK and explicit Base64/hex Secrets and rejects malformed objects', async () => {
  const raw = enc.encode('x'.repeat(32))
  const keys = [{ value: 'x'.repeat(32), format: 'text' }, { value: Buffer.from(raw).toString('base64'), format: 'base64' }, { value: Buffer.from(raw).toString('hex'), format: 'hex' }, { value: JSON.stringify({ kty: 'oct', k: bytes.base64url(raw), alg: 'HS256' }), format: 'jwk' }]
  const signatures = await Promise.all(keys.map((key) => jwt.signJwt(header('HS256'), payload, 'HS256', key)))
  assert.equal(new Set(signatures).size, 1)
  for (const key of keys) assert.equal((await jwt.verifyJwt(signatures[0], 'HS256', key)).valid, true)
  for (const value of ['e30.e30.A', 'bnVsbA.e30.', 'W10.e30.', 'e30.W10.', 'e30.e30.=']) assert.throws(() => jwt.decodeJwt(value))
  assert.deepEqual(jwt.validateJwtClaims({ exp: 100, nbf: 110, iss: 'a', aud: ['x', 'y'] }, { now: 105, issuer: 'b', audience: 'y' }), ['Token 已过期', 'Token 尚未生效', 'issuer (iss) 不匹配'])
  assert.deepEqual(jwt.validateJwtClaims({ exp: 100, nbf: 105, aud: ['x', 'y'] }, { now: 102, tolerance: 5, audience: 'y' }), [])
  assert.deepEqual(jwt.validateJwtClaims({ exp: 'tomorrow' }), ['exp 需为 NumericDate 数字'])
})

test('Base32 and RFC 4226 HOTP test vectors match', async () => {
  for (const [plain, encoded] of [['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']]) {
    assert.equal(otp.encodeBase32(enc.encode(plain)), encoded)
    assert.equal(new TextDecoder().decode(otp.decodeBase32(encoded)), plain)
  }
  for (const value of ['A', 'MZ', 'MZX', 'MZXW6===A', 'MZXW6==', '0189', '']) assert.throws(() => otp.decodeBase32(value), value)
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']
  for (let i = 0; i < expected.length; i++) assert.equal(await otp.hotp(otp.TOTP_SAMPLE, BigInt(i)), expected[i])
})

test('RFC 6238 SHA1 / SHA256 / SHA512 vectors include timestamps past 2038', async () => {
  const cases = [[59, '94287082', '46119246', '90693936'], [1111111109, '07081804', '68084774', '25091201'], [1111111111, '14050471', '67062674', '99943326'], [1234567890, '89005924', '91819424', '93441116'], [2000000000, '69279037', '90698825', '38618901'], [20000000000, '65353130', '77737706', '47863826']]
  const seeds = ['12345678901234567890', '12345678901234567890123456789012', '1234567890123456789012345678901234567890123456789012345678901234']
  for (let i = 0; i < 3; i++) {
    const config = otp.parseTotpInput(otp.encodeBase32(enc.encode(seeds[i])), { algorithm: ['SHA1', 'SHA256', 'SHA512'][i], digits: 8 })
    for (const row of cases) assert.equal(await otp.totpAt(config, row[0]), row[i + 1])
  }
})

test('TOTP URI parameters round-trip and verification reports window offsets', async () => {
  const config = otp.parseTotpInput(otp.TOTP_SAMPLE, { issuer: '开发团队', account: 'name@example.com', algorithm: 'SHA256', digits: 8, period: 60 })
  assert.deepEqual(otp.parseTotpInput(otp.buildTotpUri(config)), config)
  const code = await otp.totpAt(config, 120)
  assert.equal(await otp.verifyTotp(config, code, 120, 0), 0)
  assert.equal(await otp.verifyTotp(config, code, 180, 1), -1)
  assert.equal(await otp.verifyTotp(config, code, 60, 1), 1)
  assert.equal(await otp.verifyTotp(config, code, 240, 1), null)
  assert.equal(await otp.verifyTotp(config, '123', 120), null)
  for (const value of ['otpauth://hotp/account?secret=MY', 'otpauth://totp/account?secret=MY&digits=7', 'otpauth://totp/account?secret=MY&period=0', 'otpauth://totp/account?secret=MY&algorithm=MD5', 'otpauth://totp/a:b?issuer=c&secret=MY', 'otpauth://totp/account?secret=MY&secret=MY']) assert.throws(() => otp.parseTotpInput(value), value)
})

test('SAML POST, Redirect, raw XML and zlib inputs decode without changing literal plus signs', () => {
  const xml = saml.SAML_SAMPLE
  const plain = Buffer.from(xml)
  for (const [value, encoding] of [[xml, '原始 XML'], [plain.toString('base64'), 'Base64 · HTTP-POST'], [deflateRawSync(plain).toString('base64'), 'Base64 + Deflate · HTTP-Redirect'], [deflateSync(plain).toString('base64'), 'Base64 + zlib']]) assert.deepEqual(saml.decodeSamlPayload(value), { xml, encoding, relayState: '' })
  const raw = deflateRawSync(plain).toString('base64')
  const url = `https://idp.example/sso?SAMLRequest=${encodeURIComponent(raw)}&RelayState=hello%20world`
  assert.equal(saml.decodeSamlPayload(url).xml, xml)
  assert.equal(saml.decodeSamlPayload(url).relayState, 'hello world')
  let plusXml
  for (let i = 128; i < 4096; i++) {
    const candidate = xml.replace('_devbox_test', String.fromCharCode(i))
    if (Buffer.from(candidate).toString('base64').includes('+')) { plusXml = candidate; break }
  }
  assert.ok(plusXml)
  assert.equal(saml.decodeSamlPayload(`SAMLResponse=${Buffer.from(plusXml).toString('base64')}`).xml, plusXml)
})

test('SAML rejects entities, duplicate bindings, malformed compression and expansion above limit', () => {
  for (const value of ['<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>', 'SAMLRequest=YQ==&SAMLResponse=Yg==', '%%%%', 'YQ==']) assert.throws(() => saml.decodeSamlPayload(value))
  const bomb = deflateRawSync(Buffer.alloc(2 * 1024 * 1024 + 1, 65)).toString('base64')
  assert.throws(() => saml.decodeSamlPayload(bomb), /2 MB/)
})

for (const algorithm of ['Ed25519', 'RSA']) test(`SSH ${algorithm} OpenSSH private keys and fingerprints interoperate with ssh-keygen`, async () => {
  const generated = await ssh.generateSshKey(algorithm, 2048, 'devbox-test')
  const directory = mkdtempSync(join(tmpdir(), 'devbox-ssh-test-'))
  try {
    const keyfile = join(directory, 'key')
    writeFileSync(keyfile, generated.privateKey, { mode: 0o600 })
    writeFileSync(`${keyfile}.pub`, generated.publicKey + '\n')
    const derived = execFileSync('ssh-keygen', ['-y', '-f', keyfile], { encoding: 'utf8' }).trim()
    assert.equal(derived.split(/\s+/).slice(0, 2).join(' '), generated.publicKey.split(/\s+/).slice(0, 2).join(' '))
    for (const digest of ['sha256', 'md5']) {
      const fingerprint = execFileSync('ssh-keygen', ['-lf', `${keyfile}.pub`, '-E', digest], { encoding: 'utf8' })
      assert.ok(fingerprint.includes(generated.fingerprint[digest]))
    }
    const publicPem = createPublicKey(createPrivateKey(generated.pkcs8)).export({ format: 'pem', type: 'spki' }).toString()
    assert.equal((await ssh.fingerprintSsh(publicPem)).sha256, generated.fingerprint.sha256)
    assert.equal(ssh.matchesSshFingerprint(generated.fingerprint, generated.fingerprint.sha256), true)
    assert.equal(ssh.matchesSshFingerprint(generated.fingerprint, 'SHA256:incorrect'), false)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('SSH rejects mismatched prefixes, truncated lengths and trailing binary data', async () => {
  const generated = await ssh.generateSshKey('Ed25519')
  const [kind, body] = generated.publicKey.split(' ')
  await assert.rejects(ssh.fingerprintSsh(`ssh-rsa ${body}`), /前缀/)
  await assert.rejects(ssh.fingerprintSsh(`${kind} ${Buffer.from([0, 0, 255, 255]).toString('base64')}`), /越界/)
  await assert.rejects(ssh.fingerprintSsh(`${kind} ${Buffer.concat([Buffer.from(body, 'base64'), Buffer.from([0])]).toString('base64')}`), /多余/)
  await assert.rejects(ssh.generateSshKey('RSA', 1024), /位数/)
  await assert.rejects(ssh.generateSshKey('RSA', 2048, 'line\nbreak'), /注释/)
})

const { default: JwtTool } = await server.ssrLoadModule('/src/tools/hash/JwtTool.vue')
const { default: QrTool } = await server.ssrLoadModule('/src/tools/generator/QrTool.vue')
const { useOtpTransfer } = await server.ssrLoadModule('/src/core/composables/useOtpTransfer.ts')
function mount(component) {
  const originalWindow = globalThis.window
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  const routes = []
  const app = renderer.createApp({ ...component, render: () => null })
  app.provide(ssrContextKey, {})
  app.provide(routerKey, { push: async (route) => { routes.push(route) } })
  app.mount({})
  return { state: app._instance.setupState, routes, unmount() { app.unmount(); if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow } }
}

test('JWT UI discards a result after input changes while cryptography is pending', async () => {
  const mounted = mount(JwtTool)
  try {
    const state = mounted.state
    await state.run('generate')
    state.mode = 'sign'
    const pending = state.run('sign')
    state.payload = '{"sub":"changed"}'
    await pending
    assert.equal(state.issued, '')
    await state.run('sign')
    assert.ok(state.issued)
    state.verifyIssued()
    await state.run('verify')
    assert.equal(state.verification.valid, true)
    state.input += 'a'
    assert.equal(state.verification, null)
  } finally { mounted.unmount() }
})

test('OTP-to-QR transfer stays out of URLs, generated drafts and scanned history storage', async () => {
  const value = otp.buildTotpUri(otp.parseTotpInput(otp.TOTP_SAMPLE, { issuer: 'Test', account: 'tester' }))
  useOtpTransfer().send('qr', value, 'generate')
  const mounted = mount(QrTool)
  try {
    const state = mounted.state
    assert.equal(state.qrText, value)
    assert.equal(state.activePayload, value)
    assert.equal(state.state.text, '')
    const count = state.scanHistory.length
    state.recordHistory({ raw: value, decodedBinaryText: null, parsed: { kind: 'otp' } })
    assert.equal(state.scanHistory.length, count)
    await state.openTotp(value)
    assert.deepEqual(mounted.routes, ['/tool/totp'])
    assert.equal(useOtpTransfer().take('totp').value, value)
  } finally { mounted.unmount() }
  await nextTick()
  assert.ok(![...storage.values()].some((entry) => entry.includes(otp.TOTP_SAMPLE) || entry.includes('otpauth:')))
})

test('JWT signing preserves supplied JSON bytes and large integer identifiers', async () => {
  const source = '{"sub":9007199254740993,"exp":2000000000}'
  const token = await jwt.signJwt(header('HS256'), source, 'HS256', { value: 'a'.repeat(32), format: 'text' })
  assert.equal(Buffer.from(token.split('.')[1], 'base64url').toString(), source)
})

test('JWT selects matching kid from JWKS, strips Bearer prefix, and keeps JWK format across algorithm switches', async () => {
  const rs1 = await jwt.generateJwtKey('RS256')
  const rs2 = await jwt.generateJwtKey('RS256')
  const jwk1 = { ...createPrivateKey(rs1.privateKey).export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
  const jwk2Pub = { ...createPublicKey(rs2.publicKey).export({ format: 'jwk' }), kid: 'k2', alg: 'RS256', use: 'sig' }
  const jwk1Pub = { ...createPublicKey(rs1.publicKey).export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
  const token = await jwt.signJwt(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1' }),
    payload,
    'RS256',
    { format: 'jwk', value: JSON.stringify(jwk1) },
  )
  const jwks = JSON.stringify({ keys: [jwk2Pub, jwk1Pub] })
  assert.equal((await jwt.verifyJwt(`Bearer ${token}`, 'RS256', { format: 'jwk', value: jwks })).valid, true)
  await assert.rejects(jwt.verifyJwt(token, 'RS256', { format: 'jwk', value: JSON.stringify({ keys: [jwk2Pub] }) }), /kid="k1"/)

  const mounted = mount(JwtTool)
  try {
    const state = mounted.state
    state.input = token
    state.keyFormat = 'jwk'
    state.keyValue = jwks
    await nextTick()
    state.useTokenAlgorithm()
    await nextTick()
    assert.equal(state.algorithm, 'RS256')
    assert.equal(state.keyFormat, 'jwk')
    state.tolerance = ''
    assert.deepEqual(state.claimErrors, [])
  } finally { mounted.unmount() }
})

test('TOTP omits empty issuer param and supports permissive URI warnings without breaking strict parsing', () => {
  const noIssuer = otp.buildTotpUri(otp.parseTotpInput(otp.TOTP_SAMPLE))
  assert.ok(!noIssuer.includes('issuer='))
  const mismatched = otp.inspectTotpInput('otpauth://totp/Amazon%20Web%20Services:alice?issuer=AWS&secret=MY', {}, { allowIssuerMismatch: true })
  assert.equal(mismatched.config.issuer, 'AWS')
  assert.equal(mismatched.config.account, 'alice')
  assert.ok(mismatched.warnings.length >= 1)
})

test('SAML handles UTF-8 BOM, malformed percent encoding errors, and Response sample', () => {
  const bomXml = `\uFEFF${saml.SAML_RESPONSE_SAMPLE}`
  assert.equal(saml.decodeSamlPayload(Buffer.from(bomXml).toString('base64')).xml, saml.SAML_RESPONSE_SAMPLE)
  assert.throws(() => saml.decodeSamlPayload('SAMLRequest=%ZZ'), /百分号/)
})

test('SSH supports OPENSSH PRIVATE KEY fingerprints, authorized_keys options, ECDSA keys, and bare fingerprints', async () => {
  const ed = await ssh.generateSshKey('Ed25519', 2048, 'devbox')
  assert.equal((await ssh.fingerprintSsh(ed.privateKey)).sha256, ed.fingerprint.sha256)
  const optsLine = `no-pty,command="/bin/false" ${ed.publicKey}`
  assert.equal((await ssh.fingerprintSsh(optsLine)).sha256, ed.fingerprint.sha256)
  assert.equal(ssh.matchesSshFingerprint(ed.fingerprint, ed.fingerprint.sha256.slice(7)), true)
  assert.equal(ssh.matchesSshFingerprint(ed.fingerprint, ed.fingerprint.md5.slice(4)), true)

  const ecPair = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const ecPubJwk = ecPair.publicKey.export({ format: 'jwk' })
  const ecBlob = ssh.sshPublicBlob(ecPubJwk)
  const ecLine = `ecdsa-sha2-nistp256 ${Buffer.from(ecBlob).toString('base64')} ec-test`
  const ecFp = await ssh.fingerprintSsh(ecLine)
  assert.equal(ecFp.type, 'ecdsa-sha2-nistp256')
  assert.equal(ecFp.bits, 256)
})
