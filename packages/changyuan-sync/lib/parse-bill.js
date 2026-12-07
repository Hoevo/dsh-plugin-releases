/** Extract the group account, fee, and billing month from a State Grid bill. */

const ACCOUNT = /集团户编号[ \t]*(\d{10,20})/
const MONTH = /账单年月[ \t]*(\d{6})/
const FEE = /本期电费[ \t]*([0-9]+(?:\.[0-9]{1,2})?)[ \t]*元/
const NAME = /集团户名称[ \t]*([^\n]+)/
const USAGE = /本期电量[ \t]*([0-9]+)/
const FILE_STAMP = /(\d{10,20})_(\d{6})/

/**
 * @param {string} text pdftotext -raw output
 * @param {string} [fileName]
 * @returns {{ bill?: object, error?: string }}
 */
export function parseBillText(text, fileName = '') {
  const source = String(text ?? '').replace(/\u0000/g, '')
  const account = source.match(ACCOUNT)?.[1] ?? ''
  const month = source.match(MONTH)?.[1] ?? ''
  const fee = source.match(FEE)?.[1] ?? ''
  const name = source.match(NAME)?.[1]?.trim() ?? ''
  const usage = source.match(USAGE)?.[1] ?? ''
  const stamped = String(fileName).match(FILE_STAMP)
  const groupAccountNo = account || stamped?.[1] || ''
  const billMonth = month || stamped?.[2] || ''
  const missing = [
    !groupAccountNo && '集团户编号',
    !billMonth && '账单年月',
    !fee && '电费',
  ].filter(Boolean)
  if (missing.length > 0) {
    return { error: `缺少${missing.join('、')}` }
  }
  const amountYuan = Number(fee)
  if (!Number.isFinite(amountYuan)) return { error: '电费不是数字' }
  const bill = {
    groupAccountNo,
    amountYuan,
    amountText: fee,
    billMonth,
  }
  if (name) bill.groupName = name
  if (usage) {
    const usageKwh = Number(usage)
    if (Number.isFinite(usageKwh)) bill.usageKwh = usageKwh
  }
  return { bill }
}

/** A name captured from a table header instead of the account line. */
export function groupNameNeedsModel(name) {
  const value = String(name ?? '').replace(/\s+/g, '')
  if (!value) return true
  return value.includes('示数类型') || value.includes('集团户编号') || value.includes('供电单位')
}

/** @param {number[]} amounts */
export function totalYuan(amounts) {
  const cents = amounts.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0)
  return cents / 100
}
