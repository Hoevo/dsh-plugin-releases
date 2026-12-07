/** Upload one parsed bill. Amount and account stay exactly as read from the PDF. */

import { runtimeConfig } from './runtime-config.js'

const trustedOrigin = runtimeConfig.smapiOrigin ? parseOrigin(runtimeConfig.smapiOrigin) : ''
const blockedProjects = new Set((runtimeConfig.blockedProjectIds ?? []).map(String))
const MAX_PDF_BYTES = 20 * 1024 * 1024

function parseOrigin(value) {
  const url = new URL(value)
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password) {
    throw new Error('smapi 地址须使用 HTTPS 或本机 HTTP')
  }
  return url.origin
}

export function allowedSmapiBase(raw) {
  const value = String(raw ?? '').trim()
  if (value && (!trustedOrigin || parseOrigin(value) !== trustedOrigin)) {
    throw new Error('smapi 地址须与宿主配置中的 smapiOrigin 一致')
  }
  return trustedOrigin
}

export async function uploadBill({ base, token, projectId, accountNo, amount, billMonth, filename, bytes, signal }) {
  if (blockedProjects.has(String(projectId))) throw new Error(`项目 ${projectId} 不能挂公建电费`)
  if (!/^\d{1,32}$/.test(accountNo)) throw new Error('集团户编号不能上传')
  if (!/^\d{6}$/.test(billMonth)) throw new Error('账单年月不能上传')
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(amount)) throw new Error('电费格式不能上传')
  if (!bytes?.length) throw new Error('PDF 是空的')
  if (bytes.length > MAX_PDF_BYTES) throw new Error('PDF 超过 20MB')
  if (Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') throw new Error('文件不是 PDF')
  const form = new FormData()
  form.append('accountNo', accountNo)
  form.append('amount', amount)
  form.append('billMonth', billMonth)
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), filename || `${accountNo}_${billMonth}.pdf`)
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(`${base}/v1/projects/${projectId}/publicElectricityBills`, {
    method: 'POST',
    headers,
    body: form,
    signal,
  })
  const text = await response.text()
  let payload
  try {
    payload = text ? JSON.parse(text) : undefined
  } catch {
    payload = undefined
  }
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || text.slice(0, 300)
    const error = new Error(`HTTP ${response.status} ${message}`.trim())
    error.status = response.status
    error.retryAfterMs = response.status === 429 ? retryDelayMs(response) : 0
    throw error
  }
  if (payload?.accountNo !== accountNo || payload?.billMonth !== billMonth) {
    throw new Error('接口返回的户号或账期与 PDF 不一致')
  }
  if (cents(payload?.amount) !== cents(amount)) {
    throw new Error(`接口金额 ${payload?.amount} 与 PDF ${amount} 不一致`)
  }
  return payload
}

function retryDelayMs(response) {
  const retryAfter = response.headers.get('retry-after')?.trim() ?? ''
  if (/^\d+(\.\d+)?$/.test(retryAfter)) return Math.round(Number(retryAfter) * 1000)
  const reset = response.headers.get('x-ratelimit-reset')?.trim() ?? ''
  if (/^\d+$/.test(reset)) {
    const seconds = Number(reset)
    if (seconds > 1_000_000_000) return Math.round(Math.max(0, seconds * 1000 - Date.now()))
    return seconds * 1000
  }
  return 60_000
}

function cents(value) {
  const text = String(value ?? '')
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(text)) return Number.NaN
  const [whole, fraction = ''] = text.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}
