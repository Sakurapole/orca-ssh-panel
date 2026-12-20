import { atom, Badge, Button, Card, Collapsible, Heading, on, plugin, Progress, read, Row, Select, set, Stack, Table, Text, type PanelContext } from 'orca'
import type { Diagnostic, Discovery, Metrics, Stage } from './protocol'

const discovery = atom<Discovery | null>(null)
const selected = atom('')
const metrics = atom<Metrics | null>(null)
const status = atom('正在检测当前项目')
const diagnostic = atom<Diagnostic | null>(null)
const cleanup = atom<Diagnostic | null>(null)
const busy = atom(false)
const checking = atom(false)
let generation = 0
let detection = 0
let manual = false
let eventSignature: string | undefined

const stageLabels: Record<Stage, string> = {
  discover: '检测工作区', mapping: '映射远程主机', start: '启动后台采集', read: '读取完整采集结果',
  parse: '解析指标', cleanup: '清理后台终端'
}
const errorLabels: Record<string, string> = {
  no_focus: '当前没有聚焦工作区', focus_id_missing: '当前工作区未提供可映射的 ID',
  focus_unmapped: '工作区列表中没有与焦点 ID 对应的工作区',
  focus_ambiguous: '多个工作区与焦点 ID 对应，无法确认主机',
  focus_folder_not_listed: 'Orca 提供了焦点文件夹 ID，但工作区列表中没有这一项',
  focus_folder_list_incomplete: 'Orca 返回的工作区列表不完整，未找到焦点文件夹',
  focus_folder_host_missing: 'Orca 列出了焦点文件夹，但未向插件提供主机或项目关联',
  focus_local: 'Orca 将当前工作区标记为本机',
  host_projection_incomplete: 'Orca 返回的列表不完整，无法验证工作区主机',
  remote_host_unconfirmed: '当前工作区的远程主机归属未确认',
  target_required: '请选择远程工作区', target_changed: '目标已切换或无法确认，请重新检测',
  capability_denied: '插件缺少主机 API 授权', not_permitted: '当前主机 API 不允许此操作',
  unknown_method: '当前 Orca 版本不支持此 API', read_timeout: '等待采集完整输出超时',
  timeout: '主机 API 请求超时', empty_or_invalid_data: '未获得有效 Linux 指标',
  partial_data: '部分指标不可用，远端命令或权限可能受限', action_failed: '主机操作失败，请检查远端连接状态'
}

function clear(): void {
  generation++
  set(metrics, null)
  set(diagnostic, null)
  set(cleanup, null)
  set(busy, false)
}

async function refresh(): Promise<void> {
  const found = read(discovery)
  const targetId = read(selected)
  if (!found || !targetId || read(busy) || read(checking)) return
  clear()
  const requestId = generation
  set(busy, true)
  set(status, '正在确认采集目标')
  try {
    const result = await plugin.request('metrics.refresh', { targetId, focusKey: found.focusKey, manual, requestId }, { timeoutMs: 60000 })
    if (requestId !== generation) return
    set(metrics, result.metrics)
    set(diagnostic, result.diagnostic)
    set(cleanup, result.cleanup)
    set(status, result.metrics ? '连接成功 · 已更新' : '采集失败')
  } catch {
    if (requestId !== generation) return
    set(diagnostic, { stage: 'read', code: 'request_failed' })
    set(status, '采集请求失败')
  } finally {
    if (requestId === generation) set(busy, false)
  }
}

async function detect(force = false): Promise<void> {
  const ticket = ++detection
  set(checking, true)
  if (force) {
    clear()
    set(selected, '')
    set(discovery, null)
    set(status, '正在检测当前项目')
    manual = false
  }
  try {
    const result = await plugin.request('targets.discover')
    if (ticket !== detection) return
    set(checking, false)
    const previous = read(discovery)
    if (!force && previous?.focusKey === result.focusKey && previous.focusedId === result.focusedId && (!read(selected) || result.targets.some(target => target.id === read(selected)))) {
      // Opening or closing our own terminal also emits workspace.changed.
      set(discovery, result)
      return
    }
    clear()
    manual = false
    set(discovery, result)
    set(selected, result.focusedId ?? '')
    set(diagnostic, result.diagnostic)
    set(status, result.focusedId ? '已确认远程工作区' : result.targets.length ? '请选择远程工作区' : '无已确认远程工作区')
    if (result.focusedId) await refresh()
  } catch {
    if (ticket !== detection) return
    set(checking, false)
    clear()
    set(discovery, null)
    set(selected, '')
    set(diagnostic, { stage: 'discover', code: 'request_failed' })
    set(status, '检测失败')
  }
}

export function setup(ctx: PanelContext): () => void {
  eventSignature = undefined
  ctx.subscriptions.push(on('workspace.changed', ({ context }) => {
    const signature = JSON.stringify(context ? [context.workspaceId, context.displayName, context.branch] : null)
    const changed = signature !== eventSignature
    eventSignature = signature
    // Frames may omit the path-bearing ID. Worker detection uses the full context.
    if (changed || !context?.workspaceId) void detect(changed)
  }))
  ctx.subscriptions.push(plugin.on('metrics.stage', ({ requestId, stage }) => {
    if (requestId === generation && read(busy)) set(status, stageLabels[stage])
  }))
  // The event subscription replays the current context; also initialize if it cannot deliver.
  if (eventSignature === undefined) void detect(true)
  const timer = setInterval(() => { if (read(ctx.visible) && read(selected) && !read(busy)) void refresh() }, 30000)
  return () => { clearInterval(timer); generation++; detection++ }
}

