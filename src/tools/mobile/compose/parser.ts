export type ParamStability = 'stable' | 'unstable' | 'runtime' | 'unused'
export type ClassStability = 'stable' | 'unstable' | 'runtime'
export type ClassRole = 'stable' | 'root-cause' | 'victim' | 'both' | 'external-runtime' | 'unreferenced'
export type StrongSkippingVerdict = 'already-skippable' | 'likely-helped' | 'still-risky' | 'n/a'
export type RiskSeverity = 'P0' | 'P1' | 'P2' | 'OK'

export interface ModuleReportBucket {
  moduleName: string
  composablesText: string
  classesText: string
  composablesCsvText?: string
  moduleJsonText?: string
}

export interface ModuleHealthSummary {
  moduleName: string
  totalComposables: number
  restartableCount: number
  skippableCount: number
  highRiskCount: number
  p0Count: number
  p1Count: number
  skippableRate: number
  unstableClasses: number
  rootCauseClasses: number
  healthScore: number
}

export interface ComposeParam {
  stability: ParamStability
  name: string
  type: string
  baseTypeName: string
  defaultExpr?: string
  defaultKind?: 'static' | 'dynamic'
}

export interface ComposableCsvMetrics {
  packageName?: string
  groups: number
  calls: number
  hasDefaults: boolean
  defaultsGroup: boolean
}

export interface ComposableInfo {
  uid: string
  moduleName: string
  packageName?: string
  name: string
  modifiers: string[]
  restartable: boolean
  skippable: boolean
  readonly: boolean
  inline: boolean
  scheme?: string
  returnType?: string
  params: ComposeParam[]
  /** Restartable but NOT skippable (and not inline/readonly) -> classic non-skippable risk */
  isHighRisk: boolean
  /** Skippable under Kotlin 2.0.20+ Strong Skipping Mode, but still takes unstable params (uses === reference equality!) */
  isStrongSkippingUnstable: boolean
  severity: RiskSeverity
  unstableParams: ComposeParam[]
  runtimeParams: ComposeParam[]
  dynamicDefaults: ComposeParam[]
  hasParamBloat: boolean
  strongSkippingVerdict: StrongSkippingVerdict
  /** Full transitive chains from unstable params down to root causes */
  rootCauseChains: string[][]
  csvMetrics?: ComposableCsvMetrics
  suggestions: string[]
  raw: string
}

export interface ClassFieldInfo {
  stability: 'stable' | 'unstable' | 'runtime'
  mutability: 'val' | 'var'
  name: string
  type: string
  baseTypeName: string
}

export interface ComposeClassInfo {
  moduleName: string
  name: string
  stability: ClassStability
  role: ClassRole
  runtimeStability?: string
  fields: ClassFieldInfo[]
  unstableFields: ClassFieldInfo[]
  mutableVars: ClassFieldInfo[]
  /** Direct unstable classes in classes.txt that this class depends on */
  dependsOnUnstableClasses: string[]
  /** Upstream classes (direct + transitive) broken by this class */
  transitiveImpactedClasses: string[]
  /** Direct composables referencing this class as unstable/runtime */
  impactedComposables: string[]
  /** Direct + transitive high-risk composables impacted by this class */
  transitiveImpactedComposables: string[]
  /** Priority score for fixing this class */
  roiScore: number
  suggestions: string[]
  raw: string
}

export interface ComposeModuleMetrics {
  skippableComposables?: number
  restartableComposables?: number
  readonlyComposables?: number
  totalComposables?: number
  knownStableArguments?: number
  knownUnstableArguments?: number
  totalArguments?: number
  inferredStableClasses?: number
  inferredUnstableClasses?: number
  inferredUncertainClasses?: number
  effectivelyStableClasses?: number
  totalClasses?: number
}

export interface RootCauseRoiItem {
  name: string
  kind: 'class' | 'collection' | 'external'
  role: ClassRole | 'external'
  directReason: string
  impactedComposableCount: number
  impactedClassCount: number
  composables: string[]
  inClassesReport: boolean
  roiScore: number
}

export interface ComposeReportAnalysis {
  composables: ComposableInfo[]
  classes: ComposeClassInfo[]
  moduleMetrics: ComposeModuleMetrics | null
  moduleSummaries: ModuleHealthSummary[]
  stats: {
    totalComposables: number
    restartableCount: number
    skippableCount: number
    highRiskCount: number
    strongSkippingUnstableCount: number
    hasCsvMetrics: boolean
    p0Count: number
    p1Count: number
    p2Count: number
    skippableRate: number
    totalClasses: number
    stableClasses: number
    unstableClasses: number
    runtimeClasses: number
    rootCauseClassCount: number
    victimClassCount: number
    unreferencedClassCount: number
    dynamicDefaultCount: number
    paramBloatCount: number
    largeGroupCount: number
    strongSkippingHelpedCount: number
    strongSkippingStillRiskyCount: number
    healthScore: number
  }
  topUnstableTypes: Array<{
    typeName: string
    count: number
    inClassesReport: boolean
    composables: string[]
  }>
  rootCauseRanking: RootCauseRoiItem[]
  stabilityConfigSnippet: string
}

export interface ComposeDiffResult {
  beforeSkippableRate: number
  afterSkippableRate: number
  rateDelta: number
  beforeHighRisk: number
  afterHighRisk: number
  newlySkippable: ComposableInfo[]
  regressedComposables: ComposableInfo[]
  fixedClasses: ComposeClassInfo[]
  newlyUnstableClasses: ComposeClassInfo[]
}

const COLLECTION_REGEX = /\b(List|MutableList|ArrayList|Set|MutableSet|HashSet|LinkedHashSet|Map|MutableMap|HashMap|LinkedHashMap|Collection|Iterable|Sequence)\b/
const EXTERNAL_TIME_REGEX = /\b(Date|Calendar|LocalDate|LocalTime|LocalDateTime|Instant|ZonedDateTime|OffsetDateTime|UUID|Uri|Drawable|Bitmap)\b/
const VIEWMODEL_REGEX = /(ViewModel|NavController|NavHostController|CoroutineScope|Context|Activity|Fragment|LazyListState)\b/
const NON_UI_INFRA_REGEX = /(Application|Activity|Fragment|Service|Receiver|Provider|Worker|Bootstrap|Migrator|Repository|Manager|Module|Component|Hilt_.*|Dagger.*|_Factory|_MembersInjector)$/
const LIST_ITEM_NAME_REGEX = /(Item|Card|Row|Cell|Tile|Chip|Badge|Entry|Bubble|Message)$/

