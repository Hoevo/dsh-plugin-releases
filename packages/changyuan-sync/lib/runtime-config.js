import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function expandHome(path) {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path
}

const configFile = process.env.CHANGYUAN_SYNC_CONFIG
export const runtimeConfig = configFile ? JSON.parse(readFileSync(expandHome(configFile), 'utf8')) : {}

export const accountingPage = runtimeConfig.chanjet?.accountingPage ?? ''
if (accountingPage && !/^https:\/\/cloud2\.chanjet\.com\/accounting\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/index\.html$/.test(accountingPage)) {
  throw new Error('好会计地址须指向 cloud2.chanjet.com 的账套首页')
}
