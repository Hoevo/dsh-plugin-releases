import { get } from 'node:http'

export function apiGet(path) {
  const socketPath = process.env.DSH_PLUGIN_QRCODE_SOCKET
  if (!socketPath) throw new Error('当前 DSH 实例未配置 QR 企微鉴权代理')
  return new Promise((resolve, reject) => {
    const request = get({ socketPath, path, signal: AbortSignal.timeout(60_000) }, async response => {
      try {
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (response.statusCode !== 200) {
          throw Object.assign(new Error(`qrcode API ${response.statusCode}: ${String(result?.detail ?? '').slice(0, 160)}`), {
            status: response.statusCode,
          })
        }
        resolve(result)
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
  })
}

const items = value => Array.isArray(value) ? value : (value?.items ?? [])

export async function loadFormCatalog(projectName = '') {
  const visibleProjects = items(await apiGet('/api/projects'))
  const projects = visibleProjects.filter(project => !projectName || project.name === projectName)
  if (projectName && projects.length === 0) throw new Error(`未找到可访问的项目: ${projectName}`)
  if (projects.length === 0) return []

  const [categoriesRaw, templatesRaw] = await Promise.all([
    apiGet('/api/categories'), apiGet('/api/form-templates'),
  ])
  const categories = new Map(items(categoriesRaw).map(category => [category.id, category.name]))
  const templates = new Map(items(templatesRaw)
    .filter(template => template.is_active !== false && template.table_name)
    .map(template => [template.id, template]))
  const tables = new Map()
  for (const project of projects) {
    const posts = items(await apiGet(`/api/posts?${new URLSearchParams({ project_id: project.id })}`))
    for (const post of posts) {
      if (post.source && post.source !== 'business') continue
      const templateIds = post.form_template_ids ?? (post.forms ?? []).map(form => form.form_template_id ?? form.id)
      for (const id of templateIds) {
        const template = templates.get(id)
        if (!template) continue
        const entry = {
          project_id: project.id,
          project: project.name,
          category: categories.get(post.category_id) ?? null,
          work: post.name,
          form_name: template.name,
          form_template_id: template.id,
          table_name: template.table_name,
        }
        tables.set(catalogKey(entry), entry)
      }
    }
  }
  return [...tables.values()]
}

export function catalogKey(entry) {
  return JSON.stringify([entry.project_id, entry.category, entry.work, entry.form_template_id])
}
