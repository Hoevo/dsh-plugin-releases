import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { accountingPage, expandHome, runtimeConfig } from './runtime-config.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const FEISHU = runtimeConfig.chanjet?.feishu ?? {}
const EXPENSE_SYNC = join(HERE, 'chanjet-expense-sync.py')
const WEBBRIDGE = join(homedir(), '.kimi-webbridge', 'bin', 'kimi-webbridge')
const BUNDLED_PYTHON = join(homedir(), '.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3')
const DAEMON = 'http://127.0.0.1:10086/command'
const ACCOUNTING_PAGE = accountingPage
const ACCOUNTING_SESSION = 'chanjet-haokuaiji'
const ACCOUNTING_GROUP = '好会计'
const ACCOUNTING_SESSIONS = [ACCOUNTING_SESSION, 'chanjet-apply-export', 'chanjet-expense-export', 'chanjet-vendor-export']
const WEBBRIDGE_HELP = 'https://www.kimi.com/zh-cn/features/webbridge'

let egoBusy = false

export async function runChanjet(kind, signal) {
  if (!ACCOUNTING_PAGE) return { ok: false, error: '请在宿主配置中填写好会计账套首页', log: [] }
  if (kind === 'expense' || kind === 'status' || !kind) return await runEgoChanjet(kind || 'status', signal)
  const webbridge = await readWebbridge(signal, { openPage: false })
  const view = {
    running: webbridge.running,
    extensionConnected: webbridge.extensionConnected,
    summary: webbridge.summary,
  }
  const log = webbridge.notes
  if (!webbridge.running || !webbridge.extensionConnected) {
    return { ok: false, error: webbridge.summary, webbridge: view, log }
  }
  if (kind === 'vendor') {
    return {
      ok: false,
      error: '供应商导出要点页面里的可信点击，这个页签不会代点。WebBridge 已连接时，在对话里说「导出供应商列表」。',
      webbridge: view,
      log,
    }
  }
  if (kind === 'apply') {
    const exported = await runCommand('python3', [join(HERE, 'chanjet-apply-export.py')], { signal, timeoutMs: 180_000 })
    log.push(exported.text)
    if (exported.code !== 0) return { ok: false, error: lastLine(exported.text) || '申请单导出失败', webbridge: view, log }
    const file = parseJsonTail(exported.text)?.file
    if (!file) return { ok: false, error: '申请单导出没有返回文件路径', webbridge: view, log }
    const synced = await syncApply(file, signal)
    log.push(synced.text)
    if (synced.code !== 0) return { ok: false, error: lastLine(synced.text) || '申请单同步飞书失败', webbridge: view, log }
    return { ok: true, kind, webbridge: view, log }
  }
  return { ok: false, error: '未知的畅捷通操作', webbridge: view, log }
}

async function runEgoChanjet(kind, signal) {
  if (egoBusy) return { ok: false, kind, error: 'Ego Lite 正在处理另一个好会计操作', log: [] }
  egoBusy = true
  try {
    const check = kind === 'status'
    const args = check ? [EXPENSE_SYNC, 'check'] : [EXPENSE_SYNC]
    const output = await runCommand(pythonWithOpenpyxl(), args, { signal, timeoutMs: check ? 120_000 : 600_000 })
    const log = progressLog(output.text)
    const result = parseJson(output.text)
    const summary = check ? undefined : expenseSummary(result)
    if (output.code !== 0) {
      const error = failureLine(output.text) || (check ? '检查连接失败' : '报销单同步失败')
      return { ok: false, kind, error, log, ...(summary ? { summary } : {}) }
    }
    if (check && result?.ok === true) return { ok: true, kind, log }
    if (summary) return { ok: true, kind, log, summary }
    return { ok: false, kind, error: check ? '检查连接没有返回结果' : '报销单同步没有返回统计', log }
  } finally {
    egoBusy = false
  }
}

