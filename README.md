# Orca SSH resource panel

社区开发的 Orca 插件，为当前远程项目显示 Linux 服务器资源。使用 Orca 插件 Host API，无需在服务器额外部署服务。

## 安装与更新

在 Orca 所在机器运行：

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

Orca 会提示审核插件的三个能力：读取工作区、创建和关闭采集终端、读取终端输出。请在 Orca 中完成授权。已安装用户可在插件设置中检查更新。当前版本为 0.2.3，要求 Orca 1.4.259 或更高版本。

## 使用

打开已保存并连接的 SSH 项目、远程文件夹或配对 runtime 项目，点击右侧栏的资源图标。插件自动识别当前工作区对应的远程主机并开始采集，在面板可见时每 30 秒刷新。可手动刷新或重新检测。若 Orca 未提供可唯一匹配的工作区 ID，请从已保存的远程工作区候选中明确选择目标。无需输入 SSH 凭证或打开 SSH shell。

显示 CPU 实际利用率、内存和根文件系统用量、主要进程、网络累计收发量及采样速率。CPU 与网络使用约一秒的采样区间。若部分指标缺失，面板显示具体项目；可展开诊断查看失败阶段和错误码。

采集通过 Orca 在选定工作区创建专用后台终端执行固定只读 Linux 命令，随后关闭该终端。插件不会向用户已有终端发送命令，也不会自动采集本地工作区或其他主机。连接失败时请检查 Orca 的远程连接状态，再重新检测。

## Windows 上的 SSH 项目未出现在诊断中

若显示「焦点文件夹未列出」或「未提供主机或项目关联」，请从 Orca 的 **添加项目** 菜单选择已保存的 SSH 主机，再用 **Browse folder…** 打开服务器上的目录。如果服务器目录里已有 Git 仓库，请直接选择它的根目录并打开该 SSH 项目下的工作区，回到面板点 **重新检测**。成功的入口需要 Orca 向插件提供远端工作区的 `hostId`，或提供指向远端项目的 `projectId`。仅有主机连接或项目主机设置记录时，插件仍可能缺少可用的工作区路由。如果目录只能作为项目组文件夹打开，且重新检测仍缺少字段，需要 Orca 在插件 Host API 中提供该文件夹的实际主机归属。

在 Windows 的 Orca CLI 可以运行 `orca host list --json`、`orca project setups --environment local --json` 和 `orca worktree list --environment local --json` 对照已保存主机、设置和工作区。前两条有 SSH 记录而插件仍无候选，说明主机或设置没有投影为插件可用的远端工作区。分享诊断时请使用面板里的计数与错误码，CLI 原始结果可能包含地址和路径。

## 开发

```sh
orca plugin types .
orca plugin validate . --json
orca plugin inspect . --json
orca plugin test . --json
orca plugin check . --json
npx tsc -p .
```

详细运行方式见 [PLUGIN.md](PLUGIN.md)。