function bytes(n: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let index = 0
  while (n >= 1024 && index < units.length - 1) { n /= 1024; index++ }
  return `${n.toFixed(index ? 1 : 0)} ${units[index]}`
}

function Usage({ title, value }: { title: string; value: Metrics['memory'] }) {
  return <Card title={title}>{value ? <Stack gap="xs"><Text>{bytes(value.used)} / {bytes(value.total)}</Text><Progress label={title} value={value.used / value.total * 100} /></Stack> : <Text muted>不可用</Text>}</Card>
}

export default function Panel() {
  const found = read(discovery)
  const data = read(checking) ? null : read(metrics)
  const issue = read(diagnostic)
  const clean = read(cleanup)
  const projection = found?.projection
  const needsSetup = found?.targets.length === 0 && issue?.stage === 'mapping' &&
    ['focus_folder_not_listed', 'focus_folder_list_incomplete', 'focus_folder_host_missing'].includes(issue.code)
  const hostLabels = { unlisted: '没有对应项', ambiguous: '多项匹配', missing: '未提供', local: '本机', ssh: 'SSH', runtime: '配对服务器', unknown: '未知' }
  const projectLabels = { absent: '未提供', unlisted: '项目未列出', listed: '项目已列出' }
  return (
    <Stack gap="md">
      <Heading>服务器资源</Heading>
      <Badge tone={issue ? 'warning' : data ? 'success' : 'neutral'}>{read(checking) ? '正在检测当前项目' : read(status)}</Badge>
      <Select label="远程工作区" disabled={read(checking)} value={read(selected)} placeholder="选择已保存的远程工作区" options={(found?.targets ?? []).map(target => ({ value: target.id, label: target.label }))} onChange={value => {
        clear()
        manual = true
        set(selected, value)
        set(status, '已手动选择目标')
        void refresh()
      }} />
      <Row gap="xs"><Button onPress={() => refresh()} disabled={!read(selected) || read(busy) || read(checking)}>刷新</Button><Button variant="ghost" onPress={() => detect(true)}>重新检测</Button></Row>
      {issue && <Text>{errorLabels[issue.code] ?? `${stageLabels[issue.stage]}失败`}</Text>}
      {needsSetup && <Text muted>在 Orca 的项目设置中确认该目录已登记在已连接的 SSH 主机下，然后从该主机的项目条目打开工作区并重新检测。</Text>}
      {(projection?.workspacesTruncated || projection?.projectsTruncated) && <Text muted>Orca 返回的列表不完整。</Text>}
      {read(busy) && <Progress label="采集中" />}
      {data && <Stack gap="md">
        <Card title="CPU 利用率">{data.cpu === null ? <Text muted>不可用</Text> : <Stack gap="xs"><Text>{`${data.cpu.toFixed(1)}%`}</Text><Progress label="CPU" value={data.cpu} /></Stack>}</Card>
        <Usage title="内存" value={data.memory} />
        <Usage title="根文件系统" value={data.disk} />
        <Card title="主要进程"><Table label="进程" columns={[{ key: 'pid', label: 'PID' }, { key: 'command', label: '命令' }, { key: 'cpu', label: 'CPU %' }, { key: 'memory', label: '内存 %' }]} rows={data.processes.map(p => ({ key: String(p.pid), cells: { pid: p.pid, command: p.command, cpu: p.cpu, memory: p.memory } }))} emptyText="不可用" maxHeight="md" /></Card>
        <Card title="网络"><Table label="网络" columns={[{ key: 'name', label: '接口' }, { key: 'rx', label: '累计接收 / 速率' }, { key: 'tx', label: '累计发送 / 速率' }]} rows={data.network.map((n, i) => ({ key: String(i), cells: { name: n.name, rx: `${bytes(n.received)} / ${bytes(n.receiveRate)}/s`, tx: `${bytes(n.sent)} / ${bytes(n.sendRate)}/s` } }))} emptyText="不可用" maxHeight="md" /></Card>
        {data.missing.length > 0 && <Text muted>缺少指标：{data.missing.join('、')}</Text>}
      </Stack>}
      <Collapsible title="诊断">
        {projection && <Stack gap="xs">
          <Text muted>workspace.list · 工作区 {projection.workspaceCount}，明确标记为远端 {projection.remoteWorkspaceCount}{projection.workspacesTruncated ? '（列表不完整）' : ''}</Text>
          <Text muted>project.list · 项目 {projection.projectCount}，远程 {projection.remoteProjectCount}{projection.projectsTruncated ? '（列表不完整）' : ''}</Text>
          <Text muted>workspace.readContext · 焦点 ID 类型 {projection.focusType}，列表匹配 {projection.focusMatches} 项</Text>
          <Text muted>焦点 hostId · {hostLabels[projection.focusWorkspaceHost]}</Text>
          <Text muted>焦点 projectId · {projectLabels[projection.focusProjectLink]}</Text>
        </Stack>}
        <Text muted>候选远程工作区：{found?.targets.length ?? 0}</Text>
        <Text muted>焦点映射：{found?.focusedId ? '已确认' : '未确认'}</Text>
        <Text muted>目标选择：{read(selected) ? manual ? '手动' : '自动' : '无'}</Text>
        {issue && <Text>{stageLabels[issue.stage]} / {issue.code}</Text>}
        {clean && <Text>清理后台终端 / {clean.code}</Text>}
      </Collapsible>
    </Stack>
  )
}