async function syncApply(file, signal) {
  const { sshHost, base, applyTable } = FEISHU
  if (!/^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(sshHost ?? '') ||
      ![base, applyTable].every(value => /^[A-Za-z0-9_-]+$/.test(value ?? ''))) {
    throw new Error('请在宿主配置中填写申请单飞书表和 SSH 主机')
  }
  const credentials = readApplyCredentials()
  const dir = mkdtempSync(join(tmpdir(), 'chanjet-apply-'))
  const id = randomBytes(8).toString('hex')
  const rowsPath = join(dir, `chanjet-apply-rows-${id}.json`)
  const credPath = join(dir, `chanjet-apply-cred-${id}.json`)
  try {
    const converted = await runCommand(pythonWithOpenpyxl(), ['-c', CONVERT_ROWS, file, rowsPath], { signal, timeoutMs: 60_000 })
    if (converted.code !== 0) return converted
    writeFileSync(credPath, JSON.stringify({ ...credentials, base, table: applyTable }), { mode: 0o600 })
    const copied = await runCommand('scp', ['-q', rowsPath, credPath, `${sshHost}:/tmp/`], { signal, timeoutMs: 60_000 })
    if (copied.code !== 0) return { code: copied.code, text: `上传到飞书同步宿主失败\n${copied.text}` }
    const remoteRows = '/tmp/' + rowsPath.split('/').pop()
    const remoteCred = '/tmp/' + credPath.split('/').pop()
    return await runCommand('ssh', ['-o', 'BatchMode=yes', sshHost, 'python3', '-s', '-', remoteRows, remoteCred], {
      signal,
      timeoutMs: 120_000,
      input: REMOTE_SYNC,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function pythonWithOpenpyxl() {
  const configured = process.env.CHANJET_PYTHON?.trim()
  if (configured) return expandHome(configured)
  try {
    if (statSync(BUNDLED_PYTHON).isFile()) return BUNDLED_PYTHON
  } catch { /* use the system interpreter */ }
  return 'python3'
}

function readApplyCredentials() {
  let text = ''
  try {
    text = readFileSync(expandHome(FEISHU.applyCredentialsFile ?? ''), 'utf8')
  } catch {
    throw new Error('找不到宿主配置中的申请单飞书凭证文件')
  }
  const appId = text.match(/\| 应用 app_id \| `([^`]+)` \|/)?.[1]
  const appSecret = text.match(/\| 应用 app_secret \| `([^`]+)` \|/)?.[1]
  if (!appId || !appSecret) throw new Error('申请单飞书凭证不完整')
  return { app_id: appId, app_secret: appSecret }
}

async function readWebbridge(signal, { openPage }) {
  const notes = []
  let parsed = await daemonStatus(signal)
  if (parsed.running !== true) {
    const started = await runCommand(WEBBRIDGE, ['start'], { signal, timeoutMs: 20_000 })
    notes.push(started.code === 0 ? '已启动 WebBridge' : `启动 WebBridge 失败：${lastLine(started.text) || '没有输出'}`)
    parsed = await daemonStatus(signal)
  }
  let running = parsed.running === true
  let extensionConnected = parsed.extension_connected === true
  if (running && !extensionConnected && process.platform === 'darwin') {
    notes.push('浏览器扩展未连接，正在打开 Chrome')
    await runCommand('open', ['-a', 'Google Chrome'], { signal, timeoutMs: 15_000 })
    const connected = await waitForExtension(signal)
    if (connected) {
      parsed = connected
      running = true
      extensionConnected = true
      notes.push('Chrome 里的 WebBridge 扩展已连上')
    }
  }
  let pageReady = false
  let reused = false
  if (openPage && running && extensionConnected) {
    const found = await findAccountingPage(signal)
    if (found.page) {
      pageReady = true
      reused = true
      const title = found.page.session ? await pageTitle(found.page.session, signal) : ''
      notes.push(`复用 Chrome 已有好会计标签${found.page.session ? `（${found.page.session}）` : ''}${title ? `，标题「${title}」` : ''}，没有新开`)
    } else if (found.error) {
      notes.push(found.error)
    } else {
      notes.push('Chrome 里没有好会计标签，正在用 WebBridge 新开一页')
      const opened = await openAccountingPage(signal)
      if (opened.page) {
        pageReady = true
        reused = opened.page.reused === true
        const title = await pageTitle(opened.page.session, signal)
        notes.push(reused
          ? `复用已有标签并在原地打开好会计${title ? `，标题「${title}」` : ''}，没有新开`
          : `已在 Chrome 新开好会计（标签组「${ACCOUNTING_GROUP}」，要关时跟我说）。${title ? `标题「${title}」` : opened.page.url}`)
      } else {
        notes.push(opened.error || '打开好会计页面失败')
      }
    }
  }
  let summary = connectionSummary({ running, extensionConnected, openPage, pageReady, reused })
  if (openPage && running && extensionConnected && !pageReady) {
    const detail = [...notes].reverse().find((line) => line && !line.startsWith('WebBridge'))
    if (detail) summary = detail
  }
  if (!notes.includes(summary)) notes.push(summary)
  return { running, extensionConnected, summary, notes, pageReady: openPage ? pageReady : extensionConnected }
}

function connectionSummary({ running, extensionConnected, openPage, pageReady, reused }) {
  if (!running) return 'WebBridge 没有运行'
  if (!extensionConnected) return `WebBridge 在运行，但 Chrome 扩展未连接。请打开 ${WEBBRIDGE_HELP} 连接扩展`
  if (!openPage) return 'WebBridge 已连接'
  if (pageReady && reused) return 'WebBridge 已连接，已复用 Chrome 里的好会计标签'
  if (pageReady) return 'WebBridge 已连接，好会计页面已打开'
  return 'WebBridge 已连接，但没能打开好会计页面'
}

async function daemonStatus(signal) {
  const output = await runCommand(WEBBRIDGE, ['status'], { signal, timeoutMs: 10_000 })
  return parseJson(output.text) ?? {}
}

async function waitForExtension(signal) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await delay(1000, signal)
    const parsed = await daemonStatus(signal)
    if (parsed.extension_connected === true) return parsed
  }
  return null
}

async function findAccountingPage(signal) {
  const problems = []
  for (const session of ACCOUNTING_SESSIONS) {
    const found = await webbridgeCommand('find_tab', { url: ACCOUNTING_PAGE, active: false }, session, signal)
    if (commandOk(found)) {
      const info = tabInfo(found)
      return { page: { session, url: info.url || ACCOUNTING_PAGE, tabId: info.tabId, reused: true } }
    }
    if (!isNoTab(found)) problems.push(`${session}: ${errorText(found) || '查找标签失败'}`)
  }
  const chromeTabs = await listChromeAccountingTabs(signal)
  if (chromeTabs.length) {
    const tab = chromeTabs.find((item) => item.active) || chromeTabs[0]
    if (!tab.active) {
      const focused = await focusChromeTab(tab, signal)
      if (!focused.ok) problems.push(focused.error || '无法切到已有的好会计标签')
    }
    const borrowed = await webbridgeCommand('find_tab', { url: ACCOUNTING_PAGE, active: true }, ACCOUNTING_SESSION, signal)
    if (commandOk(borrowed)) {
      const info = tabInfo(borrowed)
      return { page: { session: ACCOUNTING_SESSION, url: info.url || tab.url, tabId: info.tabId, reused: true } }
    }
    return { page: { url: tab.url, reused: true } }
  }
  return problems.length ? { error: problems.join('；') } : {}
}

async function openAccountingPage(signal) {
  const listed = await webbridgeCommand('list_tabs', {}, ACCOUNTING_SESSION, signal)
  const tabs = listed?.data?.tabs || []
  if (tabs.length) {
    const current = String(tabs[0].url || '').split('#')[0]
    const picked = await webbridgeCommand('find_tab', { url: current || ACCOUNTING_PAGE, active: false }, ACCOUNTING_SESSION, signal)
    if (!commandOk(picked)) return { error: errorText(picked) || '已有标签但无法选中，没有新开' }
    const before = tabInfo(picked).tabId
    const nav = await webbridgeCommand('navigate', { url: ACCOUNTING_PAGE }, ACCOUNTING_SESSION, signal)
    const after = tabInfo(nav).tabId
    if (!commandOk(nav) || (before != null && after != null && after !== before)) {
      return { error: '原地打开失败，没有新开标签' }
    }
    return { page: { session: ACCOUNTING_SESSION, url: tabInfo(nav).url || ACCOUNTING_PAGE, tabId: after ?? before, reused: true } }
  }
  const nav = await webbridgeCommand('navigate', {
    url: ACCOUNTING_PAGE,
    newTab: true,
    group_title: ACCOUNTING_GROUP,
  }, ACCOUNTING_SESSION, signal)
  if (!commandOk(nav)) return { error: errorText(nav) || '打开好会计页面失败' }
  const info = tabInfo(nav)
  return { page: { session: ACCOUNTING_SESSION, url: info.url || ACCOUNTING_PAGE, tabId: info.tabId, reused: false } }
}

async function listChromeAccountingTabs(signal) {
  if (process.platform !== 'darwin') return []
  const script = `
tell application "Google Chrome"
  set out to ""
  set wi to 0
  repeat with w in windows
    set wi to wi + 1
    set ti to 0
    repeat with t in tabs of w
      set ti to ti + 1
      set u to URL of t
      if u starts with ${JSON.stringify(ACCOUNTING_PAGE)} then
        set marker to "0"
        if t is active tab of w then set marker to "1"
        set out to out & wi & "||" & ti & "||" & marker & "||" & u & linefeed
      end if
    end repeat
  end repeat
  return out
end tell
`
  const output = await runCommand('osascript', ['-'], { signal, timeoutMs: 15_000, input: script })
  if (output.code !== 0) return []
  return output.text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [windowIndex, tabIndex, active, ...url] = line.split('||')
    return { windowIndex: Number(windowIndex), tabIndex: Number(tabIndex), active: active === '1', url: url.join('\t') }
  }).filter((tab) => tab.windowIndex && tab.tabIndex && tab.url)
}

