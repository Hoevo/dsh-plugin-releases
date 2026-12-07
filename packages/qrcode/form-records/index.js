import { apiGet, loadFormCatalog } from '../qrcode-client.js'

export const name = 'form-records'
export const inject = ['tools']

function todayShanghai() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
}

function matchTables(tables, { project, category, work, table_name }) {
  const p = (project ?? '').trim()
  const c = (category ?? '').trim()
  const w = (work ?? '').trim().toLowerCase()
  const tn = (table_name ?? '').trim().toLowerCase()
  return tables.filter((t) => {
    if (tn && (t.table_name ?? '').toLowerCase() !== tn) return false
    if (p && t.project !== p) return false
    if (c && t.category !== c) return false
    if (w) {
      const hay = `${t.work ?? ''} ${t.form_name ?? ''} ${t.table_name ?? ''}`.toLowerCase()
      if (!hay.includes(w)) return false
    }
    return true
  })
}

export function apply(ctx) {
  ctx.tools.register({
    name: 'form_records',
    description:
      '查询本人有权限的 QR 巡检表单。action=list_tables 查看当前可访问的 小区/分类/具体工作→table_xxx 对照表；' +
      'action=query 按日期(YYYY-MM-DD)、小区(project)、分类(category)、具体工作(work)或 table_name(如 table_029)查询具体填写内容。' +
      '若不确定 table_xxx，先用 list_tables 核对。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['query', 'list_tables'],
          description: 'query=查表单填写明细（默认）；list_tables=查看本人当前可访问的表单',
        },
        date: { type: 'string', description: '起始日期 YYYY-MM-DD(query 时默认今天 Asia/Shanghai)' },
        date_to: { type: 'string', description: '结束日期 YYYY-MM-DD(可选,查多日时填写)' },
        project: { type: 'string', description: '小区/项目名(精确匹配)' },
        category: { type: 'string', description: '分类名(如 保安/保洁/工程部/维保/会议)' },
        work: { type: 'string', description: '具体工作关键词(岗位名/表单名/点位名)' },
        table_name: { type: 'string', description: '精确指定物理表名(如 table_029),传入时直接查该表' },
        limit: { type: 'integer', description: '返回条数上限(默认 50,最大 100)' },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.summary}\n${JSON.stringify(value.items ?? value.tables ?? value, null, 1)}`,
      }],
    },
    async execute(args = {}) {
      const action = args.action || 'query'
      const tables = await loadFormCatalog(args.project?.trim())

      if (action === 'list_tables') {
        const matched = matchTables(tables, {
          project: args.project,
          category: args.category,
          work: args.work,
          table_name: args.table_name,
        })
        return {
          summary: `可访问的 table_xxx 对照表命中 ${matched.length} 条`,
          tables: matched,
          unbound: [],
        }
      }

      const targetDate = (args.date ?? '').trim() || todayShanghai()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        throw new Error(`date 格式应为 YYYY-MM-DD,收到: ${targetDate}`)
      }
      const dateTo = (args.date_to ?? '').trim() || targetDate
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
        throw new Error(`date_to 格式应为 YYYY-MM-DD,收到: ${dateTo}`)
      }

      const matched = matchTables(tables, {
        project: args.project,
        category: args.category,
        work: args.work,
        table_name: args.table_name,
      })
      const templateIds = [...new Set(matched.map((m) => m.form_template_id).filter(Boolean))]
      const tableByTemplateId = new Map(matched.map((m) => [m.form_template_id, m.table_name]))
      const formNameByTemplateId = new Map(matched.map((m) => [m.form_template_id, m.form_name]))

      if (templateIds.length === 0) {
        return {
          date: targetDate,
          date_to: dateTo,
          total: 0,
          summary: '可访问的表单未匹配，请调整筛选条件',
          items: [],
        }
      }

      const templatesByProject = new Map()
      for (const entry of matched) {
        const ids = templatesByProject.get(entry.project_id) ?? new Set()
        ids.add(entry.form_template_id)
        templatesByProject.set(entry.project_id, ids)
      }
      const pageSize = Math.min(Math.max(Number(args.limit) || 50, 1), 100)
      const body = { items: [], total: 0 }
      for (const [projectId, ids] of templatesByProject) {
        const qs = new URLSearchParams({
          project_id: projectId,
          form_template_id: [...ids].join(','),
          time_from: `${targetDate}T00:00:00+08:00`,
          time_to: `${dateTo}T23:59:59+08:00`,
          page: '1',
          page_size: String(pageSize),
        })
        const result = await apiGet(`/api/form-submissions?${qs}`)
        const records = result.items ?? []
        body.total += result.total ?? records.length
        body.items.push(...records)
      }
      body.items.sort((a, b) => String(b.submitted_at ?? '').localeCompare(String(a.submitted_at ?? '')))
      body.items.length = Math.min(body.items.length, pageSize)
      const items = (body.items ?? []).map((it) => ({
        table_name: tableByTemplateId.get(it.form_template_id) ?? null,
        form_name: it.form_name ?? formNameByTemplateId.get(it.form_template_id) ?? null,
        point_name: it.point_name ?? null,
        submitter_name: it.submitter_name ?? null,
        submitted_at: it.submitted_at ?? null,
        fields: it.fields ?? [],
      }))

      const resolvedTables = [...new Set(matched.map((m) => m.table_name).filter(Boolean))]
      return {
        date: targetDate,
        date_to: dateTo,
        resolved_tables: resolvedTables,
        total: body.total ?? items.length,
        summary: `${targetDate}${dateTo !== targetDate ? `~${dateTo}` : ''} 查到 ${body.total ?? items.length} 条表单记录(表: ${resolvedTables.join(', ')})`,
        items,
      }
    },
  })
}
