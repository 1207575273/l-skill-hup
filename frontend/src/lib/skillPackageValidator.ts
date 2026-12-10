/**
 * skill 包完整性校验:整合结构白名单、路径安全、体积 / 数量上限、frontmatter 解析。
 *
 * **前端校验不是安全边界。** 这里的每一条规则都对应业务建模文档
 * (`docs/20260802224934_业务建模与接口契约.md`)5.1/5.2/5.3,服务端
 * `SkillPackageValidator` 会用同一套规则完整重做一遍,不能因为这里已经校验过
 * 就在服务端省略 —— 这个项目分发的是会被 Agent 执行的内容,那个错觉的代价
 * 很高(`.claude/CLAUDE.md` 第七节)。这里存在的意义只是让作者上传前先看到问题。
 *
 * 返回结构化的 `PackageValidationReport`(通过 / 违反哪几条、具体是哪个文件),
 * 而不是一个 boolean —— 上传页要靠它告诉作者包哪里不合规。
 */
import { PLUGIN_MANIFESTS, readPluginMetadata } from './pluginPackage'
import { parseSkillFrontmatter } from './skillFrontmatter'
import { exceedsCompressionRatioLimit, SKILL_PACKAGE_LIMITS } from './skillPackageLimits'
import { assessPackagePath, pathDepth, resolvePackageRoot, stripRoot } from './skillPackagePath'
import type {
  PackageEntry,
  PackageValidationReport,
  PackageViolation,
  SkillFrontmatterData,
} from './skillPackageTypes'

const SKILL_MD_FILE_NAME = 'SKILL.md'
const README_FILE_NAME = 'README.md'

/*
 * 这里刻意没有顶层白名单。
 *
 * 曾经只放行 SKILL.md / README.md / references|scripts|assets/,结果真实世界的 skill 几乎全被拒 ——
 * GitHub 上的包普遍带 LICENSE、README.zh-CN.md、docs/、templates/、examples/。
 *
 * 官方规范里没有这条约束:Agent Skills 只要求 SKILL.md 存在,其余是任意 supporting files,
 * 官方文档的目录示例本身就把 FORMS.md / reference.md / examples.md 直接摆在顶层,
 * 目录还叫 reference/ 而不是 references/。
 *
 * 而且它挡不住任何攻击 —— 恶意脚本放进 scripts/ 就能绕过,白名单一个字都不用改。真正的安全边界是
 * assessPackagePath 里的 zip-slip 判断、解压上限、符号链接拒绝,那三条与顶层条目叫什么名字无关。
 * 收益只有"包看起来整洁",代价是平台装不了真实 skill,不划算。
 */

/**
 * 常见操作系统 / 工具垃圾文件,一律静默剔除,不计入任何校验。
 *
 * 依据业务建模 5.3 第 2 条:"剥掉垃圾。`__MACOSX/`、`.DS_Store`、`Thumbs.db`、
 * `.git/`、`node_modules/` 一律丢弃 —— 这些在用户机器上被打进包里几乎是必然的"。
 *
 * **这是一处解释,不是文档明确规定的前端行为**:5.3 把"结构校验"排在"剥垃圾"
 * 之前(步骤 3 早于步骤 5),严格照抄步骤编号会导致几乎每个 macOS 用户的压缩包
 * 都因为带 `.DS_Store` 被硬拒。前端只做即时反馈,不复刻服务端重新打包的完整
 * 流水线,选择把"剥垃圾"提到最前面执行,避免这种过度拦截。已在任务报告里
 * 标注为待确认项。
 */
function isKnownGarbageEntry(path: string): boolean {
  const garbageSegments = new Set(['.DS_Store', 'Thumbs.db', '__MACOSX', '.git', 'node_modules'])
  return path.split('/').some((segment) => garbageSegments.has(segment))
}

export interface ValidateSkillPackageOptions {
  /**
   * 原始压缩包的字节数(拖入 zip 形态才有意义)。提供了才会做压缩比检查——
   * 选文件夹 / 单文件两种形态在打包前不存在"压缩后大小"这个概念,不适用该检查。
   */
  readonly originalArchiveBytes?: number
}

