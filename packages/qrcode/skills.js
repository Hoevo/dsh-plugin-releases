import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const name = 'hoevo-qrcode-skills'
export const inject = ['skills']

const directories = ['checkin-status-query', 'form-catalog-sync', 'form-records-query']

export function apply(ctx) {
  const definitions = new Map(directories.map(directory => {
    const root = new URL('./skills/' + directory + '/', import.meta.url)
    const path = fileURLToPath(new URL('SKILL.md', root))
    const markdown = readFileSync(path, 'utf8')
    const match = /^---\r?\nname: ([^\r\n]+)\r?\ndescription: ([^\r\n]+)\r?\n---\r?\n/.exec(markdown)
    if (!match) throw new Error('Invalid packaged skill metadata: ' + path)
    const [frontmatter, skillName, description] = match
    return [skillName, {
      name: skillName,
      description,
      content: markdown.slice(frontmatter.length),
      path,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: name,
      source: 'bundled',
      resourceBase: { kind: 'directory', path: fileURLToPath(root) },
    }]
  }))
  const candidates = Array.from(definitions.values(), ({ content, ...summary }) => ({
    ...summary,
    rank: 600,
    locator: summary.name,
  }))
  ctx.skills.registerProvider(() => ({
    name,
    list: async () => candidates,
    get: async candidate => definitions.get(candidate.locator),
  }))
}
