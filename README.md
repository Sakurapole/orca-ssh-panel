# Orca SSH resource panel

社区开发的 Orca 插件，为当前远程项目显示 Linux 服务器资源。使用 Orca 插件 Host API，无需在服务器额外部署服务。

## 安装与更新

在 Orca 所在机器运行：

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

Orca 会提示审核插件的三个能力：读取工作区、创建和关闭采集终端、读取终端输出。请在 Orca 中完成授权。已安装用户可在插件设置中检查更新。当前版本为 0.2.2，要求 Orca 1.4.259 或更高版本。

## 使用

打开已保存并连接的 SSH 项目、远程文件夹或配对 runtime 项目，点击右侧栏的资源图标。插件自动识别当前工作区对应的远程主机并开始采集，在面板可见时每 30 秒刷新。可手动刷新或重新检测。若 Orca 未提供可唯一匹配的工作区 ID，请从已保存的远程工作区候选中明确选择目标。无需输入 SSH 凭证或打开 SSH shell。

显示 CPU 实际利用率、内存和根文件系统用量、主要进程、网络累计收发量及采样速率。CPU 与网络使用约一秒的采样区间。若部分指标缺失，面板显示具体项目；可展开诊断查看失败阶段和错误码。

采集通过 Orca 在选定工作区创建专用后台终端执行固定只读 Linux 命令，随后关闭该终端。插件不会向用户已有终端发送命令，也不会自动采集本地工作区或其他主机。连接失败时请检查 Orca 的远程连接状态，再重新检测。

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
