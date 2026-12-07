import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const CACHE_VERSION = 1

export function billCacheFile() {
  return join(homedir(), '.dsh', 'tencent-electricity-bills', 'bills.json')
}

export function billCacheKey(file) {
  return resolve(file)
}

export function readBillCache() {
  try {
    const parsed = JSON.parse(readFileSync(billCacheFile(), 'utf8'))
    if (parsed?.version !== CACHE_VERSION || !parsed.entries || typeof parsed.entries !== 'object') {
      return { version: CACHE_VERSION, entries: {} }
    }
    return { version: CACHE_VERSION, entries: parsed.entries }
  } catch {
    return { version: CACHE_VERSION, entries: {} }
  }
}

export function listCachedBills() {
  const chosen = new Map()
  for (const [file, entry] of Object.entries(readBillCache().entries)) {
    const bill = entry?.bill
    if (!bill?.groupAccountNo || !bill.billMonth) continue
    const next = { ...bill, file, cachedAt: entry.cachedAt, cached: true }
    const key = `${bill.groupAccountNo}|${bill.billMonth}`
    const prev = chosen.get(key)
    if (!prev || preferCachedBill(next, prev)) chosen.set(key, next)
  }
  return [...chosen.values()].sort((left, right) => String(right.billMonth).localeCompare(String(left.billMonth))
    || String(left.groupAccountNo).localeCompare(String(right.groupAccountNo)))
}

function preferCachedBill(next, prev) {
  const nextTemp = isTemporaryFile(next.file)
  const prevTemp = isTemporaryFile(prev.file)
  if (nextTemp !== prevTemp) return !nextTemp
  return String(next.cachedAt ?? '') > String(prev.cachedAt ?? '')
}

function isTemporaryFile(file) {
  const path = String(file)
  return path.startsWith('/tmp/') || path.startsWith('/var/folders/') || path.includes(`${join('/T', 'tencent-electricity-bills')}`)
}

export function findParsedBill(file) {
  let info
  try {
    info = statSync(file)
  } catch {
    return null
  }
  if (!info.isFile()) return null
  const entry = readBillCache().entries[billCacheKey(file)]
  if (!entry?.bill) return null
  if (entry.size !== info.size || entry.mtimeMs !== info.mtimeMs) return null
  return { ...entry.bill, file: billCacheKey(file), cached: true }
}

export function rememberParsedBill(file, bill) {
  const info = statSync(file)
  const cache = readBillCache()
  const key = billCacheKey(file)
  const saved = {
    size: info.size,
    mtimeMs: info.mtimeMs,
    bill: {
      groupAccountNo: bill.groupAccountNo,
      amountYuan: bill.amountYuan,
      amountText: bill.amountText,
      billMonth: bill.billMonth,
      ...(bill.groupName ? { groupName: bill.groupName } : {}),
      ...(Number.isFinite(bill.usageKwh) ? { usageKwh: bill.usageKwh } : {}),
    },
    cachedAt: new Date().toISOString(),
  }
  cache.entries[key] = saved
  const path = billCacheFile()
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(cache)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
  return { ...saved.bill, file: key, cached: true }
}