export function inferModuleName(pathOrName: string): string {
  const normalized = pathOrName.replace(/\\/g, '/').replace(/^\/+/, '')
  const segments = normalized.split('/').filter(Boolean)
  const filename = segments[segments.length - 1] ?? normalized
  const dirSegments = segments.slice(0, -1)

  const IGNORED_DIRS = /^(build|reports|compose[_-]?compiler|compose[_-]?reports?|compose[_-]?metrics?|debug|release|.*release|.*debug)$/i
  const meaningfulDirs = dirSegments.filter((s) => !IGNORED_DIRS.test(s))
  if (meaningfulDirs.length > 0) {
    // e.g. build/feature/cooking/compose-reports/cooking-classes.txt -> feature:cooking
    return meaningfulDirs.slice(-2).join(':')
  }

  const m = filename.match(
    /^(.+?)(?:[_-](?:debug|release|[a-z0-9]+release|[a-z0-9]+debug))?-(?:composables|classes|module)\.(?:txt|csv|json)$/i,
  )
  if (m && m[1]) return m[1]
  return 'app'
}

const KNOWN_EXTERNAL_PACKAGES: Record<string, string> = {
  LocalDate: 'java.time.LocalDate',
  LocalTime: 'java.time.LocalTime',
  LocalDateTime: 'java.time.LocalDateTime',
  Instant: 'java.time.Instant',
  ZonedDateTime: 'java.time.ZonedDateTime',
  OffsetDateTime: 'java.time.OffsetDateTime',
  UUID: 'java.util.UUID',
  Uri: 'android.net.Uri',
}

export function extractBaseTypeName(typeStr: string): string {
  return typeStr
    .trim()
    .replace(/\?$/, '')
    .replace(/<.*>$/, '')
    .replace(/^.*\./, '')
    .trim()
}

export function extractReferencedTypes(typeStr: string): string[] {
  const matches = typeStr.match(/[A-Z][A-Za-z0-9_]*/g) ?? []
  return Array.from(new Set(matches))
}

function diagnoseParamSuggestions(
  params: ComposeParam[],
  dynamicDefaults: ComposeParam[],
  hasParamBloat: boolean,
): string[] {
  const tips = new Set<string>()
  for (const p of params) {
    if (p.stability !== 'unstable' && p.stability !== 'runtime') continue
    if (COLLECTION_REGEX.test(p.type)) {
      tips.add(
        `参数 \`${p.name}: ${p.type}\` 使用了标准集合接口，建议替换为 kotlinx.collections.immutable 的 ImmutableList / ImmutableMap，或封装进 @Immutable data class。`,
      )
    } else if (VIEWMODEL_REGEX.test(p.type)) {
      tips.add(
        `参数 \`${p.name}: ${p.type}\` 直接传入了重量级对象，建议拆分为不可变 UI State + Lambda 回调，避免整棵子树跟随 ViewModel 耦合。`,
      )
    } else if (EXTERNAL_TIME_REGEX.test(p.type)) {
      tips.add(
        `参数 \`${p.name}: ${p.type}\` 属于外部标准库/平台类型，可在 compose_compiler_config.conf（stabilityConfigurationPath）中声明为稳定类。`,
      )
    } else if (p.stability === 'runtime') {
      tips.add(
        `参数 \`${p.name}: ${p.type}\` 为运行时决定稳定性（常见于泛型或跨模块类型），确保调用处传入稳定实参即可跳过。`,
      )
    } else {
      tips.add(
        `参数 \`${p.name}: ${p.type}\` 被推导为 unstable，请查看下方传播链，优先修复最底层的根因类字段。`,
      )
    }
  }
  for (const dp of dynamicDefaults) {
    tips.add(
      `默认参数 \`${dp.name} = ${dp.defaultExpr}\` 标记为 @dynamic，每次重组都会重新求值；若无需动态读取 CompositionLocal，建议改为静态常量或 remember。`,
    )
  }
  if (hasParamBloat) {
    tips.add(
      `参数总数超过 8 个（${params.length} 个），编译器会生成多组 $changed 位掩码，建议聚合成一个 @Immutable UiState 参数对象。`,
    )
  }
  return Array.from(tips)
}

function diagnoseClassSuggestions(cls: {
  name: string
  stability: ClassStability
  role: ClassRole
  fields: ClassFieldInfo[]
  unstableFields: ClassFieldInfo[]
  mutableVars: ClassFieldInfo[]
  dependsOnUnstableClasses: string[]
}): string[] {
  if (cls.stability === 'stable') return []
  const tips = new Set<string>()
  if (cls.role === 'victim' && cls.dependsOnUnstableClasses.length > 0) {
    tips.add(
      `该类本身没有 var 或可变集合，属于「连坐类」：优先修复它依赖的 ${cls.dependsOnUnstableClasses.join(', ')} 后，此类会自动变为 Stable，切勿盲目直接加 @Immutable。`,
    )
  }
  if (cls.mutableVars.length > 0) {
    const names = cls.mutableVars.map((f) => f.name).join(', ')
    tips.add(`包含可变 var 属性（${names}）：建议改为不可变 val（通过 copy() 更新状态），或改用 mutableStateOf() 托管。`)
  }
  for (const f of cls.unstableFields) {
    if (COLLECTION_REGEX.test(f.type)) {
      tips.add(`字段 \`${f.name}: ${f.type}\` 为标准集合类型：建议改用 ImmutableList / PersistentList，或在确保不可变的前提下为类添加 @Immutable。`)
    } else if (EXTERNAL_TIME_REGEX.test(f.type)) {
      tips.add(`字段 \`${f.name}: ${f.type}\` 为外部类型：建议在 compose_compiler_config.conf 中将其加入稳定白名单。`)
    } else if (!cls.dependsOnUnstableClasses.includes(f.baseTypeName)) {
      tips.add(`字段 \`${f.name}: ${f.type}\` 自身不稳定，请检查其所属模块是否启用 Compose 编译器或在配置文件中声明。`)
    }
  }
  if (tips.size === 0 && cls.stability === 'runtime') {
    tips.add('该类含泛型或外部依赖，稳定性将在运行时由实际类型参数决定。')
  }
  if (tips.size === 0 && cls.stability === 'unstable') {
    tips.add('若该类来自独立未启用 Compose 插件的模块，可将其加入 compose_compiler_config.conf 稳定配置文件或标注 @Immutable。')
  }
  return Array.from(tips)
}