async function focusChromeTab(tab, signal) {
  const script = `
tell application "Google Chrome"
  set active tab index of window ${tab.windowIndex} to ${tab.tabIndex}
end tell
`
  const output = await runCommand('osascript', ['-'], { signal, timeoutMs: 15_000, input: script })
  return output.code === 0 ? { ok: true } : { ok: false, error: lastLine(output.text) || '无法切到已有的好会计标签' }
}

async function pageTitle(session, signal) {
  if (!session) return ''
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) await delay(1000, signal)
    const snap = await webbridgeCommand('snapshot', {}, session, signal)
    const title = typeof snap?.data?.title === 'string' ? snap.data.title.trim() : ''
    if (title) return title
  }
  return ''
}

async function webbridgeCommand(action, args, session, signal) {
  try {
    const response = await fetch(DAEMON, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, args, session }),
      signal: linkSignals(signal, 30_000),
    })
    const text = await response.text()
    const parsed = parseJson(text) ?? { ok: false, error: text.slice(0, 500) }
    if (!response.ok && !commandOk(parsed)) {
      parsed.ok = false
      if (!errorText(parsed)) parsed.error = `HTTP ${response.status}`
    }
    return parsed
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function commandOk(result) {
  return result?.ok === true || result?.success === true
}

function isNoTab(result) {
  return /no tab matching/i.test(errorText(result))
}

