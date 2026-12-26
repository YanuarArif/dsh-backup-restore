import assert from 'node:assert/strict'
import test from 'node:test'

import { assertBackupPassword, decryptJson, encryptJson, passwordLength } from '../lib/crypto.js'
import { BackupError } from '../lib/errors.js'

test('the light PIN policy accepts four characters and rejects shorter input', () => {
  assert.equal(passwordLength('1234'), 4)
  assert.equal(assertBackupPassword('1234'), '1234')
  assert.equal(assertBackupPassword('  ab'), '  ab')
  assert.throws(() => assertBackupPassword('123'), error => error instanceof BackupError && error.code === 'password-too-short')
  assert.throws(() => assertBackupPassword(undefined), error => error.code === 'password-too-short')
})

test('API-key payloads round-trip under 1234 and use a fresh salt and IV every time', () => {
  const value = { refs: { DEMO_API_KEY: 'sk-demo-secret', OTHER_KEY: 'another secret' } }
  const first = encryptJson(value, '1234')
  const second = encryptJson(value, '1234')
  assert.equal(first.kdf, 'scrypt')
  assert.equal(first.cipher, 'aes-256-gcm')
  assert.notEqual(first.salt, second.salt)
  assert.notEqual(first.iv, second.iv)
  assert.notEqual(first.ciphertext, second.ciphertext)
  assert.deepEqual(decryptJson(first, '1234'), value)
  assert.equal(JSON.stringify(first).includes('sk-demo-secret'), false)
})

test('wrong passwords and tampered ciphertext fail with a non-specific error', () => {
  const envelope = encryptJson({ refs: { DEMO_API_KEY: 'sk-demo-secret' } }, '1234')
  assert.throws(() => decryptJson(envelope, '4321'), error => error.code === 'bad-password' && !error.message.includes('sk-demo'))
  assert.throws(() => decryptJson(envelope, '12'), error => error.code === 'bad-password')
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64')
  ciphertext[0] ^= 0xff
  assert.throws(() => decryptJson({ ...envelope, ciphertext: ciphertext.toString('base64') }, '1234'), error => error.code === 'bad-password')
  assert.throws(() => decryptJson({ ...envelope, version: 2 }, '1234'), error => error.code === 'bad-password')
})
