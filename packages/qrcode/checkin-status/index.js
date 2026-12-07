/**
 * 按日期查询 QR 巡检打卡完成情况，经本机企微鉴权代理使用当前用户权限。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apiGet } from '../qrcode-client.js'

export const name = 'checkin-status'
export const inject = ['tools']

const HERE = dirname(fileURLToPath(import.meta.url))
const log = (...args) => console.log('[checkin-status]', ...args)

function loadConfig() {
  return JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'))
}

function todayShanghai() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
}

const STATUS_LABEL = {
  pass: '通过',
  fail: '未通过',
  concurrent: '并发异常',
  skipped: '跳过',
  in_progress: '进行中',
}

export function apply(ctx) {
  const cfg = loadConfig()
  const knownCategories = cfg.categories ?? []

  ctx.tools.register({
    name: 'checkin_status',
    description:
      '查询 QR 巡检打卡完成情况(仅限点位巡检,不含上下班考勤)。' +
      '支持按日期(YYYY-MM-DD,默认今天)、小区(project)与分类(category,' +
      `常见:${knownCategories.join('/')})筛选,返回各小区各分类的班次点位完成情况、缺失点位及人员完成率。`,
    parameters: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: '业务日期 YYYY-MM-DD;留空默认今天(Asia/Shanghai)',
        },
        project: {
          type: 'string',
          description: '小区/项目名(精确匹配);留空查询全部项目',
        },
        category: {
          type: 'string',
          description: `分类名(如 ${knownCategories.slice(0, 5).join('/')});留空查询全部分类`,
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{
        type: 'text',
        text: value?.projects
          ? `${value.summary}\n${JSON.stringify(value.projects, null, 1)}`
          : JSON.stringify(value).slice(0, 2000),
      }],
    },
    async execute(args = {}) {
      const targetDate = (args.date ?? '').trim() || todayShanghai()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        throw new Error(`date 格式应为 YYYY-MM-DD,收到: ${targetDate}`)
      }
      const [allProjects, allCategories] = await Promise.all([
        apiGet('/api/projects'),
        apiGet('/api/categories'),
      ])

      const projectName = (args.project ?? '').trim()
      const categoryName = (args.category ?? '').trim()

      const targetProjects = projectName
        ? allProjects.filter((p) => p.name === projectName)
        : allProjects
      if (projectName && targetProjects.length === 0) {
        throw new Error(`未找到小区/项目: ${projectName}`)
      }

      const matchedCats = categoryName
        ? allCategories.filter((c) => c.name === categoryName)
        : []
      if (categoryName && matchedCats.length === 0) {
        throw new Error(`未找到分类: ${categoryName}`)
      }
      const targetCatId = matchedCats[0]?.id ?? null

      const projectsOut = []
      for (const proj of targetProjects) {
        // 岗位 id → 名称映射(shift-checks 只回 post_id)
        let postNameById = new Map()
        try {
          const postsRaw = await apiGet(`/api/posts?project_id=${encodeURIComponent(proj.id)}`)
          const toArr = (v) => (Array.isArray(v) ? v : (v?.items ?? []))
          postNameById = new Map(toArr(postsRaw).map((p) => [p.id, p.name]))
        } catch (error) {
          if (error.status !== 403 && error.status !== 404) throw error
        }

        const qs = new URLSearchParams({
          project_id: proj.id,
          date_from: targetDate,
          date_to: targetDate,
          page: '1',
          page_size: '200',
        })
        if (targetCatId) qs.set('category_id', targetCatId)

        const shiftRes = await apiGet(`/api/shift-checks?${qs.toString()}`)
        const shiftItems = shiftRes.items ?? []

        const peopleQs = new URLSearchParams({ project_id: proj.id, date: targetDate })
        if (targetCatId) peopleQs.set('category_id', targetCatId)
        let people = null
        try {
          const pRes = await apiGet(`/api/people-checks?${peopleQs.toString()}`)
          people = {
            people_total: pRes.total_people ?? pRes.people_total ?? 0,
            people_expected: pRes.total_people_expected ?? pRes.people_expected ?? 0,
            shifts_actual: pRes.total_shifts_actual ?? pRes.shifts_actual ?? 0,
            shifts_expected: pRes.total_shifts_expected ?? pRes.shifts_expected ?? 0,
            completion_rate: pRes.completion_rate ?? null,
            missing_count: pRes.missing_count ?? 0,
            overtime_count: pRes.overtime_count ?? 0,
          }
        } catch (error) {
          if (error.status !== 403 && error.status !== 404) throw error
        }

        if (shiftItems.length === 0 && !people) continue

        projectsOut.push({
          project: proj.name,
          category: categoryName || '全部分类',
          shifts_total: shiftItems.length,
          shifts_passed: shiftItems.filter((s) => s.overall_status === 'pass').length,
          shifts_failed: shiftItems.filter((s) => s.overall_status === 'fail' || s.overall_status === 'concurrent').length,
          shifts_in_progress: shiftItems.filter((s) => s.overall_status === 'in_progress').length,
          people,
          shifts: shiftItems.map((s) => ({
            post_name: s.post_name ?? postNameById.get(s.post_id) ?? s.post_id,
            status: STATUS_LABEL[s.overall_status] ?? s.overall_status,
            points: `${s.points_covered ?? 0}/${s.points_total ?? 0}`,
            points_missing: s.points_missing ?? [],
            staff: `${s.distinct_users ?? 0}/${s.staff_needed ?? 0}`,
            failure_reasons: s.failure_reasons ?? [],
          })),
        })
      }

      const totalShifts = projectsOut.reduce((acc, p) => acc + p.shifts_total, 0)
      const failedShifts = projectsOut.reduce((acc, p) => acc + p.shifts_failed, 0)
      return {
        date: targetDate,
        summary: `${targetDate} 共 ${projectsOut.length} 个小区、${totalShifts} 个班次检查(未通过 ${failedShifts} 个)`,
        projects: projectsOut,
      }
    },
  })

  log('已加载(agent 工具 checkin_status,纯插件模式)')
}
