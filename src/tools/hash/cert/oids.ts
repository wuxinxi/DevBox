export interface OidEntry {
  name: string
  short?: string
  description?: string
}

export const OID_MAP: Record<string, OidEntry> = {
  // Signature & Hash Algorithms
  '1.2.840.113549.1.1.1': { name: 'rsaEncryption', short: 'RSA', description: 'RSA 公钥/私钥' },
  '1.2.840.113549.1.1.4': { name: 'md5WithRSAEncryption', short: 'MD5 with RSA' },
  '1.2.840.113549.1.1.5': { name: 'sha1WithRSAEncryption', short: 'SHA-1 with RSA' },
  '1.2.840.113549.1.1.10': { name: 'rsassaPss', short: 'RSA-PSS' },
  '1.2.840.113549.1.1.11': { name: 'sha256WithRSAEncryption', short: 'SHA-256 with RSA' },
  '1.2.840.113549.1.1.12': { name: 'sha384WithRSAEncryption', short: 'SHA-384 with RSA' },
  '1.2.840.113549.1.1.13': { name: 'sha512WithRSAEncryption', short: 'SHA-512 with RSA' },
  '1.2.840.10045.2.1': { name: 'id-ecPublicKey', short: 'ECDSA / EC', description: '椭圆曲线密钥' },
  '1.2.840.10045.4.1': { name: 'ecdsa-with-SHA1', short: 'ECDSA with SHA-1' },
  '1.2.840.10045.4.3.2': { name: 'ecdsa-with-SHA256', short: 'ECDSA with SHA-256' },
  '1.2.840.10045.4.3.3': { name: 'ecdsa-with-SHA384', short: 'ECDSA with SHA-384' },
  '1.2.840.10045.4.3.4': { name: 'ecdsa-with-SHA512', short: 'ECDSA with SHA-512' },
  '1.3.101.110': { name: 'id-X25519', short: 'X25519' },
  '1.3.101.111': { name: 'id-X448', short: 'X448' },
  '1.3.101.112': { name: 'id-Ed25519', short: 'Ed25519' },
  '1.3.101.113': { name: 'id-Ed448', short: 'Ed448' },
  '1.2.156.10197.1.501': { name: 'sm2sign-with-sm3', short: 'SM2 with SM3' },
  '1.2.156.10197.1.301': { name: 'SM2', short: 'SM2' },

  // Named Elliptic Curves
  '1.2.840.10045.3.1.7': { name: 'prime256v1 (P-256)', short: 'P-256' },
  '1.3.132.0.34': { name: 'secp384r1 (P-384)', short: 'P-384' },
  '1.3.132.0.35': { name: 'secp521r1 (P-521)', short: 'P-521' },
  '1.3.132.0.10': { name: 'secp256k1', short: 'secp256k1' },

  // Digest Algorithms
  '1.3.14.3.2.26': { name: 'sha1', short: 'SHA-1' },
  '2.16.840.1.101.3.4.2.1': { name: 'sha256', short: 'SHA-256' },
  '2.16.840.1.101.3.4.2.2': { name: 'sha384', short: 'SHA-384' },
  '2.16.840.1.101.3.4.2.3': { name: 'sha512', short: 'SHA-512' },
  '1.2.840.113549.1.1.8': { name: 'id-mgf1', short: 'MGF1' },

  // Subject / Issuer Distinguished Name Attributes
  '2.5.4.3': { name: 'commonName', short: 'CN' },
  '2.5.4.4': { name: 'surname', short: 'SN' },
  '2.5.4.5': { name: 'serialNumber', short: 'SERIALNUMBER' },
  '2.5.4.6': { name: 'countryName', short: 'C' },
  '2.5.4.7': { name: 'localityName', short: 'L' },
  '2.5.4.8': { name: 'stateOrProvinceName', short: 'ST' },
  '2.5.4.9': { name: 'streetAddress', short: 'STREET' },
  '2.5.4.10': { name: 'organizationName', short: 'O' },
  '2.5.4.11': { name: 'organizationalUnitName', short: 'OU' },
  '2.5.4.12': { name: 'title', short: 'TITLE' },
  '2.5.4.15': { name: 'businessCategory', short: 'businessCategory' },
  '2.5.4.42': { name: 'givenName', short: 'GN' },
  '2.5.4.97': { name: 'organizationIdentifier', short: 'organizationIdentifier' },
  '1.2.840.113549.1.9.1': { name: 'emailAddress', short: 'E' },
  '0.9.2342.19200300.100.1.1': { name: 'userId', short: 'UID' },
  '0.9.2342.19200300.100.1.25': { name: 'domainComponent', short: 'DC' },
  '1.3.6.1.4.1.311.60.2.1.3': { name: 'jurisdictionCountryName', short: 'jurisdictionC' },

  // X.509 v3 Extensions
  '2.5.29.14': { name: 'subjectKeyIdentifier', short: '主体密钥标识 (SKI)' },
  '2.5.29.15': { name: 'keyUsage', short: '密钥用途 (Key Usage)' },
  '2.5.29.17': { name: 'subjectAltName', short: '使用者可选名称 (SAN)' },
  '2.5.29.18': { name: 'issuerAltName', short: '颁发者可选名称 (IAN)' },
  '2.5.29.19': { name: 'basicConstraints', short: '基本约束 (Basic Constraints)' },
  '2.5.29.30': { name: 'nameConstraints', short: '名称约束' },
  '2.5.29.31': { name: 'cRLDistributionPoints', short: 'CRL 分发点' },
  '2.5.29.32': { name: 'certificatePolicies', short: '证书策略' },
  '2.5.29.35': { name: 'authorityKeyIdentifier', short: '颁发者密钥标识 (AKI)' },
  '2.5.29.37': { name: 'extKeyUsage', short: '增强型密钥用途 (EKU)' },
  '1.3.6.1.5.5.7.1.1': { name: 'authorityInfoAccess', short: '颁发机构信息访问 (AIA)' },
  '1.3.6.1.4.1.11129.2.4.2': { name: 'signedCertificateTimestampList', short: '证书透明度 (SCT)' },

  // AIA Access Methods
  '1.3.6.1.5.5.7.48.1': { name: 'id-ad-ocsp', short: 'OCSP' },
  '1.3.6.1.5.5.7.48.2': { name: 'id-ad-caIssuers', short: 'CA Issuers' },

  // Extended Key Usage Purposes
  '1.3.6.1.5.5.7.3.1': { name: 'id-kp-serverAuth', short: 'TLS 服务端认证 (serverAuth)' },
  '1.3.6.1.5.5.7.3.2': { name: 'id-kp-clientAuth', short: 'TLS 客户端认证 (clientAuth)' },
  '1.3.6.1.5.5.7.3.3': { name: 'id-kp-codeSigning', short: '代码签名 (codeSigning)' },
  '1.3.6.1.5.5.7.3.4': { name: 'id-kp-emailProtection', short: '邮件保护 (emailProtection)' },
  '1.3.6.1.5.5.7.3.8': { name: 'id-kp-timeStamping', short: '时间戳 (timeStamping)' },
  '1.3.6.1.5.5.7.3.9': { name: 'id-kp-OCSPSigning', short: 'OCSP 签名 (OCSPSigning)' },

  // PKCS#9 / CSR Attributes
  '1.2.840.113549.1.9.14': { name: 'extensionRequest', short: '扩展请求 (extensionRequest)' },
  '1.2.840.113549.1.9.7': { name: 'challengePassword', short: '挑战密码' },
}

export function lookupOid(oid: string): OidEntry | undefined {
  return OID_MAP[oid]
}

export function oidLabel(oid: string): string {
  const entry = OID_MAP[oid]
  return entry ? (entry.short ?? entry.name) : oid
}

export function oidShortAttr(oid: string): string {
  return OID_MAP[oid]?.short ?? oid
}

export function curveNameFromOid(oid: string): 'P-256' | 'P-384' | 'P-521' | string {
  switch (oid) {
    case '1.2.840.10045.3.1.7':
      return 'P-256'
    case '1.3.132.0.34':
      return 'P-384'
    case '1.3.132.0.35':
      return 'P-521'
    case '1.3.132.0.10':
      return 'secp256k1'
    default:
      return oidLabel(oid)
  }
}

export function oidFromCurveName(curve: string): string | null {
  switch (curve) {
    case 'P-256':
      return '1.2.840.10045.3.1.7'
    case 'P-384':
      return '1.3.132.0.34'
    case 'P-521':
      return '1.3.132.0.35'
    case 'secp256k1':
      return '1.3.132.0.10'
    default:
      return null
  }
}
