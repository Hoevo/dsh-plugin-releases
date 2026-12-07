import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const CACHE_VERSION = 1

export function cacheFile() {
  return join(homedir(), '.dsh', 'tencent-electricity-bills', 'uploads.json')
}

export function canonicalAmount(value) {
  const text = String(value ?? '').trim()
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(text)) return ''
  const [whole, fraction = ''] = text.split('.')
  return `${whole}.${fraction.padEnd(2, '0')}`
}

export function cacheKey({ base, projectId, accountNo, billMonth, amount }) {
  return [base, projectId, accountNo, billMonth, canonicalAmount(amount)].join('|')
}

export function readUploadCache() {
  try {
    const parsed = JSON.parse(readFileSync(cacheFile(), 'utf8'))
    if (parsed?.version !== CACHE_VERSION || !parsed.entries || typeof parsed.entries !== 'object') {
      return { version: CACHE_VERSION, entries: {} }
    }
    return { version: CACHE_VERSION, entries: parsed.entries }
  } catch {
    return { version: CACHE_VERSION, entries: {} }
  }
}

export function findUpload(entry) {
  const cache = readUploadCache()
  return cache.entries[cacheKey(entry)] ?? null
}

export function rememberUpload(entry) {
  const amount = canonicalAmount(entry.amount)
  if (!amount) throw new Error('不能缓存无法识别的电费')
  const cache = readUploadCache()
  const key = cacheKey({ ...entry, amount })
  const saved = {
    base: entry.base,
    projectId: entry.projectId,
    projectName: entry.projectName,
    accountNo: entry.accountNo,
    billMonth: entry.billMonth,
    amount,
    remoteId: entry.remoteId ?? '',
    uploadedAt: new Date().toISOString(),
  }
  cache.entries[key] = saved
  const path = cacheFile()
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(cache)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
  return saved
}
