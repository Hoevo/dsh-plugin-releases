import { runtimeConfig } from './runtime-config.js'

const projects = runtimeConfig.accountProjects ?? {}

export function lookupProject(accountNo) {
  const key = String(accountNo ?? '').trim()
  return Object.hasOwn(projects, key) ? projects[key] : null
}
