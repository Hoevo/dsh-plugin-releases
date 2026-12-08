import assert from 'node:assert/strict'
import test from 'node:test'
import { addPackageVersion } from './update-catalog-index.mjs'

function plugin() {
  return {
    name: '@hoevo/dsh-changyuan-sync',
    repository: { url: 'https://github.com/Hoevo/dsh-plugin-releases', directory: 'packages/changyuan-sync' },
    'dist-tags': { latest: '1.7.2' },
    versions: [{ version: '1.7.2', source: { commit: 'old' } }],
  }
}

test('a new package version becomes latest and keeps history', () => {
  const entry = plugin()
  const added = addPackageVersion(entry, {
    name: '@hoevo/dsh-changyuan-sync',
    version: '1.7.3',
    engines: { dsh: '0.2.3-alpha.4' },
  }, { commit: 'abc123', timestamp: 1796710266 })
  assert.equal(added, true)
  assert.equal(entry['dist-tags'].latest, '1.7.3')
  assert.deepEqual(entry.versions.map(item => item.version), ['1.7.3', '1.7.2'])
  assert.equal(entry.versions[0].source.commit, 'abc123')
  assert.equal(entry.versions[0].publishTimestamp, 1796710266)
  assert.equal(addPackageVersion(entry, {
    name: '@hoevo/dsh-changyuan-sync',
    version: '1.7.3',
    engines: { dsh: '0.2.3-alpha.4' },
  }, { commit: 'other', timestamp: 1 }), false)
  assert.equal(entry.versions[0].source.commit, 'abc123')
})
