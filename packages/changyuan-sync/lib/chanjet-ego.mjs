const RESULT = 'CHANGYUAN_EGO_RESULT '
const EXPENSE_ID = 'expenseReimbursementVoucher-history-detail'
const EXPENSE_ROUTE = `#/${EXPENSE_ID}`
const COMPANY_PAGE = new URL(request.accountingPage)
const CHANJET_PORTAL = 'https://www.chanjet.com'
const CHANJET_ACCOUNTING = 'https://h.chanjet.com'
const ACCOUNTING_LINK = 'loc=role:link[name="好会计"]'
const ENTER_ACCOUNTING = 'loc=role:link[name="进入好会计"]'
const EXPORT_BUTTON = 'loc=role:button[name="导出"]'
const EXPORT_TEXT = 'text="导出"'
const DETAIL_TOGGLE = 'text="显示明细"'
const DOWNLOAD_LINK = 'loc=role:link[name*="鼠标右击链接"]'

class ChanjetError extends Error {}

function parseUrl(value) {
  if (!value) return null
  try { return new URL(value) } catch { return null }
}

function isCompanyPage(url) {
  return url?.origin === COMPANY_PAGE.origin && url.pathname === COMPANY_PAGE.pathname
}

function isExpensePage(value) {
  const url = parseUrl(value)
  return isCompanyPage(url) && url.hash.split('?')[0] === EXPENSE_ROUTE
}

function expenseUrl() {
  const params = new URLSearchParams({
    pageId: EXPENSE_ID,
    pageParams: JSON.stringify({
      routeId: EXPENSE_ID,
      path: EXPENSE_ID,
      tabLabel: '报销单列表',
      originalName: '报销单列表',
      menuNodeId: 11919,
      menuInfo: { publishSourceType: '', userDefine: false, routeParams: {} },
      traceRoute: true,
      routeParams: {},
    }),
    tabId: EXPENSE_ID,
    _k: '7l34qs',
  })
  return `${COMPANY_PAGE.href}${EXPENSE_ROUTE}?${params}`
}

async function openSpace() {
  const space = (await listTaskSpaces()).find(({ id }) => id === request.spaceId)
  if (!space) throw new ChanjetError('找不到配置指定的 Ego Lite 工作区')
  if (space.ownership === 'agent') return await taskSpace(space.id)
  if (request.action === 'release') return null
  if (request.action === 'ids') throw new ChanjetError('Ego Lite 工作区的控制权已交回，请重新同步')
  if (space.ownership === 'agentDelegatedToUser') return await takeOverTaskSpace(space.id)
  return await claimTaskSpace(space.id)
}

function selectTab(tabs, matches) {
  const candidates = tabs.filter(matches)
  const tab = candidates.length === 1 ? candidates[0] : candidates.find(item => item.active)
  if (!tab && candidates.length > 1) throw new ChanjetError('请在 Ego Lite 中选中要使用的好会计标签页')
  return tab
}

async function useTab(task, tab) {
  return tab.label ? task.page(tab.label) : await task.adopt(tab.page)
}

async function waitForTab(task, currentPage, matches, failure) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const tab = selectTab(await task.tabs(), matches)
    if (tab) return await useTab(task, tab)
    await currentPage.waitForTimeout(500)
  }
  throw new ChanjetError(failure)
}

async function openCompanyPage(task, tabs) {
  const origin = tab => parseUrl(tab.url)?.origin
  const product = selectTab(tabs, tab => origin(tab) === CHANJET_ACCOUNTING)
  let page
  if (product) {
    page = await useTab(task, product)
  } else {
    const portal = selectTab(tabs, tab => origin(tab) === CHANJET_PORTAL)
    if (!portal) throw new ChanjetError('请在 Ego Lite 的指定工作区打开畅捷通并登录好会计')
    const portalPage = await useTab(task, portal)
    await portalPage.click(ACCOUNTING_LINK, { label: '打开畅捷通好会计' })
    page = await waitForTab(task, portalPage, tab => origin(tab) === CHANJET_ACCOUNTING, '畅捷通未打开好会计入口')
  }

  for (let attempt = 0; attempt < 20; attempt++) {
    const current = parseUrl(await page.url())
    if (isCompanyPage(current)) return page
    if (current?.origin !== CHANJET_ACCOUNTING) break
    const enter = await page.evaluate(() => [...document.querySelectorAll('a')].some(link =>
      link.getClientRects().length && link.innerText?.trim() === '进入好会计'))
    if (enter) {
      await page.click(ENTER_ACCOUNTING, { label: '进入已登录好会计' })
      return await waitForTab(task, page, tab => isCompanyPage(parseUrl(tab.url)), '好会计未打开配置指定的公司账套')
    }
    await page.waitForTimeout(500)
  }
  throw new ChanjetError('请在 Ego Lite 登录好会计后重试')
}

