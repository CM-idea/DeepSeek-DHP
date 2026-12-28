# DeepSeek-DHP

DeepSeek Harness（DSH）本地插件集合。每个插件都是独立、可单独安装的 DSH bundle，有自己的 README 和 `package.json`，源码位于 [`plugins/`](plugins/)。

## 插件目录

| 插件 | 版本 | 一句话说明 |
| --- | --- | --- |
| [dsh-md-edit](plugins/dsh-md-edit/README.md) | 1.1.0 | 在右侧边栏编辑 Markdown，还能把文件树条目拖进输入框变成 `@` 引用。 |
| [dsh-turn-stats](plugins/dsh-turn-stats/README.md) | 1.0.0 | 在每条助手回复下面显示本轮改了哪些文件、增删了多少行。 |
| [dsh-remote-repo-confirm](plugins/dsh-remote-repo-confirm/README.md) | 1.3.1 | 防止助手没经你同意就抢跑推送、合并或评论 GitHub/GitLab 等远程代码仓库。 |
| [dsh-tvkuai-upload](plugins/dsh-tvkuai-upload/README.md) | 1.3.1 | 发现当贝投影仪上的快传助手，把 APK 从局域网直接发送到投影仪。 |

## dsh-md-edit — Markdown 编辑 + 文件树拖拽

版本 1.1.0 · [完整说明](plugins/dsh-md-edit/README.md) · [细节文档](plugins/dsh-md-edit/docs/DETAIL.md)

**能干什么**

- 在右侧边栏直接预览和编辑 Markdown，提供预览、所见即所得编辑、源码三种模式，`Ctrl/Cmd+S` 写回同一个文件。
- 本地图片和内嵌 HTML 正常渲染；保存时只重写真正改过的块，未改动的源码保持原样。
- 把右侧文件树里的文件或文件夹行拖进消息输入框，松手后插入指向工作区相对路径的原生 `@` 引用（原 `dsh-tree-drag` 已并入）。
- 文件夹引用保留结尾斜杠；带空格的路径会自动用 `@"…"` 引用格式。

**有什么用**

- 在 DSH 里顺手改 README、文档或笔记，改完马上看到渲染效果，不用切到外部编辑器。
- 给助手引用工作区文件时直接拖进去，不用手敲路径或担心写错相对路径。
- 保存前可以先在预览和编辑模式里检查排版、图片和链接。

**怎么用**

1. 在右侧边栏打开一个 `.md` / `.markdown` 文件，选择「Markdown 编辑与文件树拖拽」。
2. 切到编辑模式直接改文字，`Ctrl/Cmd+S` 或点保存；保存时遇到文件被外部改动，可以重新载入或覆盖保存。
3. 在右侧文件树把文件或文件夹拖到聊天输入框，松手插入 `@` 引用。

**注意**：只编辑已存在的 `.md` / `.markdown` 文件，单文件上限 2 MiB 且必须是 UTF-8；代码块、图片结构需要切到代码模式修改。拖拽只接受当前会话工作区内的路径，草稿正在发送时不会插入。

## dsh-turn-stats — 本轮改动统计

版本 1.0.0 · [完整说明](plugins/dsh-turn-stats/README.md) · [细节文档](plugins/dsh-turn-stats/docs/DETAIL.zh.md)

**能干什么**

- 在每条已完成的助手回复下方操作行添加紧凑的统计标签，例如 `3 个文件 +21 −23`，显示本轮改动的文件数、新增行数和删除行数。
- 点击标签展开改动文件列表，每行显示该文件自己的 `+N −M`；点击文件行可以在右侧边栏打开，再点一次标签收起列表。
- 数字由客户端从本轮 `write`、`edit`、`apply_patch` 工具结果读取，Host 重启后仍然可用。

**有什么用**

- 一眼知道这轮回复改动范围有多大，是否和自己要求的一致，避免盲信“已修好”。
- 对大量删除、意外的额外文件改动更敏感，方便在提交前复查。
- 从汇总直接点到具体文件，省去翻工具日志或四处找改动。

**怎么用**：启用后自动生效，不需要配置。回复完成后看操作行的改动标签，点它展开文件列表，点文件在右侧边栏查看。

**注意**：只统计本轮 `write`、`edit`、`apply_patch` 工具结果里记录的改动；如果本轮没有记录到文件改动，就不显示标签。

## dsh-remote-repo-confirm — 远程代码仓库防抢跑确认

版本 1.3.1 · [完整说明](plugins/dsh-remote-repo-confirm/README.md)

**能干什么**

