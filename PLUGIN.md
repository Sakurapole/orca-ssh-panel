# 插件实现

此社区插件遵循 Orca manifest v2 和 trusted-worker 执行规范。面板使用 Orca components，worker 通过 `plugin.request` 响应请求。安装使用 Git URL：

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

当前版本 0.2.3。

## 目标识别

`workspace.readContext` 提供焦点上下文，`workspace.list` 提供可路由的工作区 ID，`project.list` 提供项目的执行主机。Orca 1.4.308 的工作区投影将持久身份表示为 `identity:wt2:<host>:<instance>`，也支持原始 `repoId::path` 和 `folder:<id>`。工作区的 hostId 可能为空，此时通过项目主机和持久身份确定归属。仅允许确认的 SSH 或 runtime 远程主机。原始 ID 必须与项目 ID、路径唯一匹配；冲突或未知归属时保留明确的远程工作区候选供手动选择。组件通过 Orca 的 workspace.changed 事件跟随焦点，无需现有 SSH 终端。

## Orca 1.4.308 的投影限制

桌面文件夹主机解析可以读取文件夹的 `connectionId` 和项目组归属。插件 Host API 的 `workspace.list` 对项目组文件夹只返回 `executionHostId` 作为 `hostId`，并将 `projectId` 设为 null。插件的 `project.list` 来源为 `repo.list`，独立的 project host setup 由另一套命令读取。焦点的 `folder:<id>` 本身不含主机。插件仅使用 Host API 明确给出的主机和工作区路由。通过 Orca 桌面端在 SSH 主机下导入实际远程项目并打开其工作区的步骤见 README。

- [插件工作区和项目投影](https://github.com/stablyai/orca/blob/v1.4.308/src/main/plugins/workers/host-api/plugin-host-workspace-list.ts)
- [文件夹主机解析](https://github.com/stablyai/orca/blob/v1.4.308/src/shared/folder-workspaces/folder-workspace-execution-host.ts)
- [项目主机设置与仓库的兼容投影](https://github.com/stablyai/orca/blob/v1.4.308/src/main/persistence/tracking-repos/project-host-compatibility.ts)

## 采集和诊断

Worker 重新核验目标后，调用 `terminal.create` 在所选工作区启动专用后台采集终端。固定命令使用 Linux /proc、df、ps 和 awk，采集约一秒的 CPU 与网络增量，并读取内存、根文件系统及进程指标。通过 `terminal.read` 等待完整标记，最后仅关闭自身创建的终端。命令无需用户输入，不读取用户已有终端；部分命令不可用时报告缺失指标。授权能力为 workspace:read、terminal:send、terminal:read。

面板显示中文状态、错误码及脱敏诊断。Worker 日志仅记录失败阶段和错误码，避免记录原始终端输出和敏感路径。可见面板每 30 秒刷新，也支持手动刷新与重新检测。

开发与验证命令见 README。