function errorText(result) {
  const error = result?.error ?? result?.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') return String(error.message || error.code || '')
  return ''
}

function tabInfo(result) {
  const data = result?.data && typeof result.data === 'object' ? result.data : result ?? {}
  return {
    url: typeof data.url === 'string' ? data.url : '',
    tabId: data.tabId,
  }
}

function linkSignals(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  timeout.addEventListener('abort', abort, { once: true })
  return controller.signal
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('已取消'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('已取消'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function runCommand(command, args, { signal, timeoutMs, input }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
    const onAbort = () => child.kill('SIGTERM')
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ code: 1, text: error.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ code: code ?? 1, text: `${stdout}${stderr}`.trim() })
    })
    if (input) child.stdin.end(input)
    else child.stdin.end()
  })
}

function parseJson(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return undefined
  try {
    return JSON.parse(raw)
  } catch { /* status and export output mix a JSON line with other logs */ }
  const lines = raw.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('{') && line.endsWith('}'))
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index])
    } catch { /* try the previous JSON line */ }
  }
  return parseJsonTail(raw)
}

function parseJsonTail(text) {
  const start = String(text ?? '').lastIndexOf('{')
  const end = String(text ?? '').lastIndexOf('}')
  if (start < 0 || end < start) return undefined
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return undefined
  }
}