- 识别可能写入远程代码仓库的调用：`git push`、`gh` / `glab` 的合并、评论、发行版等写操作，以及发往 GitHub、GitLab、Gitee、Bitbucket、Codeberg 等代码托管主机的 HTTP 写请求。
- 你在当前会话里明确说过要推送、上传到远程仓库、合并 PR、发 release 或直接操作远程仓库时，直接放行。
- 没明确说时，用白话说明「要干什么、为什么要操作远程仓库、会有什么影响」并请你确认；确认一次后，本会话后续远程仓库写操作自动放行。
- 即使开启「完全权限 / Full access」也照样拦住首次确认；关闭守卫本身永远单独确认。

**有什么用**

- 防止助手只被叫去「看一下远程仓库的 BUG 并修复」就擅自推送、合并或发版——修 BUG 不等于允许推送。
- 已经明确授权时不会反复弹窗；同会话确认一次后也不再逐次打断。
- 普通网站/HTTP API 的写入、局域网发送到投影仪等不算远程仓库操作，不会误拦。

**怎么用**：启用即可。例子：会话里说「把修复推送到 origin」会被识别为推送授权直接放行；只说「看看这个 BUG 并修复」后助手尝试 `git push` 会先弹出确认。

**注意**：只认直接用户消息，模糊表述会退回人工确认；确认记忆只在当前 DSH 进程内，DSH 重启后同一会话会再确认一次；子智能体不能替用户点击确认。

## dsh-tvkuai-upload — 当贝投影仪快传

版本 1.3.1 · [完整说明](plugins/dsh-tvkuai-upload/README.md)

**能干什么**

- 在侧栏底部的「传投影仪」面板里自动发现局域网中正在运行的 **当贝投影仪** 上的 **快传助手** 接收端（端口 `1111`）。
- 选中 `.apk` 后由 DSH 宿主直接把文件发送到投影仪，不经过 tvkuai.com，也不上传到互联网。
- 记住投影仪主机名和最近地址，DHCP 换 IP 甚至换到同一路由器的另一个可达子网时，会用路由器 DNS 重新解析并找到它。
- 显示发送进度、支持取消；投影仪返回成功后才显示「发送成功」。

**有什么用**

- 把 APK 从电脑直接装到当贝投影仪上，不用 U 盘来回拷，也不用先上传到网盘或公网服务。
- 投影仪换了 IP 后不需要手动查地址，面板会自动重新发现。
- 文件只在本机和局域网内的投影仪之间传输；只支持 APK，单文件最大 6114 MiB。

**怎么用**：点左下角「传投影仪」→ 等看到投影仪在线 → 点「选择 APK 文件」→ 等「发送成功」→ 按需在当贝投影仪上确认安装。

**注意**：当贝投影仪必须开机并停留在快传助手的接收页面；待机、切到别的应用或关闭接收服务会显示离线。发送完成后投影仪可能离开接收页面，再次发送前需要回到快传助手页面；跨子网发现依赖网关路由和路由器 DNS。

## 安装到 DSH

在 DSH 的插件页面选择添加本地插件，选中 `plugins/<插件目录>`；也可以通过 `plugin_manager` 的 `install_bundle` 安装对应目录。

`dsh-tvkuai-upload` 和 `dsh-remote-repo-confirm` 声明了 `engines.dsh: ^0.4.0-rc.1`；`dsh-md-edit` 和 `dsh-turn-stats` 没有声明 `engines.dsh`，按 DSH 的兼容规则可在任意版本加载。

## 开发与测试

每个插件目录自带测试，使用 Node.js 内置测试运行器：

```powershell
cd F:\Chengme\DeepSeek-DHP\plugins\dsh-md-edit
node test/bundle.mjs
node test/render.mjs
node test/editor.mjs
node test/real-readme.mjs

cd F:\Chengme\DeepSeek-DHP\plugins\dsh-remote-repo-confirm
node --test

cd F:\Chengme\DeepSeek-DHP\plugins\dsh-tvkuai-upload
node --test
```

插件清单见各目录的 `package.json`，每个插件的详细用法见自己的 `README.md`（`dsh-md-edit` 和 `dsh-turn-stats` 还有 `docs/` 下的细节文档）。

## 状态文件

`dsh-tvkuai-upload` 会在 DSH 主目录的 `storages/dsh-tvkuai-upload/known-receivers.json` 记住见过的投影仪主机名与最近地址，用于 DHCP 换地址后的重新发现；不会保存 APK 内容。该状态文件不进仓库。

## 许可证

[MIT](LICENSE) © 2026 Liuyiran
