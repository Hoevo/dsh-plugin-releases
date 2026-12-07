import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('configured blocked projects reject both numeric and string IDs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hoevo-blocked-projects-'))
  try {
    const config = join(dir, 'fixture.json')
    writeFileSync(config, JSON.stringify({ blockedProjectIds: [902, '903'] }))
    process.env.CHANGYUAN_SYNC_CONFIG = config
    const { uploadBill } = await import('../packages/changyuan-sync/lib/upload-bill.js')

    await assert.rejects(uploadBill({ projectId: '902' }), /项目 902 不能挂公建电费/)
    await assert.rejects(uploadBill({ projectId: 903 }), /项目 903 不能挂公建电费/)
  } finally {
    delete process.env.CHANGYUAN_SYNC_CONFIG
    rmSync(dir, { recursive: true, force: true })
  }
})
