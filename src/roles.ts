// A role is a name and a starting prompt. People add their own as Markdown files.
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { roleName, type RoleInfo } from './shared'
import { STRINGS, type Lang } from './strings'

export type Role = RoleInfo & { prompt: string }
export const ROLES_DIR = join(homedir(), '.ai-markdown-reader', 'roles')

const builtIn = (lang: Lang): Role[] =>
  (['ask', 'discuss'] as const).map((name) => ({
    name,
    label: STRINGS[lang][name],
    custom: false,
    prompt: STRINGS[lang].prompt[name]
  }))

export function parseRole(file: string, source: string): Role | null {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source)
  const fields: Record<string, string> = {}
  for (const line of (found?.[1] ?? '').split(/\r?\n/)) {
    const pair = /^(\w+):\s*(.*?)\s*(?:\s#.*)?$/.exec(line)
    if (pair) fields[pair[1]!] = pair[2]!.replace(/^["']|["']$/g, '')
  }
  const name = roleName(fields.name || file.replace(/\.md$/i, ''))
  const prompt = (found ? found[2]! : source).trim()
  if (!prompt || !/^[\p{L}\p{N}_-]{1,40}$/u.test(name)) return null
  return { name, label: fields.label || name, ...(fields.agent ? { agent: fields.agent } : {}), custom: true, prompt }
}

/** A file named like a built-in role replaces it. */
export async function loadRoles(lang: Lang, dir = ROLES_DIR): Promise<Role[]> {
  const roles = new Map(builtIn(lang).map((r) => [r.name, r]))
  const files = await readdir(dir).catch(() => [] as string[])
  for (const file of files.filter((f) => /\.md$/i.test(f)).sort()) {
    const role = parseRole(file, await readFile(join(dir, file), 'utf8').catch(() => ''))
    if (role) roles.set(role.name, role)
  }
  return [...roles.values()]
}
