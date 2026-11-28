import { md5Bytes } from '@/core/crypto/md5'

export interface SigningSchemeReport {
  v1: boolean
  v2: boolean
  v3: boolean
  v2v3Certs: { scheme: 'V2' | 'V3'; md5: string; sha1: string; sha256: string }[]
}

const SIG_BLOCK_MAGIC = 'APK Sig Block 42'
const ID_V2 = 0x7109871a
const ID_V3 = 0xf05368c0
const ID_V31 = 0x1b93ad61

function readUint64AsNumber(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true)
  const hi = view.getUint32(offset + 4, true)
  return hi * 0x100000000 + lo
}

function formatFingerprint(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':')
}

async function digestCert(certBytes: Uint8Array, scheme: 'V2' | 'V3') {
  const copy = new Uint8Array(certBytes)
  const [sha1Buf, sha256Buf] = await Promise.all([
    crypto.subtle.digest('SHA-1', copy),
    crypto.subtle.digest('SHA-256', copy),
  ])
  const md5Raw = md5Bytes(copy).toUpperCase()
  const md5 = md5Raw.match(/.{2}/g)?.join(':') ?? md5Raw
  return {
    scheme,
    md5,
    sha1: formatFingerprint(new Uint8Array(sha1Buf)),
    sha256: formatFingerprint(new Uint8Array(sha256Buf)),
  }
}

/**
 * Extract the first X.509 certificate from a V2/V3 signer block:
 * signers: length-prefixed sequence of signer
 *   signer: [signed_data (len-prefixed), ...]:
 *     signed_data: [digests (len-prefixed), certificates (len-prefixed), ...]
 *       certificates: [cert_0 (len-prefixed), ...]
 */
function extractCertsFromSchemeValue(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < 8) return out

  const signersLen = view.getUint32(0, true)
  let ptr = 4
  const signersEnd = Math.min(bytes.byteLength, 4 + signersLen)

  while (ptr + 4 <= signersEnd) {
    const signerLen = view.getUint32(ptr, true)
    ptr += 4
    const signerEnd = Math.min(signersEnd, ptr + signerLen)
    if (ptr + 4 > signerEnd) break

    // signed_data (length-prefixed)
    const signedDataLen = view.getUint32(ptr, true)
    const sdStart = ptr + 4
    const sdEnd = Math.min(signerEnd, sdStart + signedDataLen)

    if (sdStart + 4 <= sdEnd) {
      // digests (length-prefixed) -> skip
      const digestsLen = view.getUint32(sdStart, true)
      const certsLenPos = sdStart + 4 + digestsLen
      if (certsLenPos + 4 <= sdEnd) {
        const certsLen = view.getUint32(certsLenPos, true)
        let cPtr = certsLenPos + 4
        const cEnd = Math.min(sdEnd, cPtr + certsLen)
        if (cPtr + 4 <= cEnd) {
          const firstCertLen = view.getUint32(cPtr, true)
          cPtr += 4
          if (firstCertLen > 0 && cPtr + firstCertLen <= cEnd) {
            out.push(bytes.subarray(cPtr, cPtr + firstCertLen))
          }
        }
      }
    }
    ptr = signerEnd
  }
  return out
}

/**
 * Inspect the APK Signing Block located immediately before the ZIP Central Directory.
 */
export async function inspectApkSigningBlock(
  buffer: ArrayBuffer,
  cdOffset: number,
  hasV1: boolean,
): Promise<SigningSchemeReport> {
  const result: SigningSchemeReport = { v1: hasV1, v2: false, v3: false, v2v3Certs: [] }
  if (cdOffset < 32 || cdOffset > buffer.byteLength) return result

  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)

  // Check 16-byte magic "APK Sig Block 42" immediately before cdOffset
  const magicBytes = bytes.subarray(cdOffset - 16, cdOffset)
  const magic = new TextDecoder('ascii').decode(magicBytes)
  if (magic !== SIG_BLOCK_MAGIC) return result

  const blockSizeFooter = readUint64AsNumber(view, cdOffset - 24)
  if (blockSizeFooter < 24 || blockSizeFooter + 8 > cdOffset) return result

  const blockStart = cdOffset - blockSizeFooter - 8
  const blockSizeHeader = readUint64AsNumber(view, blockStart)
  if (blockSizeHeader !== blockSizeFooter) return result

  // Walk ID-value pairs between blockStart + 8 and cdOffset - 24
  let ptr = blockStart + 8
  const pairsEnd = cdOffset - 24
  const seenSha256 = new Set<string>()

  while (ptr + 12 <= pairsEnd) {
    const pairLen = readUint64AsNumber(view, ptr)
    ptr += 8
    if (pairLen < 4 || ptr + pairLen > pairsEnd) break

    const id = view.getUint32(ptr, true)
    const valBytes = bytes.subarray(ptr + 4, ptr + pairLen)
    ptr += pairLen

    if (id === ID_V2 || id === ID_V3 || id === ID_V31) {
      const scheme: 'V2' | 'V3' = id === ID_V2 ? 'V2' : 'V3'
      if (scheme === 'V2') result.v2 = true
      else result.v3 = true

      const certs = extractCertsFromSchemeValue(valBytes)
      for (const c of certs) {
        try {
          const info = await digestCert(c, scheme)
          if (!seenSha256.has(`${scheme}:${info.sha256}`)) {
            seenSha256.add(`${scheme}:${info.sha256}`)
            result.v2v3Certs.push(info)
          }
        } catch {
          // ignore malformed cert
        }
      }
    }
  }

  return result
}