export async function validateSkillPackage(
  entries: readonly PackageEntry[],
  options: ValidateSkillPackageOptions = {},
): Promise<PackageValidationReport> {
  const relevantEntries = entries.filter((entry) => !isKnownGarbageEntry(entry.path))
  const violations: PackageViolation[] = []

  if (relevantEntries.length > SKILL_PACKAGE_LIMITS.MAX_ENTRY_COUNT) {
    violations.push({
      code: 'ENTRY_COUNT_EXCEEDED',
      message: `包内条目数 ${relevantEntries.length} 超过上限 ${SKILL_PACKAGE_LIMITS.MAX_ENTRY_COUNT}`,
    })
  }

  const root = resolvePackageRoot(relevantEntries.map((entry) => entry.path))
  let unpackedBytes = 0
  let hasReadme = false
  let skillMdEntry: PackageEntry | null = null
  const pluginEntries = new Map<string, PackageEntry>()

  for (const entry of relevantEntries) {
    unpackedBytes += entry.size
    violations.push(...assessPackagePath(entry.path))

    if (entry.size > SKILL_PACKAGE_LIMITS.SINGLE_FILE_MAX_BYTES) {
      violations.push({
        code: 'SINGLE_FILE_TOO_LARGE',
        message: `文件 ${entry.path} 大小 ${entry.size} 字节超过单文件上限 ${SKILL_PACKAGE_LIMITS.SINGLE_FILE_MAX_BYTES}`,
        path: entry.path,
      })
    }

    const relativePath = stripRoot(entry.path, root)
    const depth = pathDepth(relativePath)
    if (depth > SKILL_PACKAGE_LIMITS.MAX_DIRECTORY_DEPTH) {
      violations.push({
        code: 'DIRECTORY_TOO_DEEP',
        message: `路径 ${entry.path} 目录深度 ${depth} 超过上限 ${SKILL_PACKAGE_LIMITS.MAX_DIRECTORY_DEPTH}`,
        path: entry.path,
      })
    }

    const segments = relativePath.split('/')
    const topLevelName = segments[0] ?? ''
    const isTopLevelFile = segments.length === 1

    if (isTopLevelFile && topLevelName === SKILL_MD_FILE_NAME) {
      skillMdEntry = entry
    }
    if (PLUGIN_MANIFESTS.includes(relativePath)) {
      pluginEntries.set(relativePath, entry)
    }
    if (isTopLevelFile && topLevelName === README_FILE_NAME) {
      hasReadme = true
    }
  }

  if (unpackedBytes > SKILL_PACKAGE_LIMITS.UNPACKED_TOTAL_MAX_BYTES) {
    violations.push({
      code: 'UNPACKED_TOTAL_TOO_LARGE',
      message: `解压后总大小 ${unpackedBytes} 字节超过上限 ${SKILL_PACKAGE_LIMITS.UNPACKED_TOTAL_MAX_BYTES}`,
    })
  }

  if (
    options.originalArchiveBytes !== undefined &&
    exceedsCompressionRatioLimit(unpackedBytes, options.originalArchiveBytes)
  ) {
    violations.push({
      code: 'COMPRESSION_RATIO_TOO_HIGH',
      message: `压缩比超过 ${SKILL_PACKAGE_LIMITS.MAX_COMPRESSION_RATIO}:1,疑似 zip 炸弹`,
    })
  }

  let parsed: SkillFrontmatterData | null = null
  if (pluginEntries.size > 0) {
    try {
      parsed = await readPluginMetadata(
        PLUGIN_MANIFESTS.flatMap((path) => {
          const entry = pluginEntries.get(path)
          return entry ? [entry] : []
        }),
      )
    } catch (error) {
      violations.push({
        code: 'PLUGIN_MANIFEST_INVALID',
        message: error instanceof Error ? error.message : '无法读取插件清单',
      })
    }
  } else if (skillMdEntry) {
    parsed = await readSkillMdFrontmatter(skillMdEntry, violations)
  } else {
    violations.push({
      code: 'SKILL_MD_MISSING',
      message: `包内缺少 ${SKILL_MD_FILE_NAME} 或插件清单`,
    })
  }

  return {
    valid: violations.length === 0,
    root,
    parsed,
    fileCount: relevantEntries.length,
    unpackedBytes,
    hasReadme,
    violations,
  }
}

async function readSkillMdFrontmatter(
  entry: PackageEntry,
  violations: PackageViolation[],
): Promise<SkillFrontmatterData | null> {
  const blob = await entry.toBlob()
  const text = await blob.text()
  const result = parseSkillFrontmatter(text)
  if (!result.ok) {
    violations.push(...result.violations)
    return null
  }
  return result.data
}