function lastLine(text) {
  return String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean).at(-1) ?? ''
}

function progressLog(text) {
  return String(text ?? '').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('{') && !line.startsWith('FAIL:'))
}

function failureLine(text) {
  const fail = String(text ?? '').split('\n').map((line) => line.trim()).find((line) => line.startsWith('FAIL:'))
  return fail ? fail.slice(5).trim() : lastLine(progressLog(text).join('\n'))
}

function namedList(label, items) {
  return Array.isArray(items) && items.length ? `${label}：${items.join('、')}` : ''
}

function syncErrorNotes(errors) {
  if (!Array.isArray(errors)) return []
  const labels = { create: '新建', full_update: '整行更新', limited_update: '状态更新', delete: '删除' }
  return errors.flatMap(error => Object.entries(error).map(([stage, details]) => {
    if (stage === 'verify') return `飞书回读 ${details.coded} 条，预期 ${details.expected} 条，本批缺 ${details.missing ?? 0} 条，状态不一致 ${details.status_mismatches ?? 0} 条，范围内多 ${details.residual?.length ?? 0} 条`
    if (stage === 'delete_blocked') return `删除保护：候选 ${details.candidates} 条，超过阈值 ${details.threshold} 条`
    return `飞书${labels[stage] ?? '写入'}失败（错误码 ${details?.code ?? '未知'}）`
  }))
}

function expenseSummary(parsed) {
  const sync = parsed?.sync
  if (!sync || typeof sync !== 'object') return undefined
  const verify = sync.verify && typeof sync.verify === 'object' ? sync.verify : {}
  const bank = sync.bank && typeof sync.bank === 'object' ? sync.bank : {}
  const apply = sync.apply && typeof sync.apply === 'object' ? sync.apply : {}
  const expenseId = sync.expense_id && typeof sync.expense_id === 'object' ? sync.expense_id : {}
  const removed = sync.delete && typeof sync.delete === 'object' ? sync.delete : {}
  const notes = [
    namedList('没有供应商对照', bank.no_vendor),
    namedList('没有银行信息', bank.no_bank_info),
    namedList('申请单没对上', apply.no_match),
    namedList('没有报销单 ID', expenseId.missing),
    ...(Array.isArray(parsed.warnings) ? parsed.warnings.map((item) => String(item || '').trim()) : []),
    namedList('飞书没有对应列，原 Excel 已保留', sync.unmapped_fields),
    ...syncErrorNotes(sync.errors),
  ].filter(Boolean)
  const residual = Array.isArray(verify.residual) ? verify.residual.length : 0
  const verified = Number.isInteger(verify.expected) && verify.coded === verify.expected &&
    residual === 0 && !verify.missing && !verify.status_mismatches && !(Array.isArray(sync.errors) && sync.errors.length)
  const file = typeof parsed.file === 'string' ? parsed.file.split('/').pop() : ''
  return {
    rows: Number(parsed.rows) || 0,
    created: Number(sync.create) || 0,
    fullUpdate: Number(sync.full_update) || 0,
    limitedUpdate: Number(sync.limited_update) || 0,
    payDate: Number(sync.limited_with_paydate) || 0,
    bankFilled: Number(bank.filled) || 0,
    applyFilled: Number(apply.filled) || 0,
    expenseIdFilled: Number(expenseId.filled) || 0,
    deleted: Array.isArray(removed.deleted) ? removed.deleted.length : 0,
    kept: Number(verify.coded) || 0,
    verified,
    file,
    notes,
  }
}

