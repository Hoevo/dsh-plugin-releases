window.__ModuleLoader__.load({
  id: '@hoevo/dsh-changyuan-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const copy = {
      zh: {
        label: '畅苑数据同步',
        title: '畅苑数据同步',
        intro: '同步畅苑物业数据。电费是其中一个页签。',
        tabElectricity: '电费',
        tabChanjet: '畅捷通',
        chanjetIntro: '从好会计导出单据。检查连接和报销单都用无头浏览器，不占用当前窗口。供应商不代点。申请单按钮暂时关闭。',
        chanjetApply: '同步申请单',
        chanjetExpense: '同步报销单',
        chanjetVendor: '供应商',
        chanjetStatus: '检查连接',
        expenseResult: '同步结果',
        expenseVerified: '已写入飞书，核对通过',
        expenseUnverified: '已写入飞书，核对没通过',
        expenseCaption: '报销单同步统计',
        expenseItem: '项目',
        expenseCount: '数量',
        expenseRows: '本次导出',
        expenseCreated: '新建',
        expenseFull: '整行更新',
        expenseLimited: '只改支付和单据状态',
        expensePayDate: '其中写入支付日期',
        expenseBank: '补银行信息',
        expenseApply: '补申请单',
        expenseId: '补报销单 ID',
        expenseDeleted: '删除',
        expenseKept: '飞书账内单据',
        electricityIntro: '从指定腾讯邮箱读取电费 PDF，提取集团户编号、电费和账单年月，并上传到对应小区。',
        mailbox: '腾讯邮箱',
        query: '搜索关键词',
        limit: '最多邮件数',
        path: '本地 PDF 或文件夹',
        provider: '模型提供方',
        model: '模型',
        effort: '推理强度',
        effortDefault: '使用模型默认',
        useModel: '用模型补全换行的户名',
        noProviders: '没有可用模型。请先在设置的模型页添加提供方。',
        fetch: '读取邮箱',
        parse: '解析本地 PDF',
        sync: '同步到接口',
        save: '保存设置',
        empty: '还没有账单。',
        log: '日志',
        logEmpty: '还没有日志。',
        loaded: '已载入',
        account: '集团户编号',
        month: '账单年月',
        fee: '电费（元）',
        name: '集团户名称',
        project: '项目',
        uploaded: '已上传',
        cached: '已记录，不重复上传',
        failed: '未上传',
        total: '合计',
        working: '正在读取…',
        syncing: '正在同步，每张账单间隔约 6 秒…',
      },
      en: {
        label: 'Changyuan sync',
        title: 'Changyuan data sync',
        intro: 'Sync Changyuan property data. Electricity is one tab.',
        tabElectricity: 'Electricity',
        tabChanjet: 'Chanjet',
        chanjetIntro: 'Export from Chanjet. Connection check and expenses both use a headless browser and do not take the current window. Vendors are not clicked. The apply-form button is temporarily off.',
        chanjetApply: 'Sync apply forms',
        chanjetExpense: 'Sync expenses',
        chanjetVendor: 'Vendors',
        chanjetStatus: 'Check connection',
        expenseResult: 'Sync result',
        expenseVerified: 'Written to Feishu. The check passed.',
        expenseUnverified: 'Written to Feishu. The check did not pass.',
        expenseCaption: 'Expense sync counts',
        expenseItem: 'Item',
        expenseCount: 'Count',
        expenseRows: 'Exported',
        expenseCreated: 'Created',
        expenseFull: 'Fully updated',
        expenseLimited: 'Status only',
        expensePayDate: 'Payment date written',
        expenseBank: 'Bank details filled',
        expenseApply: 'Apply forms filled',
        expenseId: 'Expense IDs filled',
        expenseDeleted: 'Deleted',
        expenseKept: 'Rows now in Feishu',
        electricityIntro: 'Read electricity-bill PDFs from a Tencent mailbox, then upload each bill to its community project.',
        mailbox: 'Tencent mailbox',
        query: 'Search',
        limit: 'Message limit',
        path: 'Local PDF or folder',
        provider: 'Provider',
        model: 'Model',
        effort: 'Reasoning effort',
        effortDefault: 'Model default',
        useModel: 'Use the model to recover wrapped account names',
        noProviders: 'No models are available. Add a provider in model settings first.',
        fetch: 'Read mailbox',
        parse: 'Parse local PDFs',
        sync: 'Sync to API',
        save: 'Save settings',
        empty: 'No bills yet.',
        log: 'Log',
        logEmpty: 'No log yet.',
        loaded: 'Loaded',
        account: 'Group account',
        month: 'Billing month',
        fee: 'Fee (CNY)',
        name: 'Account name',
        project: 'Project',
        uploaded: 'Uploaded',
        cached: 'Already sent',
        failed: 'Not uploaded',
        total: 'Total',
        working: 'Reading…',
        syncing: 'Syncing, about 6 seconds between bills…',
      },
    }

    function useCopy(ctx) {
      let locale
      try { locale = ctx.get('locale') } catch { locale = undefined }
      const read = React.useCallback(() => {
        try {
          const active = locale?.getLocale?.().active ?? document.documentElement.lang
          return String(active || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en'
        } catch {
          return 'zh'
        }
      }, [locale])
      const [lang, setLang] = React.useState(read)
      React.useEffect(() => {
        if (!locale?.subscribe) return undefined
        return locale.subscribe(() => setLang(read()))
      }, [locale, read])
      return copy[lang]
    }

    function Icon(props) {
      const size = props.size || 24
      return h('svg', {
        viewBox: '0 0 64 64',
        width: size,
        height: size,
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('rect', { x: 10, y: 10, width: 44, height: 44, rx: 12, fill: 'currentColor', opacity: props.active ? 1 : 0.72 }),
      h('path', {
        d: 'M32 18a14 14 0 0 1 12 6.5M44 18v7h-7M32 46a14 14 0 0 1-12-6.5M20 46v-7h7',
        fill: 'none',
        stroke: 'var(--dsw-alias-bg-base, #fff)',
        strokeWidth: 3.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function expenseResult(text, summary) {
      const rows = [
        [text.expenseRows, summary.rows],
        [text.expenseCreated, summary.created],
        [text.expenseFull, summary.fullUpdate],
        [text.expenseLimited, summary.limitedUpdate],
        [text.expensePayDate, summary.payDate],
        [text.expenseBank, summary.bankFilled],
        [text.expenseApply, summary.applyFilled],
        [text.expenseId, summary.expenseIdFilled],
        [text.expenseDeleted, summary.deleted],
        [text.expenseKept, summary.kept],
      ]
      return h('section', { 'aria-labelledby': 'chanjet-expense-result', style: resultSectionStyle },
        h('h2', { id: 'chanjet-expense-result', style: resultTitleStyle }, text.expenseResult),
        h('p', { role: 'status', style: resultStatusStyle }, summary.verified ? text.expenseVerified : text.expenseUnverified),
        summary.file ? h('p', { style: fileStyle }, summary.file) : null,
        h('table', { style: tableStyle },
          h('caption', { style: captionStyle }, text.expenseCaption),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', style: thStyle }, text.expenseItem),
            h('th', { scope: 'col', style: { ...thStyle, textAlign: 'right' } }, text.expenseCount),
          )),
          h('tbody', null, rows.map(([label, count]) => h('tr', { key: label },
            h('th', { scope: 'row', style: thStyle }, label),
            h('td', { style: countStyle }, String(count ?? 0)),
          ))),
        ),
        Array.isArray(summary.notes) && summary.notes.length
          ? h('ul', { style: noteListStyle }, summary.notes.map((note) => h('li', { key: note, style: noteStyle }, note)))
          : null,
      )
    }

    function Panel() {
      const ctx = Panel.ctx
      const text = useCopy(ctx)
      const [mailbox, setMailbox] = React.useState('')
      const [query, setQuery] = React.useState('电费')
      const [limit, setLimit] = React.useState(20)
      const [path, setPath] = React.useState('')
      const [provider, setProvider] = React.useState('')
      const [model, setModel] = React.useState('')
      const [reasoningEffort, setReasoningEffort] = React.useState('')
      const [useModel, setUseModel] = React.useState(false)
      const [providers, setProviders] = React.useState([])
      const [models, setModels] = React.useState([])
      const [efforts, setEfforts] = React.useState([])
      const [status, setStatus] = React.useState('')
      const [log, setLog] = React.useState([])
      const logRef = React.useRef(null)
      const [busy, setBusy] = React.useState(false)
      const [result, setResult] = React.useState(null)
      const [expenseSummary, setExpenseSummary] = React.useState(null)
      const [expenseError, setExpenseError] = React.useState('')
      const [tab, setTab] = React.useState('electricity')

      const loadCatalog = React.useCallback(async (nextProvider, nextModel) => {
        const response = await fetch('/tencent-electricity-bills', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'catalog', provider: nextProvider || '', model: nextModel || '' }),
        })
        const payload = await response.json()
        if (!response.ok || payload.ok === false) throw new Error(payload.error || `HTTP ${response.status}`)
        setProviders(payload.providers || [])
        setModels(nextProvider ? payload.models || [] : [])
        setEfforts(nextProvider && nextModel ? payload.efforts || [] : [])
      }, [])

      React.useEffect(() => {
        const stored = readStored()
        if (stored?.path) setPath(stored.path)
        let cancelled = false
        fetch('/tencent-electricity-bills')
          .then((response) => response.json())
          .then(async (payload) => {
            if (cancelled || !payload?.ok) return
            setMailbox(payload.mailbox || '')
            setQuery(payload.query || '电费')
            setLimit(payload.limit || 20)
            setProvider(payload.provider || '')
            setModel(payload.model || '')
            setReasoningEffort(payload.reasoningEffort || '')
            setUseModel(Boolean(payload.useModel))
            if (Array.isArray(payload.bills)) {
              setResult(payload)
              pushLog(`${text.loaded} ${payload.bills.length} 张`)
            }
            await loadCatalog(payload.provider || '', payload.model || '')
          })
          .catch(() => {})
        return () => { cancelled = true }
      }, [loadCatalog, text.loaded])

      function pushLog(message) {
        const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false })
        const lines = String(message ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
        if (!lines.length) return
        setLog((prev) => [...prev, ...lines.map((line) => `${stamp}  ${line}`)].slice(-200))
      }

      React.useEffect(() => {
        const node = logRef.current
        if (node) node.scrollTop = node.scrollHeight
      }, [log])

      function remember(next) {
        const form = {
          mailbox, query, limit, path, provider, model, reasoningEffort, useModel, ...next,
        }
        localStorage.setItem('tencent-electricity-bills', JSON.stringify(form))
      }

      async function chanjetRun(kind) {
        setBusy(true)
        const label = kind === 'apply' ? text.chanjetApply : kind === 'expense' ? text.chanjetExpense : kind === 'vendor' ? text.chanjetVendor : text.chanjetStatus
        if (kind === 'expense') {
          setExpenseSummary(null)
          setExpenseError('')
        }
        pushLog(label)
        try {
          const response = await fetch('/tencent-electricity-bills', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'chanjet', kind }),
          })
          const payload = await response.json()
          const lines = Array.isArray(payload.log) ? payload.log.map((line) => String(line).trim()).filter(Boolean) : []
          if (lines.length) pushLog(lines.join('\n'))
          if (payload.summary) setExpenseSummary(payload.summary)
          if (!response.ok || payload.ok === false) {
            const message = payload.error || `HTTP ${response.status}`
            setStatus(message)
            if (kind === 'expense' && !payload.summary) setExpenseError(message)
            if (!lines.includes(message)) pushLog(message)
            return
          }
          if (!lines.length) pushLog(label)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          setStatus(message)
          if (kind === 'expense') setExpenseError(message)
          pushLog(message)
        } finally {
          setBusy(false)
        }
      }

      async function run(action) {
        setBusy(true)
        const working = action === 'sync' ? text.syncing : text.working
        setStatus(working)
        pushLog(working)
        remember()
        try {
          const response = await fetch('/tencent-electricity-bills', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action, mailbox, query, limit: Number(limit), path, provider, model, reasoningEffort, useModel,
            }),
          })
          const payload = await response.json()
          if (!response.ok || payload.ok === false) throw new Error(payload.error || `HTTP ${response.status}`)
          if (action === 'save') {
            setStatus(text.save)
            pushLog(text.save)
            return
          }
          setResult(payload)
          const problems = [...(payload.errors || []), ...(payload.skipped || [])]
          const summary = `${(payload.bills || []).length} 张，合计 ${payload.totalYuan ?? ''} 元`
          setStatus(problems.length ? problems.join('\n') : summary)
          pushLog(problems.length ? `${summary}\n${problems.join('\n')}` : summary)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          setStatus(message)
          pushLog(message)
        } finally {
          setBusy(false)
        }
      }

      const bills = result?.bills || []
      return h('section', { 'aria-label': text.title, style: panelStyle },
        h('style', null, css),
        h('h1', { style: titleStyle }, text.title),
        h('p', { style: introStyle }, text.intro),
        h('div', { role: 'tablist', 'aria-label': text.title, style: tabListStyle },
          h('button', {
            type: 'button',
            role: 'tab',
            id: 'teb-tab-electricity',
            'aria-selected': tab === 'electricity',
            'aria-controls': 'teb-panel-electricity',
            onClick: () => setTab('electricity'),
            style: tab === 'electricity' ? tabActiveStyle : tabStyle,
          }, text.tabElectricity),
          h('button', {
            type: 'button',
            role: 'tab',
            id: 'teb-tab-chanjet',
            'aria-selected': tab === 'chanjet',
            'aria-controls': 'teb-panel-chanjet',
            onClick: () => setTab('chanjet'),
            style: tab === 'chanjet' ? tabActiveStyle : tabStyle,
          }, text.tabChanjet),
        ),
        tab !== 'electricity' ? null : h('div', {
          role: 'tabpanel',
          id: 'teb-panel-electricity',
          'aria-labelledby': 'teb-tab-electricity',
          style: splitStyle,
        },
        h('div', { style: mainColumnStyle },
        h('p', { style: introStyle }, text.electricityIntro),
        h('div', { style: formStyle },
          field(text.mailbox, 'teb-mailbox', mailbox, (value) => setMailbox(value), 'email', 'name@example.com'),
          field(text.query, 'teb-query', query, (value) => setQuery(value), 'text', '电费'),
          field(text.limit, 'teb-limit', limit, (value) => setLimit(value), 'number', '20'),
          field(text.path, 'teb-path', path, (value) => setPath(value), 'text', '/path/to/bill.pdf'),
          choice(text.provider, 'teb-provider', provider, providers, async (value) => {
            setProvider(value)
            setModel('')
            setReasoningEffort('')
            setEfforts([])
            try { await loadCatalog(value, '') } catch (error) {
              const message = error instanceof Error ? error.message : String(error)
              setStatus(message)
              pushLog(message)
            }
          }, '—'),
          choice(text.model, 'teb-model', model, models, async (value) => {
            setModel(value)
            setReasoningEffort('')
            try { await loadCatalog(provider, value) } catch (error) {
              const message = error instanceof Error ? error.message : String(error)
              setStatus(message)
              pushLog(message)
            }
          }),
          choice(text.effort, 'teb-effort', reasoningEffort, efforts, (value) => setReasoningEffort(value), text.effortDefault),
        ),
        h('label', { style: { ...labelStyle, flexDirection: 'row', alignItems: 'center', marginTop: '12px' } },
          h('input', {
            type: 'checkbox',
            checked: useModel,
            onChange: (event) => setUseModel(event.target.checked),
          }),
          text.useModel,
        ),
        providers.length === 0 ? h('p', { style: introStyle }, text.noProviders) : null,
        h('div', { style: actionsStyle },
          h('button', { type: 'button', disabled: busy, onClick: () => run('fetch'), style: buttonStyle }, text.fetch),
          h('button', { type: 'button', disabled: busy, onClick: () => run('parse'), style: buttonStyle }, text.parse),
          h('button', { type: 'button', disabled: busy, onClick: () => run('sync'), style: buttonStyle }, text.sync),
          h('button', { type: 'button', disabled: busy, onClick: () => run('save'), style: buttonStyle }, text.save),
        ),
        bills.length === 0
          ? h('p', { style: introStyle }, text.empty)
          : h('table', { style: tableStyle },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col', style: thStyle }, text.account),
              h('th', { scope: 'col', style: thStyle }, text.month),
              h('th', { scope: 'col', style: thStyle }, text.fee),
              h('th', { scope: 'col', style: thStyle }, text.project),
              h('th', { scope: 'col', style: thStyle }, text.name),
            )),
            h('tbody', null, bills.map((bill) => h('tr', { key: `${bill.groupAccountNo}-${bill.billMonth}-${bill.file || ''}` },
              h('td', { style: tdStyle }, bill.groupAccountNo),
              h('td', { style: tdStyle }, formatMonth(bill.billMonth)),
              h('td', { style: { ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, bill.amountText || bill.amountYuan),
              h('td', { style: tdStyle }, projectLabel(text, bill)),
              h('td', { style: tdStyle }, bill.groupName || ''),
            ))),
            h('tfoot', null, h('tr', null,
              h('th', { scope: 'row', style: thStyle, colSpan: 2 }, text.total),
              h('td', { style: { ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, result.totalYuan),
              h('td', { style: tdStyle }, ''),
              h('td', { style: tdStyle }, ''),
            )),
          ),
        ),
        h('aside', { 'aria-label': text.log, style: logStyle },
          h('h2', { style: logTitleStyle }, text.log),
          h('pre', { ref: logRef, role: 'log', style: logBodyStyle }, log.length ? log.join('\n') : text.logEmpty),
        ),
        ),
      tab !== 'chanjet' ? null : h('div', {
        role: 'tabpanel',
        id: 'teb-panel-chanjet',
        'aria-labelledby': 'teb-tab-chanjet',
        style: splitStyle,
      },
      h('div', { style: mainColumnStyle },
        h('p', { style: introStyle }, text.chanjetIntro),
        h('div', { style: actionsStyle },
          h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => chanjetRun('status') }, text.chanjetStatus),
          h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => chanjetRun('expense') }, text.chanjetExpense),
          h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => chanjetRun('vendor') }, text.chanjetVendor),
        ),
        expenseSummary ? expenseResult(text, expenseSummary) : expenseError ? h('p', { role: 'status', style: resultStatusStyle }, expenseError) : null,
      ),
      h('aside', { 'aria-label': text.log, style: logStyle },
        h('h2', { style: logTitleStyle }, text.log),
        h('pre', { ref: logRef, role: 'log', style: logBodyStyle }, log.length ? log.join('\n') : text.logEmpty),
      ),
      ),
      )
    }

    function choice(label, id, value, options, onChange, emptyLabel) {
      return h('label', { htmlFor: id, style: labelStyle }, label,
        h('select', {
          id,
          value,
          onChange: (event) => onChange(event.target.value),
          style: inputStyle,
        },
        h('option', { value: '' }, emptyLabel || '—'),
        options.map((option) => h('option', { key: option.id, value: option.id }, option.name || option.id))))
    }

    function field(label, id, value, onChange, type, placeholder) {
      return h('label', { htmlFor: id, style: labelStyle }, label,
        h('input', {
          id,
          type,
          value,
          placeholder,
          onChange: (event) => onChange(event.target.value),
          style: inputStyle,
        }))
    }

    function formatMonth(value) {
      return /^\d{6}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4)}` : value
    }

    function projectLabel(text, bill) {
      const name = bill.projectName || ''
      if (bill.uploadStatus === 'uploaded') return name ? `${name} · ${text.uploaded}` : text.uploaded
      if (bill.uploadStatus === 'cached') return name ? `${name} · ${text.cached}` : text.cached
      if (bill.uploadStatus === 'failed' || bill.uploadStatus === 'skipped') return name ? `${name} · ${text.failed}` : text.failed
      return name
    }

    function readStored() {
      try {
        const raw = localStorage.getItem('tencent-electricity-bills')
        return raw ? JSON.parse(raw) : null
      } catch {
        return null
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        Panel.ctx = ctx
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'tencent-electricity-bills',
          order: 40,
          label: () => {
            let locale
            try { locale = ctx.get('locale') } catch { locale = undefined }
            try {
              const active = locale?.getLocale?.().active ?? 'zh'
              return String(active).toLowerCase().startsWith('zh') ? copy.zh.label : copy.en.label
            } catch {
              return copy.zh.label
            }
          },
        }, Icon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'tencent-electricity-bills',
        }, Panel))
      },
    }
  },
})

const panelStyle = {
  boxSizing: 'border-box',
  height: '100%',
  overflow: 'auto',
  padding: '28px 32px 48px',
  background: 'var(--dsw-alias-bg-base)',
  color: 'var(--dsw-alias-label-primary)',
  font: 'inherit',
}
const titleStyle = { margin: '0 0 8px', fontSize: '22px', fontWeight: 600 }
const introStyle = { margin: '0 0 20px', color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.5 }
const splitStyle = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 360px)', gap: '20px', alignItems: 'start' }
const mainColumnStyle = { minWidth: 0 }
const formStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }
const labelStyle = { display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' }
const inputStyle = {
  height: '36px',
  padding: '0 10px',
  border: '1px solid var(--dsw-alias-border-l2)',
  borderRadius: '8px',
  background: 'var(--dsw-alias-bg-layer-1)',
  color: 'var(--dsw-alias-label-primary)',
  font: 'inherit',
}
const tabListStyle = { display: 'flex', gap: '8px', margin: '0 0 16px', borderBottom: '1px solid var(--dsw-alias-border-l2)' }
const tabStyle = {
  height: '36px',
  padding: '0 14px',
  border: 'none',
  borderBottom: '2px solid transparent',
  background: 'transparent',
  color: 'var(--dsw-alias-label-secondary)',
  font: 'inherit',
  cursor: 'pointer',
}
const tabActiveStyle = { ...tabStyle, color: 'var(--dsw-alias-label-primary)', borderBottomColor: 'var(--dsw-alias-brand-primary, currentColor)', fontWeight: 600 }
const actionsStyle = { display: 'flex', flexWrap: 'wrap', gap: '8px', margin: '16px 0' }
const buttonStyle = {
  height: '36px',
  padding: '0 14px',
  border: '1px solid var(--dsw-alias-border-l2)',
  borderRadius: '8px',
  background: 'var(--dsw-alias-bg-layer-2)',
  color: 'var(--dsw-alias-label-primary)',
  font: 'inherit',
  cursor: 'pointer',
}
const logStyle = {
  position: 'sticky',
  top: 0,
  maxHeight: 'calc(100vh - 96px)',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  border: '1px solid var(--dsw-alias-border-l2)',
  borderRadius: '12px',
  background: 'var(--dsw-alias-bg-layer-1)',
}
const logTitleStyle = { margin: 0, padding: '12px 14px', borderBottom: '1px solid var(--dsw-alias-border-l2)', fontSize: '14px', fontWeight: 600 }
const logBodyStyle = {
  margin: 0,
  padding: '12px 14px',
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  color: 'var(--dsw-alias-label-secondary)',
  font: '12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}
const resultSectionStyle = { marginTop: '8px' }
const resultTitleStyle = { margin: '8px 0', fontSize: '18px', fontWeight: 600 }
const resultStatusStyle = { margin: '0 0 12px', lineHeight: 1.5 }
const fileStyle = { margin: '0 0 12px', color: 'var(--dsw-alias-label-secondary)', fontSize: '13px' }
const captionStyle = { captionSide: 'top', textAlign: 'left', margin: '0 0 8px', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' }
const noteListStyle = { margin: '12px 0 0', paddingLeft: '1.2em', color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.5 }
const noteStyle = { margin: '4px 0' }
const countStyle = { padding: '8px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const tableStyle = { width: '100%', borderCollapse: 'collapse', marginTop: '8px' }
const thStyle = { textAlign: 'left', padding: '8px 10px', borderBottom: '1px solid var(--dsw-alias-border-l2)', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' }
const tdStyle = { padding: '8px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)', verticalAlign: 'top' }
const css = 'button:disabled { opacity: 0.6; cursor: default; } input:focus-visible, select:focus-visible, button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }'