export function parseComposablesReport(content: string, moduleName = 'app'): ComposableInfo[] {
  const lines = content.split(/\r?\n/)
  const results: ComposableInfo[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i].trim()
    if (!line || !/\bfun\s+/.test(line)) {
      i++
      continue
    }

    const blockLines = [lines[i]]
    let openParens = (line.match(/\(/g) ?? []).length - (line.match(/\)/g) ?? []).length
    while (openParens > 0 && i + 1 < lines.length) {
      i++
      blockLines.push(lines[i])
      openParens += (lines[i].match(/\(/g) ?? []).length - (lines[i].match(/\)/g) ?? []).length
    }
    i++

    const raw = blockLines.join('\n')
    const headerLine = blockLines[0].trim()
    const funIdx = headerLine.search(/\bfun\s+/)
    if (funIdx < 0) continue

    const prefix = headerLine.slice(0, funIdx).trim()
    const afterFun = headerLine.slice(funIdx + 3).trim()

    const schemeMatch = prefix.match(/scheme\("([^"]*)"\)/)
    const scheme = schemeMatch ? schemeMatch[1] : undefined
    const modifiers = prefix
      .replace(/scheme\("[^"]*"\)/g, '')
      .split(/\s+/)
      .filter(Boolean)

    const parenStart = afterFun.indexOf('(')
    const name = (parenStart >= 0 ? afterFun.slice(0, parenStart) : afterFun).trim()
    if (!name) continue

    const lastLine = blockLines[blockLines.length - 1].trim()
    const returnMatch = lastLine.match(/\)\s*:\s*(.+)$/)
    const returnType = returnMatch ? returnMatch[1].trim() : undefined

    const paramLines: string[] = []
    if (blockLines.length > 1) {
      for (let k = 1; k < blockLines.length; k++) {
        const pl = blockLines[k].trim()
        if (!pl || pl.startsWith(')')) continue
        paramLines.push(pl)
      }
    } else {
      const inner = afterFun.slice(parenStart + 1, afterFun.lastIndexOf(')')).trim()
      if (inner) paramLines.push(inner)
    }

    const params: ComposeParam[] = []
    for (const pl of paramLines) {
      const m = pl.match(/^(stable|unstable|runtime|uncertain|unused)\s+([^:\s]+)\s*:\s*(.+)$/)
      if (!m) continue
      const rawStab = m[1]
      const stability: ParamStability = rawStab === 'uncertain' ? 'runtime' : (rawStab as ParamStability)
      const paramName = m[2].trim()
      let rest = m[3].trim()
      let defaultExpr: string | undefined
      let defaultKind: 'static' | 'dynamic' | undefined

      const eqIdx = rest.indexOf(' = ')
      if (eqIdx >= 0) {
        defaultExpr = rest.slice(eqIdx + 3).trim()
        rest = rest.slice(0, eqIdx).trim()
        if (defaultExpr.startsWith('@static')) defaultKind = 'static'
        else if (defaultExpr.startsWith('@dynamic')) defaultKind = 'dynamic'
      }

      params.push({
        stability,
        name: paramName,
        type: rest,
        baseTypeName: extractBaseTypeName(rest),
        defaultExpr,
        defaultKind,
      })
    }

    const restartable = modifiers.includes('restartable')
    const skippable = modifiers.includes('skippable')
    const readonly = modifiers.includes('readonly')
    const inline = modifiers.includes('inline')
    const unstableParams = params.filter((p) => p.stability === 'unstable')
    const runtimeParams = params.filter((p) => p.stability === 'runtime')
    const dynamicDefaults = params.filter((p) => p.defaultKind === 'dynamic')
    const hasParamBloat = params.length > 8
    const isHighRisk = restartable && !skippable && !readonly && !inline
    const isStrongSkippingUnstable = restartable && skippable && !readonly && !inline && unstableParams.length > 0

    results.push({
      uid: `${moduleName}::${name}#${results.length}`,
      moduleName,
      name,
      modifiers,
      restartable,
      skippable,
      readonly,
      inline,
      scheme,
      returnType,
      params,
      isHighRisk,
      isStrongSkippingUnstable,
      severity: isHighRisk ? 'P1' : isStrongSkippingUnstable ? 'P1' : dynamicDefaults.length > 0 ? 'P1' : hasParamBloat ? 'P2' : 'OK',
      unstableParams,
      runtimeParams,
      dynamicDefaults,
      hasParamBloat,
      strongSkippingVerdict:
        isHighRisk || isStrongSkippingUnstable ? 'likely-helped' : skippable ? 'already-skippable' : 'n/a',
      rootCauseChains: [],
      suggestions:
        isHighRisk || isStrongSkippingUnstable || dynamicDefaults.length > 0 || hasParamBloat
          ? diagnoseParamSuggestions(params, dynamicDefaults, hasParamBloat)
          : [],
      raw,
    })
  }

  return results
}

export function parseComposablesCsv(content: string): Map<string, ComposableCsvMetrics> {
  const map = new Map<string, ComposableCsvMetrics>()
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return map

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase())
  const idxOf = (key: string) => headers.indexOf(key)
  const nameIdx = idxOf('name')
  if (nameIdx < 0) return map

  const pkgIdx = idxOf('package')
  const groupsIdx = idxOf('groups')
  const callsIdx = idxOf('calls')
  const hasDefIdx = idxOf('hasdefaults')
  const defGroupIdx = idxOf('defaultsgroup')

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim())
    const name = cols[nameIdx]
    if (!name) continue
    const pkg = pkgIdx >= 0 ? cols[pkgIdx] : undefined
    const metrics: ComposableCsvMetrics = {
      packageName: pkg,
      groups: groupsIdx >= 0 ? Number(cols[groupsIdx]) || 0 : 0,
      calls: callsIdx >= 0 ? Number(cols[callsIdx]) || 0 : 0,
      hasDefaults: hasDefIdx >= 0 ? cols[hasDefIdx] === '1' || cols[hasDefIdx] === 'true' : false,
      defaultsGroup: defGroupIdx >= 0 ? cols[defGroupIdx] === '1' || cols[defGroupIdx] === 'true' : false,
    }
    if (pkg) map.set(`${pkg}.${name}`, metrics)
    if (!map.has(name)) map.set(name, metrics)
  }
  return map
}