const CONVERT_ROWS = `
import json, sys
import openpyxl
wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
ws = wb.worksheets[0]
headers = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
numbers = {"申请金额", "累计报销金额", "申请剩余金额"}
rows = []
for row in range(2, ws.max_row + 1):
    record = {}
    for index, name in enumerate(headers):
        if not name:
            continue
        value = ws.cell(row, index + 1).value
        if value is None or value == "":
            record[str(name)] = None
        elif str(name) in numbers:
            record[str(name)] = float(value)
        else:
            record[str(name)] = str(value).strip()
    rows.append(record)
json.dump(rows, open(sys.argv[2], "w"), ensure_ascii=False)
print("rows", len(rows))
`

const REMOTE_SYNC = `
import json, os, sys, urllib.request
rows_path, cred_path = sys.argv[1], sys.argv[2]
cred = json.load(open(cred_path))
os.remove(cred_path)
APP = cred["app_id"]
SECRET = cred["app_secret"]
BASE = cred["base"]
TABLE = cred["table"]

def req(method, url, token=None, body=None):
    request = urllib.request.Request(url, method=method)
    if token:
        request.add_header("Authorization", "Bearer " + token)
    data = None
    if body is not None:
        request.add_header("Content-Type", "application/json")
        data = json.dumps(body).encode()
    with urllib.request.urlopen(request, data=data) as response:
        return json.load(response)

token = req("POST", "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
            body={"app_id": APP, "app_secret": SECRET})["tenant_access_token"]
api = f"https://open.feishu.cn/open-apis/bitable/v1/apps/{BASE}/tables/{TABLE}/records"
existing = {}
page = None
while True:
    url = api + "?page_size=500" + (f"&page_token={page}" if page else "")
    data = req("GET", url, token)
    assert data["code"] == 0, data.get("msg")
    for item in (data["data"].get("items") or []):
        code = item["fields"].get("单据编码")
        if isinstance(code, str) and code.strip():
            existing[code.strip()] = item["record_id"]
    if not data["data"].get("has_more"):
        break
    page = data["data"]["page_token"]
rows = json.load(open(rows_path))
to_create, to_update = [], []
for row in rows:
    code = (row.get("单据编码") or "").strip()
    if not code:
        continue
    if code in existing:
        to_update.append({"record_id": existing[code], "fields": row})
    else:
        to_create.append({"fields": row})
stats = {"existing": len(existing), "create": len(to_create), "update": len(to_update), "errors": []}

def batch(url, records, tag):
    for index in range(0, len(records), 500):
        data = req("POST", url, token, {"records": records[index:index + 500]})
        if data["code"] != 0:
            stats["errors"].append({tag: data.get("msg") or data.get("code")})

if to_create:
    batch(api + "/batch_create", to_create, "create")
if to_update:
    batch(api + "/batch_update", to_update, "update")
print(json.dumps(stats, ensure_ascii=False))
os.remove(rows_path)
`
