import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { catalogKey, loadFormCatalog } from '../qrcode-client.js'

export const name = 'form-catalog-sync'
export const inject = ['tools']

function resolveTargetPath() {
  const dshHome = process.env.DSH_HOME
  if (!dshHome) throw new Error('当前 DSH 实例未配置个人 DSH_HOME')
  return join(dshHome, 'data', 'form-tables.json')
}

function readExisting(filePath) {
  if (!existsSync(filePath)) return { tables: [], unbound: [] }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return { tables: [], unbound: [] }
  }
}

export function apply(ctx) {
  ctx.tools.register({
    name: 'form_catalog_sync',
    description:
      '从 QR 拉取本人可访问的 小区/分类/具体工作 → table_xxx 表单映射，并保存到个人 `$DSH_HOME/data/form-tables.json`。',
    parameters: {
      type: 'object',
      properties: {
        dry_run: {
          type: 'boolean',
          description: 'true=仅预览新增/移除差异,不写文件;默认 false(直接更新)',
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.summary}\n${JSON.stringify({
          target_path: value.target_path,
          dry_run: value.dry_run,
          total: value.total,
          unbound_total: value.unbound_total,
          added: value.added,
          removed_count: value.removed_count,
        }, null, 1)}`,
      }],
    },
    async execute(args = {}) {
      const dryRun = Boolean(args.dry_run)
      const targetPath = resolveTargetPath()
      const tables = await loadFormCatalog()
      const prev = readExisting(targetPath)
      const previous = new Set((prev.tables ?? []).map(catalogKey))
      const current = new Set(tables.map(catalogKey))
      const added = tables.filter(entry => !previous.has(catalogKey(entry)))
      const removedCount = [...previous].filter(key => !current.has(key)).length
      const payload = { updated_at: new Date().toISOString(), tables, unbound: [] }

      if (!dryRun) {
        mkdirSync(dirname(targetPath), { recursive: true })
        const tmpPath = `${targetPath}.tmp.${process.pid}`
        writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
        renameSync(tmpPath, targetPath)
      }

      return {
        target_path: targetPath,
        dry_run: dryRun,
        total: tables.length,
        unbound_total: 0,
        added,
        removed_count: removedCount,
        summary:
          `${dryRun ? '[预览] ' : ''}可访问的 table_xxx 映射共 ${tables.length} 条：` +
          `新增 ${added.length} 条，移除 ${removedCount} 条`,
      }
    },
  })
}