async function openExpensePage(task) {
  const tabs = await task.tabs()
  const report = selectTab(tabs, tab => isExpensePage(tab.url) &&
    (!request.targetId || tab.targetId === request.targetId))
  if (report) {
    const page = await useTab(task, report)
    if (isExpensePage(await page.url())) return page
  }
  if (request.targetId) throw new ChanjetError('原报销单标签页已离开，无法读取本次导出的单据 ID')

  const account = selectTab(tabs, tab => isCompanyPage(parseUrl(tab.url)))
  const page = account ? await useTab(task, account) : await openCompanyPage(task, tabs)
  if (!isCompanyPage(parseUrl(await page.url()))) throw new ChanjetError('好会计未打开配置指定的公司账套')
  await page.goto(expenseUrl(), { waitUntil: 'commit', timeout: 20_000 })
  return page
}

async function expenseState(page) {
  return await page.evaluate(() => {
    const text = document.body?.innerText || ''
    const label = [...document.querySelectorAll('label, span')].find(node => node.innerText?.trim() === '显示明细')
    const checkbox = label?.querySelector('input') ?? label?.closest('label')?.querySelector('input')
    const exportButton = [...document.querySelectorAll('button, [role="button"]')].some(button =>
      button.getClientRects().length && (button.getAttribute('aria-label') || button.innerText?.trim()) === '导出')
    const oldDownload = [...document.querySelectorAll('a')].some(link =>
      link.getClientRects().length && link.innerText?.includes('鼠标右击链接'))
    return { ready: text.includes('报销单列表') && text.includes('导出'), showDetail: !!checkbox?.checked, exportButton, oldDownload }
  })
}

async function waitForExpenseState(page) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const url = await page.url()
    if (!isCompanyPage(parseUrl(url))) throw new ChanjetError('请在 Ego Lite 登录并进入配置指定的好会计账套')
    if (isExpensePage(url)) {
      const state = await expenseState(page)
      if (state.ready) return state
    }
    await page.waitForTimeout(500)
  }
  throw new ChanjetError('好会计报销单列表尚未加载，请检查登录和账套权限后重试')
}

async function exportExpenses(page, { showDetail, exportButton, oldDownload }) {
  if (oldDownload) throw new ChanjetError('请在 Ego Lite 关闭上一次的导出结果后重试')
  try {
    if (showDetail) {
      await page.click(DETAIL_TOGGLE)
      if ((await expenseState(page)).showDetail) throw new ChanjetError('无法取消「显示明细」')
      await page.waitForTimeout(2_000)
    }
    await page.click(exportButton ? EXPORT_BUTTON : EXPORT_TEXT)
    await page.waitForSelector(DOWNLOAD_LINK, { state: 'visible', timeout: 60_000 })
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.click(DOWNLOAD_LINK),
    ])
    await download.saveAs(request.destination)
  } finally {
    if (showDetail && isExpensePage(await page.url()) && !(await expenseState(page)).showDetail) {
      await page.click(DETAIL_TOGGLE)
    }
  }
}

async function run() {
  const task = await openSpace()
  if (!task) return {}
  let keepControl = false
  try {
    if (request.action === 'release') return {}
    const page = await openExpensePage(task)
    if (request.action === 'ids') {
      const result = await page.evaluate(request.script)
      keepControl = true
      return { result }
    }
    const state = await waitForExpenseState(page)
    if (request.action === 'check') return {}
    if (request.action !== 'export') throw new ChanjetError('未知的好会计浏览器操作')
    await exportExpenses(page, state)
    keepControl = request.keepControl
    return { targetId: page.targetId }
  } finally {
    if (!keepControl) await task.finish({ keep: 'all' })
  }
}

try {
  console.log(RESULT + JSON.stringify({ ok: true, ...await run() }))
} catch (error) {
  const code = /^EGO_[A-Z0-9_]+$/.test(error?.code) ? `（${error.code}）` : ''
  const message = error instanceof ChanjetError ? error.message : `Ego Lite 操作失败${code}，请确认工作区已授权、好会计标签页仍打开`
  console.log(RESULT + JSON.stringify({ ok: false, error: message }))
}
