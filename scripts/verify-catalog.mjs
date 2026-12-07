import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export const inject = ['pluginMarket', 'pluginManager']

export function apply(ctx) {
  verify(ctx).then(() => process.exit(0), error => {
    console.error(error.message)
    process.exit(1)
  })
}

async function verify(ctx) {
  const [source] = await ctx.pluginMarket.listIndexes()
  const page = await ctx.pluginMarket.search(source.url, { sort: { kind: 'index' }, offset: 0, limit: 100 })
  const catalog = JSON.parse(readFileSync(new URL('../index.json', import.meta.url), 'utf8'))
  for (const plugin of catalog.plugins) {
    const entry = page.entries.find(listed => listed.name === plugin.name)
    assert.equal(entry?.defaultVersion, plugin['dist-tags'].latest, `Unexpected catalog version for ${plugin.name}`)
    const version = entry.versions.find(candidate => candidate.version === entry.defaultVersion)
    await install(ctx.pluginManager, entry.name, version)
  }
}

async function install(manager, name, version) {
  const { spec, registry } = version.install
  const inspection = await manager.inspect(spec, { registry })
  assert.equal(inspection.status, 'accepted', inspection.reason)
  const installed = await manager.installBundle(spec, {
    registry: inspection.registry,
    expected: { name, version: version.version },
    saveExact: true,
  })
  assert.ok(['applied', 'restart-required'].includes(installed.application),
    installed.error?.message ?? `Installation result: ${installed.application}`)
  assert.equal(installed.bundle, name)
  assert.equal(installed.version, version.version)
  console.log(`Installed ${name}@${version.version} from the company index`)
}
