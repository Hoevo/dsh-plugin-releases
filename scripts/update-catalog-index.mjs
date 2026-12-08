import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function addPackageVersion(plugin, pkg, sourceCommit) {
  if (pkg.name !== plugin.name) throw new Error(`${plugin.repository.directory} 的包名不是 ${plugin.name}`)
  const versions = plugin.versions ?? []
  const current = versions.find(item => item.version === pkg.version)
  if (current) {
    plugin['dist-tags'].latest = pkg.version
    return false
  }
  versions.unshift({
    version: pkg.version,
    publishTimestamp: sourceCommit.timestamp,
    source: {
      type: 'git',
      url: plugin.repository.url,
      commit: sourceCommit.commit,
      path: plugin.repository.directory,
    },
    engines: pkg.engines,
  })
  plugin.versions = versions
  plugin['dist-tags'].latest = pkg.version
  return true
}

export function updateCatalog(catalog, { readPackage, sourceCommit }) {
  let changed = false
  for (const plugin of catalog.plugins) {
    const directory = plugin.repository?.directory
    if (!directory) continue
    const pkg = readPackage(directory)
    if (addPackageVersion(plugin, pkg, sourceCommit(directory))) changed = true
  }
  return changed
}

function git(directory, format) {
  return execFileSync('git', ['log', '-1', `--format=${format}`, '--', join(directory, 'package.json')], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const indexPath = join(root, 'index.json')
  const catalog = JSON.parse(readFileSync(indexPath, 'utf8'))
  const changed = updateCatalog(catalog, {
    readPackage: directory => JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8')),
    sourceCommit: directory => ({ commit: git(directory, '%H'), timestamp: Number(git(directory, '%ct')) }),
  })
  if (changed) writeFileSync(indexPath, `${JSON.stringify(catalog, null, 2)}\n`)
  console.log(changed ? 'catalog index updated' : 'catalog index unchanged')
}
