import type { ClientCode, ClientTarget } from '../api/types'
import type { PackageEntry, SkillFrontmatterData } from './skillPackageTypes'

export const PLUGIN_MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json']

export function supportsPackageTarget(
  target: ClientTarget,
  pluginClients: readonly ClientCode[] | undefined,
): boolean {
  return (
    !pluginClients?.length || (target.scope === 'global' && pluginClients.includes(target.client))
  )
}

export async function readPluginMetadata(
  entries: readonly PackageEntry[],
): Promise<SkillFrontmatterData> {
  let name: string | undefined
  let description: string | undefined

  for (const entry of entries) {
    const value: unknown = JSON.parse(await (await entry.toBlob()).text())
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('插件清单必须是 JSON 对象')
    }
    const manifest = value as Record<string, unknown>
    if (
      typeof manifest.name !== 'string' ||
      manifest.name.length > 50 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name)
    ) {
      throw new Error('插件 name 必须是最多 50 个字符的小写字母、数字及连字符')
    }
    if (name !== undefined && name !== manifest.name) {
      throw new Error('Claude Code 和 Codex 的插件清单必须使用相同的 name')
    }
    name = manifest.name
    if (manifest.description !== undefined && manifest.description !== null) {
      if (typeof manifest.description !== 'string' || manifest.description.length > 1024) {
        throw new Error('插件 description 必须是最多 1024 个字符的字符串')
      }
      description ??= manifest.description.trim() || undefined
    }
  }
  if (!name) {
    throw new Error('未找到插件清单')
  }
  return { name, description: description ?? name, allowedTools: [] }
}