export function parseClassesReport(content: string, moduleName = 'app'): ComposeClassInfo[] {
  const lines = content.split(/\r?\n/)
  const results: ComposeClassInfo[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i].trim()
    const header = line.match(/^(stable|unstable|runtime|uncertain)\s+class\s+([^\s{]+)/)
    if (!header) {
      i++
      continue
    }

    const rawStab = header[1]
    const stability: ClassStability = rawStab === 'uncertain' ? 'runtime' : (rawStab as ClassStability)
    const name = header[2].trim()
    const blockLines = [lines[i]]
    let braceDepth = (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length
    while (braceDepth > 0 && i + 1 < lines.length) {
      i++
      blockLines.push(lines[i])
      braceDepth += (lines[i].match(/\{/g) ?? []).length - (lines[i].match(/\}/g) ?? []).length
    }
    i++

    const fields: ClassFieldInfo[] = []
    let runtimeStability: string | undefined

    for (let k = 1; k < blockLines.length; k++) {
      const fl = blockLines[k].trim()
      if (!fl || fl === '}') continue
      const rt = fl.match(/^<runtime stability>\s*=\s*(.+)$/)
      if (rt) {
        runtimeStability = rt[1].trim()
        continue
      }
      const fm = fl.match(/^(stable|unstable|runtime|uncertain)\s+(val|var)\s+([^:\s]+)\s*:\s*(.+)$/)
      if (fm) {
        const fStab = fm[1] === 'uncertain' ? 'runtime' : (fm[1] as 'stable' | 'unstable' | 'runtime')
        const fType = fm[4].trim()
        fields.push({
          stability: fStab,
          mutability: fm[2] as 'val' | 'var',
          name: fm[3].trim(),
          type: fType,
          baseTypeName: extractBaseTypeName(fType),
        })
      }
    }

    const unstableFields = fields.filter((f) => f.stability === 'unstable')
    const mutableVars = fields.filter((f) => f.mutability === 'var')

    results.push({
      moduleName,
      name,
      stability,
      runtimeStability,
      fields,
      unstableFields,
      mutableVars,
      role: stability === 'stable' ? 'stable' : stability === 'runtime' ? 'external-runtime' : 'root-cause',
      dependsOnUnstableClasses: [],
      transitiveImpactedClasses: [],
      impactedComposables: [],
      transitiveImpactedComposables: [],
      roiScore: 0,
      suggestions: [],
      raw: blockLines.join('\n'),
    })
  }

  return results
}

export function detectReportKind(
  filename: string,
  content: string,
): 'composables' | 'composables-csv' | 'classes' | 'module' | 'unknown' {
  const lower = filename.toLowerCase()
  if (lower.endsWith('module.json') || (lower.endsWith('.json') && content.includes('skippableComposables'))) {
    return 'module'
  }
  if (lower.endsWith('.csv') || (/^package,name,composable,skippable/i.test(content.trim()))) {
    return 'composables-csv'
  }
  if (lower.includes('composables') && lower.endsWith('.txt')) return 'composables'
  if (lower.includes('classes') && lower.endsWith('.txt')) return 'classes'

  const trimmed = content.trim()
  if (trimmed.startsWith('{') && trimmed.includes('skippableComposables')) return 'module'
  if (/^\s*(stable|unstable|runtime|uncertain)\s+class\s+/m.test(trimmed)) return 'classes'
  if (/\b(restartable|skippable|scheme\(")\b.*\bfun\s+/m.test(trimmed) || /^\s*fun\s+/m.test(trimmed)) {
    return 'composables'
  }
  return 'unknown'
}

function generateStabilityConfig(
  composables: ComposableInfo[],
  classes: ComposeClassInfo[],
): string {
  const externalTimeTypes = new Set<string>()
  const customExternalTypes = new Set<string>()
  const classNameSet = new Set(classes.map((c) => extractBaseTypeName(c.name)))

  const inspectType = (typeStr: string) => {
    for (const ref of extractReferencedTypes(typeStr)) {
      if (COLLECTION_REGEX.test(ref) || VIEWMODEL_REGEX.test(ref)) continue
      if (KNOWN_EXTERNAL_PACKAGES[ref]) {
        externalTimeTypes.add(KNOWN_EXTERNAL_PACKAGES[ref])
      } else if (
        !classNameSet.has(ref) &&
        !['String', 'Int', 'Long', 'Float', 'Double', 'Boolean', 'Unit', 'Any', 'Modifier', 'Composer', 'Function0', 'Function1', 'Function2', 'StateFlow', 'Flow'].includes(ref)
      ) {
        customExternalTypes.add(ref)
      }
    }
  }

  for (const fn of composables) {
    for (const p of fn.unstableParams) inspectType(p.type)
  }
  for (const cls of classes) {
    for (const f of cls.unstableFields) inspectType(f.type)
  }

  const lines: string[] = [
    '// compose_compiler_config.conf',
    '// 放至项目根目录，并在 build.gradle.kts 中通过 stabilityConfigurationFiles 引入',
    '// 注意：仅可将「真正不可变」的外部类加入白名单，切勿盲目添加 MutableList / ViewModel',
    '',
  ]

  if (externalTimeTypes.size > 0) {
    lines.push('// 检测到标准库 / Android 平台不可变类型：')
    const hasJavaTime = Array.from(externalTimeTypes).some((t) => t.startsWith('java.time.'))
    if (hasJavaTime) lines.push('java.time.*')
    for (const t of externalTimeTypes) {
      if (!t.startsWith('java.time.')) lines.push(t)
    }
    lines.push('')
  }

  if (customExternalTypes.size > 0) {
    lines.push('// 检测到未在当前模块 classes.txt 中出现的外部类型（请补全完整包名后取消注释）：')
    for (const t of customExternalTypes) {
      lines.push(`// com.yourcompany.model.${t}`)
    }
    lines.push('')
  }

  if (externalTimeTypes.size === 0 && customExternalTypes.size === 0) {
    lines.push('// 当前报告未检测到需要外部白名单的第三方不可变类')
    lines.push('// 示例：')
    lines.push('java.time.*')
  }

  return lines.join('\n').trim()
}

export function analyzeComposeReports(input: {
  composablesText?: string
  classesText?: string
  composablesCsvText?: string
  moduleJsonText?: string
  modules?: ModuleReportBucket[]
}): ComposeReportAnalysis {
  const buckets: ModuleReportBucket[] =
    input.modules && input.modules.length > 0
      ? input.modules
      : [
          {
            moduleName: 'app',
            composablesText: input.composablesText ?? '',
            classesText: input.classesText ?? '',
            composablesCsvText: input.composablesCsvText,
            moduleJsonText: input.moduleJsonText,
          },
        ]

  const composables: ComposableInfo[] = []
  const classes: ComposeClassInfo[] = []
  let moduleMetrics: ComposeModuleMetrics | null = null

  for (const bucket of buckets) {
    const modFns = bucket.composablesText.trim()
      ? parseComposablesReport(bucket.composablesText, bucket.moduleName)
      : []
    if (bucket.composablesCsvText?.trim()) {
      const csvMap = parseComposablesCsv(bucket.composablesCsvText)
      for (const fn of modFns) {
        const shortName = fn.name.includes('.') ? fn.name.slice(fn.name.lastIndexOf('.') + 1) : fn.name
        const m = csvMap.get(fn.name) ?? csvMap.get(shortName)
        if (m) {
          fn.csvMetrics = m
          if (m.packageName) {
            fn.packageName = m.packageName
            fn.uid = `${bucket.moduleName}::${m.packageName}.${shortName}`
          }
        }
      }
    }
    composables.push(...modFns)

    if (bucket.classesText.trim()) {
      classes.push(...parseClassesReport(bucket.classesText, bucket.moduleName))
    }

    if (bucket.moduleJsonText?.trim()) {
      try {
        const parsed = JSON.parse(bucket.moduleJsonText) as ComposeModuleMetrics
        if (!moduleMetrics) {
          moduleMetrics = { ...parsed }
        } else {
          moduleMetrics.totalComposables =
            (moduleMetrics.totalComposables ?? 0) + (parsed.totalComposables ?? 0)
          moduleMetrics.restartableComposables =
            (moduleMetrics.restartableComposables ?? 0) + (parsed.restartableComposables ?? 0)
          moduleMetrics.skippableComposables =
            (moduleMetrics.skippableComposables ?? 0) + (parsed.skippableComposables ?? 0)
          moduleMetrics.totalClasses =
            (moduleMetrics.totalClasses ?? 0) + (parsed.totalClasses ?? 0)
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  const classMap = new Map<string, ComposeClassInfo>()
  for (const c of classes) {
    classMap.set(c.name, c)
    const simple = extractBaseTypeName(c.name)
    if (!classMap.has(simple)) classMap.set(simple, c)
  }

  // 1. Build class -> unstable class dependency graph & classify Root Cause vs Victim
  const reverseClassDeps = new Map<string, Set<string>>() // childClassName -> parentClassNames
  for (const cls of classes) {
    if (cls.stability === 'stable') continue

    const depSet = new Set<string>()
    let hasDirectOwnRootCause = cls.mutableVars.length > 0

    for (const f of cls.unstableFields) {
      if (COLLECTION_REGEX.test(f.type) || EXTERNAL_TIME_REGEX.test(f.type)) {
        hasDirectOwnRootCause = true
      }
      let matchedNested = false
      for (const refName of extractReferencedTypes(f.type)) {
        const target = classMap.get(refName)
        if (target && target.name !== cls.name && target.stability !== 'stable') {
          depSet.add(target.name)
          matchedNested = true
          if (!reverseClassDeps.has(target.name)) reverseClassDeps.set(target.name, new Set())
          reverseClassDeps.get(target.name)!.add(cls.name)
        }
      }
      if (!matchedNested && !COLLECTION_REGEX.test(f.type)) {
        hasDirectOwnRootCause = true
      }
    }

    cls.dependsOnUnstableClasses = Array.from(depSet)
    if (cls.stability === 'runtime') {
      cls.role = hasDirectOwnRootCause ? 'both' : depSet.size > 0 ? 'victim' : 'external-runtime'
    } else if (hasDirectOwnRootCause && depSet.size > 0) {
      cls.role = 'both'
    } else if (depSet.size > 0) {
      cls.role = 'victim'
    } else {
      cls.role = 'root-cause'
    }

    cls.suggestions = diagnoseClassSuggestions({
      name: cls.name,
      stability: cls.stability,
      role: cls.role,
      fields: cls.fields,
      unstableFields: cls.unstableFields,
      mutableVars: cls.mutableVars,
      dependsOnUnstableClasses: cls.dependsOnUnstableClasses,
    })
  }

  // Helper: DFS to collect transitive upstream impacted classes
  const getTransitiveUpstreamClasses = (startName: string): string[] => {
    const visited = new Set<string>()
    const stack = Array.from(reverseClassDeps.get(startName) ?? [])
    while (stack.length) {
      const cur = stack.pop()!
      if (visited.has(cur) || cur === startName) continue
      visited.add(cur)
      for (const parent of reverseClassDeps.get(cur) ?? []) {
        if (!visited.has(parent)) stack.push(parent)
      }
    }
    return Array.from(visited)
  }

  // Helper: DFS down from a class to extract concrete root-cause chains
  const buildChainsFromClass = (cls: ComposeClassInfo, visited = new Set<string>()): string[][] => {
    if (visited.has(cls.name)) return [[cls.name]]
    const nextVisited = new Set(visited)
    nextVisited.add(cls.name)

    const chains: string[][] = []
    for (const v of cls.mutableVars) {
      chains.push([cls.name, `var ${v.name}: ${v.type}`])
    }
    for (const f of cls.unstableFields) {
      if (COLLECTION_REGEX.test(f.type)) {
        chains.push([cls.name, `${f.name}: ${f.type}`])
      } else if (EXTERNAL_TIME_REGEX.test(f.type)) {
        chains.push([cls.name, `${f.name}: ${f.type} (外部类型)`])
      }
      for (const refName of extractReferencedTypes(f.type)) {
        const nested = classMap.get(refName)
        if (nested && nested.name !== cls.name && nested.stability !== 'stable') {
          const subChains = buildChainsFromClass(nested, nextVisited)
          for (const sc of subChains) {
            chains.push([cls.name, ...sc])
          }
        }
      }
    }
    if (!chains.length) chains.push([cls.name])
    return chains.slice(0, 4)
  }

  // 2. Link composables -> classes, build chains, evaluate Strong Skipping
  //    IMPORTANT: Under Kotlin 2.0.20+ Strong Skipping Mode, restartable composables with unstable params
  //    are still marked `skippable` (using === reference equality). We MUST analyze them too!
  const offenderMap = new Map<string, Set<string>>()
  for (const fn of composables) {
    if (!fn.isHighRisk && !fn.isStrongSkippingUnstable) continue

    let hasReferenceChurnRisk = false
    const chains: string[][] = []

    for (const p of [...fn.unstableParams, ...fn.runtimeParams]) {
      const key = p.baseTypeName || p.type
      if (!offenderMap.has(key)) offenderMap.set(key, new Set())
      offenderMap.get(key)!.add(fn.name)

      if (COLLECTION_REGEX.test(p.type)) {
        hasReferenceChurnRisk = true
        chains.push([`${p.name}: ${p.type}`, '标准集合接口（每次映射易产生新引用）'])
      }

      for (const refName of extractReferencedTypes(p.type)) {
        const cls = classMap.get(refName)
        if (cls && cls.stability !== 'stable') {
          if (!cls.impactedComposables.includes(fn.name)) {
            cls.impactedComposables.push(fn.name)
          }
          if (cls.mutableVars.length > 0 || cls.unstableFields.some((f) => COLLECTION_REGEX.test(f.type))) {
            hasReferenceChurnRisk = true
          }
          for (const c of buildChainsFromClass(cls)) {
            chains.push([`${p.name}: ${p.type}`, ...c])
          }
        }
      }
    }

    // Deduplicate chains
    const seenChain = new Set<string>()
    fn.rootCauseChains = chains.filter((c) => {
      const k = c.join(' -> ')
      if (seenChain.has(k)) return false
      seenChain.add(k)
      return true
    }).slice(0, 6)

    fn.strongSkippingVerdict = hasReferenceChurnRisk ? 'still-risky' : 'likely-helped'
  }

  // Compute P0 / P1 / P2 / OK severity on every composable & sort P0 first
  for (const fn of composables) {
    const shortName = fn.name.includes('.') ? fn.name.slice(fn.name.lastIndexOf('.') + 1) : fn.name
    const isListLike = LIST_ITEM_NAME_REGEX.test(shortName)
    const isLargeGroup = (fn.csvMetrics?.groups ?? 0) >= 20
    if (fn.isHighRisk) {
      fn.severity =
        fn.strongSkippingVerdict === 'still-risky' || isListLike || fn.dynamicDefaults.length > 0
          ? 'P0'
          : 'P1'
    } else if (fn.isStrongSkippingUnstable) {
      // Under Strong Skipping, unstable params with mutable collections/var or inside list items are still P0/P1
      fn.severity = fn.strongSkippingVerdict === 'still-risky' && isListLike ? 'P0' : fn.strongSkippingVerdict === 'still-risky' ? 'P1' : 'P2'
    } else if (fn.dynamicDefaults.length > 0 || isLargeGroup) {
      fn.severity = 'P1'
    } else if (fn.hasParamBloat || fn.runtimeParams.length > 0) {
      fn.severity = 'P2'
    } else {
      fn.severity = 'OK'
    }
  }
  const sevRank = (s: RiskSeverity) => (s === 'P0' ? 0 : s === 'P1' ? 1 : s === 'P2' ? 2 : 3)
  composables.sort((a, b) => sevRank(a.severity) - sevRank(b.severity))

  // 3. Compute transitive impacted composables & ROI score for each unstable class
  //    Also downgrade classes with 0 composable references to 'unreferenced' noise when composables.txt is present
  const hasComposablesData = composables.length > 0
  for (const cls of classes) {
    if (cls.stability === 'stable') continue
    cls.transitiveImpactedClasses = getTransitiveUpstreamClasses(cls.name)
    const compSet = new Set<string>(cls.impactedComposables)
    for (const parentName of cls.transitiveImpactedClasses) {
      const parentCls = classMap.get(parentName)
      if (parentCls) {
        for (const fnName of parentCls.impactedComposables) compSet.add(fnName)
      }
    }
    cls.transitiveImpactedComposables = Array.from(compSet)

    const simpleName = extractBaseTypeName(cls.name)
    const isInfra = NON_UI_INFRA_REGEX.test(simpleName)
    if (hasComposablesData && cls.transitiveImpactedComposables.length === 0) {
      cls.role = 'unreferenced'
      cls.roiScore = 0
      cls.suggestions = [
        isInfra
          ? `该类属于非 UI 基础/组件类（${simpleName}），且未被任何 @Composable 引用，不会引发重组，可安全忽略。`
          : '该类未被当前报告中的任何 @Composable 直接或间接引用，不会触发重组，无需处理。',
      ]
    } else {
      cls.roiScore =
        cls.transitiveImpactedComposables.length * 3 + cls.transitiveImpactedClasses.length * 2
    }
  }

  // Sort classes so active root-causes appear first and unreferenced noise sinks to bottom
  classes.sort((a, b) => {
    const rank = (r: ClassRole) =>
      r === 'root-cause' ? 0 : r === 'both' ? 1 : r === 'victim' ? 2 : r === 'external-runtime' ? 3 : r === 'unreferenced' ? 4 : 5
    const diff = rank(a.role) - rank(b.role)
    if (diff !== 0) return diff
    return b.roiScore - a.roiScore
  })

  // 4. Build Root Cause ROI Ranking
  const rootCauseRanking: RootCauseRoiItem[] = []
  for (const cls of classes) {
    if (cls.role === 'root-cause' || cls.role === 'both') {
      const reasons: string[] = []
      if (cls.mutableVars.length) reasons.push(`var ${cls.mutableVars.map((v) => v.name).join('/')}`)
      if (cls.unstableFields.some((f) => COLLECTION_REGEX.test(f.type))) reasons.push('可变集合字段')
      if (cls.unstableFields.some((f) => EXTERNAL_TIME_REGEX.test(f.type))) reasons.push('外部平台类型')
      if (!reasons.length) reasons.push('不稳定成员 / 外部模块类')

      rootCauseRanking.push({
        name: cls.name,
        kind: 'class',
        role: cls.role,
        directReason: reasons.join(' · '),
        impactedComposableCount: cls.transitiveImpactedComposables.length,
        impactedClassCount: cls.transitiveImpactedClasses.length,
        composables: cls.transitiveImpactedComposables,
        inClassesReport: true,
        roiScore: cls.roiScore,
      })
    }
  }
  // Also include standalone collection/external types directly used in composables
  for (const [typeName, fnSet] of offenderMap.entries()) {
    if (classMap.has(typeName)) continue
    const isCol = COLLECTION_REGEX.test(typeName)
    rootCauseRanking.push({
      name: typeName,
      kind: isCol ? 'collection' : 'external',
      role: 'external',
      directReason: isCol ? '标准集合接口（建议 ImmutableList/Map）' : '外部未声明稳定类型',
      impactedComposableCount: fnSet.size,
      impactedClassCount: 0,
      composables: Array.from(fnSet),
      inClassesReport: false,
      roiScore: fnSet.size * 3,
    })
  }
  rootCauseRanking.sort((a, b) => b.roiScore - a.roiScore || b.impactedComposableCount - a.impactedComposableCount)

  const restartableCount = composables.filter((c) => c.restartable).length
  const skippableCount = composables.filter((c) => c.skippable).length
  const highRiskCount = composables.filter((c) => c.isHighRisk).length
  const strongSkippingUnstableCount = composables.filter((c) => c.isStrongSkippingUnstable).length
  const hasCsvMetrics = composables.some((c) => !!c.csvMetrics)
  const p0Count = composables.filter((c) => c.severity === 'P0').length
  const p1Count = composables.filter((c) => c.severity === 'P1').length
  const p2Count = composables.filter((c) => c.severity === 'P2').length
  const skippableRate =
    restartableCount > 0
      ? Math.round((skippableCount / restartableCount) * 1000) / 10
      : moduleMetrics?.restartableComposables
        ? Math.round(
            ((moduleMetrics.skippableComposables ?? 0) / moduleMetrics.restartableComposables) *
              1000,
          ) / 10
        : 100

  // Per-module health breakdown
  const modNames = Array.from(
    new Set([...composables.map((c) => c.moduleName), ...classes.map((c) => c.moduleName)]),
  )
  const moduleSummaries: ModuleHealthSummary[] = modNames
    .map((mod) => {
      const mFns = composables.filter((c) => c.moduleName === mod)
      const mCls = classes.filter((c) => c.moduleName === mod)
      const mRestartable = mFns.filter((c) => c.restartable).length
      const mSkippable = mFns.filter((c) => c.skippable).length
      const mHighRisk = mFns.filter((c) => c.isHighRisk).length
      const mP0 = mFns.filter((c) => c.severity === 'P0').length
      const mP1 = mFns.filter((c) => c.severity === 'P1').length
      const mSkipRate = mRestartable > 0 ? Math.round((mSkippable / mRestartable) * 1000) / 10 : 100
      const mRelevantCls = mCls.filter((c) => c.role !== 'unreferenced')
      const mClsRate =
        mRelevantCls.length > 0
          ? (mRelevantCls.filter((c) => c.stability === 'stable').length / mRelevantCls.length) * 100
          : mSkipRate
      const mScore = Math.round(mSkipRate * 0.7 + mClsRate * 0.3)
      return {
        moduleName: mod,
        totalComposables: mFns.length,
        restartableCount: mRestartable,
        skippableCount: mSkippable,
        highRiskCount: mHighRisk,
        p0Count: mP0,
        p1Count: mP1,
        skippableRate: mSkipRate,
        unstableClasses: mCls.filter((c) => c.stability === 'unstable').length,
        rootCauseClasses: mCls.filter((c) => c.role === 'root-cause' || c.role === 'both').length,
        healthScore: mScore,
      }
    })
    .sort((a, b) => a.healthScore - b.healthScore || b.p0Count - a.p0Count)

  const stableClasses = classes.filter((c) => c.stability === 'stable').length
  const unstableClasses = classes.filter((c) => c.stability === 'unstable').length
  const runtimeClasses = classes.filter((c) => c.stability === 'runtime').length
  const rootCauseClassCount = classes.filter((c) => c.role === 'root-cause' || c.role === 'both').length
  const victimClassCount = classes.filter((c) => c.role === 'victim').length
  const unreferencedClassCount = classes.filter((c) => c.role === 'unreferenced').length
  const dynamicDefaultCount = composables.filter((c) => c.dynamicDefaults.length > 0).length
  const paramBloatCount = composables.filter((c) => c.hasParamBloat).length
  const largeGroupCount = composables.filter((c) => (c.csvMetrics?.groups ?? 0) >= 20).length
  const strongSkippingHelpedCount = composables.filter(
    (c) => (c.isHighRisk || c.isStrongSkippingUnstable) && c.strongSkippingVerdict === 'likely-helped',
  ).length
  const strongSkippingStillRiskyCount = composables.filter(
    (c) => (c.isHighRisk || c.isStrongSkippingUnstable) && c.strongSkippingVerdict === 'still-risky',
  ).length

  // Exclude unreferenced noise classes (e.g. Application/Activity/DI) from health score penalty
  const relevantClasses = classes.filter((c) => c.role !== 'unreferenced')
  const classStableRate =
    relevantClasses.length > 0
      ? (relevantClasses.filter((c) => c.stability === 'stable').length / relevantClasses.length) * 100
      : skippableRate
  const healthScore = Math.round(skippableRate * 0.7 + classStableRate * 0.3)

  const topUnstableTypes = Array.from(offenderMap.entries())
    .map(([typeName, fnSet]) => ({
      typeName,
      count: fnSet.size,
      inClassesReport: classMap.has(typeName),
      composables: Array.from(fnSet),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  return {
    composables,
    classes,
    moduleMetrics,
    moduleSummaries,
    stats: {
      totalComposables: composables.length || moduleMetrics?.totalComposables || 0,
      restartableCount: restartableCount || moduleMetrics?.restartableComposables || 0,
      skippableCount: skippableCount || moduleMetrics?.skippableComposables || 0,
      highRiskCount,
      strongSkippingUnstableCount,
      hasCsvMetrics,
      p0Count,
      p1Count,
      p2Count,
      skippableRate,
      totalClasses: classes.length || moduleMetrics?.totalClasses || 0,
      stableClasses: stableClasses || moduleMetrics?.effectivelyStableClasses || 0,
      unstableClasses: unstableClasses || moduleMetrics?.inferredUnstableClasses || 0,
      runtimeClasses: runtimeClasses || moduleMetrics?.inferredUncertainClasses || 0,
      rootCauseClassCount,
      victimClassCount,
      unreferencedClassCount,
      dynamicDefaultCount,
      paramBloatCount,
      largeGroupCount,
      strongSkippingHelpedCount,
      strongSkippingStillRiskyCount,
      healthScore,
    },
    topUnstableTypes,
    rootCauseRanking: rootCauseRanking.slice(0, 10),
    stabilityConfigSnippet: generateStabilityConfig(composables, classes),
  }
}

export function diffComposeReports(
  before: ComposeReportAnalysis,
  after: ComposeReportAnalysis,
): ComposeDiffResult {
  const beforeFnMap = new Map(before.composables.map((c) => [c.name, c]))
  const beforeClsMap = new Map(before.classes.map((c) => [c.name, c]))

  const newlySkippable: ComposableInfo[] = []
  const regressedComposables: ComposableInfo[] = []

  for (const fn of after.composables) {
    const prev = beforeFnMap.get(fn.name)
    if (!prev) continue
    if (!prev.skippable && fn.skippable) newlySkippable.push(fn)
    else if (prev.skippable && !fn.skippable && fn.restartable) regressedComposables.push(fn)
  }

  const fixedClasses: ComposeClassInfo[] = []
  const newlyUnstableClasses: ComposeClassInfo[] = []

  for (const cls of after.classes) {
    const prev = beforeClsMap.get(cls.name)
    if (!prev) {
      if (cls.stability === 'unstable') newlyUnstableClasses.push(cls)
      continue
    }
    if (prev.stability !== 'stable' && cls.stability === 'stable') fixedClasses.push(cls)
    else if (prev.stability === 'stable' && cls.stability === 'unstable') newlyUnstableClasses.push(cls)
  }

  const rateDelta = Math.round((after.stats.skippableRate - before.stats.skippableRate) * 10) / 10

  return {
    beforeSkippableRate: before.stats.skippableRate,
    afterSkippableRate: after.stats.skippableRate,
    rateDelta,
    beforeHighRisk: before.stats.highRiskCount,
    afterHighRisk: after.stats.highRiskCount,
    newlySkippable,
    regressedComposables,
    fixedClasses,
    newlyUnstableClasses,
  }
}

export function exportMarkdownReport(
  analysis: ComposeReportAnalysis,
  diff?: ComposeDiffResult | null,
): string {
  const s = analysis.stats
  const lines: string[] = [
    '# Jetpack Compose 稳定性与重组体检报告',
    '',
    '## 1. 核心指标概览',
    '',
    `| 指标 | 数值 |`,
    `| --- | --- |`,
    `| 健康评分 | **${s.healthScore} / 100** |`,
    `| Skippable 跳过率 | **${s.skippableRate}%** (${s.skippableCount} / ${s.restartableCount} restartable) |`,
    `| 高危不可跳过 Composable | **${s.highRiskCount}** 个 |`,
    `| Unstable 类（根因 / 连坐） | **${s.unstableClasses}** 个（根因 ${s.rootCauseClassCount} · 连坐 ${s.victimClassCount}） |`,
    `| @dynamic 动态默认值 | ${s.dynamicDefaultCount} 处 |`,
    `| Strong Skipping 评估 | 可缓解 ${s.strongSkippingHelpedCount} 个 · 仍需改代码 ${s.strongSkippingStillRiskyCount} 个 |`,
    '',
  ]

  if (analysis.rootCauseRanking.length) {
    lines.push('## 2. 优先修复清单（按影响面 ROI 排序）', '')
    lines.push('| 根因类型 | 根因说明 | 连锁影响 Composable | 影响上层类 |')
    lines.push('| --- | --- | --- | --- |')
    for (const r of analysis.rootCauseRanking) {
      lines.push(
        `| \`${r.name}\` | ${r.directReason} | ${r.impactedComposableCount} 个 | ${r.impactedClassCount} 个 |`,
      )
    }
    lines.push('')
  }

  const highRisk = analysis.composables.filter((c) => c.isHighRisk)
  if (highRisk.length) {
    lines.push('## 3. 高危不可跳过 Composable 明细', '')
    for (const fn of highRisk) {
      const verdict =
        fn.strongSkippingVerdict === 'still-risky' ? '需代码层改造' : 'Strong Skipping 可缓解'
      lines.push(`### \`${fn.name}\`（${verdict}）`)
      for (const p of fn.unstableParams) {
        lines.push(`- \`unstable ${p.name}: ${p.type}\``)
      }
      if (fn.rootCauseChains.length) {
        lines.push(`- **传播链**：${fn.rootCauseChains.map((c) => c.join(' → ')).join('；')}`)
      }
      lines.push('')
    }
  }

  if (diff) {
    lines.push('## 4. 优化前后对比 (Diff)', '')
    lines.push(
      `- Skippable 跳过率：\`${diff.beforeSkippableRate}%\` → \`${diff.afterSkippableRate}%\`（**${diff.rateDelta >= 0 ? `+${diff.rateDelta}%` : `${diff.rateDelta}%`}**）`,
    )
    lines.push(`- 高危不可跳过：\`${diff.beforeHighRisk}\` → \`${diff.afterHighRisk}\``)
    if (diff.newlySkippable.length) {
      lines.push(`- 新变为 Skippable：${diff.newlySkippable.map((c) => `\`${c.name}\``).join(', ')}`)
    }
    if (diff.fixedClasses.length) {
      lines.push(`- 已修复为 Stable 的类：${diff.fixedClasses.map((c) => `\`${c.name}\``).join(', ')}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}
