import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

import { BackupError } from './errors.js'

export const MIN_PASSWORD_LENGTH = 4

const KEY_LENGTH = 32
const SCRYPT = Object.freeze({ N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
const AAD = Buffer.from('dsh-backup-restore:credentials:v1', 'utf8')

/**
 * Count user-visible characters rather than UTF-16 code units.
 * @param {unknown} password - candidate password.
 * @returns {number} code-point length.
 */
export function passwordLength(password) {
  return typeof password === 'string' ? Array.from(password).length : 0
}

/**
 * Enforce the deliberately light PIN policy requested for backups: at least four characters.
 * @param {unknown} password - user-supplied backup password.
 * @returns {string} the unchanged password.
 */
export function assertBackupPassword(password) {
  if (passwordLength(password) < MIN_PASSWORD_LENGTH) {
    throw new BackupError('password-too-short', `Backup password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
  }
  return password
}

/**
 * Derive the AES key from a short PIN or a stronger passphrase.
 * @param {string} password - backup password.
 * @param {Buffer} salt - per-backup random salt.
 * @returns {Buffer} 32-byte key.
 */
function deriveKey(password, salt) {
  return scryptSync(password, salt, KEY_LENGTH, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  })
}

/**
 * Encrypt a JSON-serialisable value with AES-256-GCM under a password-derived key.
 * The envelope contains only public KDF parameters and ciphertext.
 * @param {unknown} value - value to encrypt.
 * @param {string} password - user-supplied password (at least four characters).
 * @returns {object} self-describing envelope stored in the archive.
 */
export function encryptJson(value, password) {
  assertBackupPassword(password)
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = deriveKey(password, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(AAD)
    const plaintext = Buffer.from(JSON.stringify(value), 'utf8')
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    return {
      version: 1,
      kdf: 'scrypt',
      params: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, keyLength: KEY_LENGTH },
      cipher: 'aes-256-gcm',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    }
  } finally {
    key.fill(0)
  }
}

/**
 * Decrypt an envelope produced by {@link encryptJson}.
 * All failures intentionally collapse into one message so a wrong PIN and a damaged
 * payload cannot be told apart.
 * @param {unknown} envelope - parsed encrypted payload.
 * @param {unknown} password - user-supplied password.
 * @returns {unknown} decrypted value.
 */
export function decryptJson(envelope, password) {
  if (passwordLength(password) < MIN_PASSWORD_LENGTH) {
    throw new BackupError('bad-password', 'Wrong password or corrupted API key data.')
  }
  let key
  try {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) throw new Error('invalid envelope')
    if (envelope.version !== 1 || envelope.kdf !== 'scrypt' || envelope.cipher !== 'aes-256-gcm') throw new Error('unsupported envelope')
    const params = envelope.params
    if (!params || params.N !== SCRYPT.N || params.r !== SCRYPT.r || params.p !== SCRYPT.p || params.keyLength !== KEY_LENGTH) {
      throw new Error('unsupported parameters')
    }
    const salt = Buffer.from(envelope.salt, 'base64')
    const iv = Buffer.from(envelope.iv, 'base64')
    const tag = Buffer.from(envelope.tag, 'base64')
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64')
    if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error('invalid encryption material')
    key = deriveKey(password, salt)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    return JSON.parse(plaintext)
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError('bad-password', 'Wrong password or corrupted API key data.')
  } finally {
    if (key) key.fill(0)
  }
}
