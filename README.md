# DeepSeek-DHP

DeepSeek Harness（DSH）本地插件集合。每个插件都是独立、可单独安装的 DSH bundle，有自己的 README 和 `package.json`，源码位于 [`plugins/`](plugins/)。

## 插件目录

| 插件 | 版本 | 一句话说明 |
| --- | --- | --- |
| [dsh-md-edit](plugins/dsh-md-edit/README.md) | 1.1.0 | 在右侧边栏编辑 Markdown，还能把文件树条目拖进输入框变成 `@` 引用。 |
| [dsh-turn-stats](plugins/dsh-turn-stats/README.md) | 1.0.0 | 在每条助手回复下面显示本轮改了哪些文件、增删了多少行。 |
| [dsh-remote-repo-confirm](plugins/dsh-remote-repo-confirm/README.md) | 1.3.1 | 防止助手没经你同意就抢跑推送、合并或评论 GitHub/GitLab 等远程代码仓库。 |
| [dsh-tvkuai-upload](plugins/dsh-tvkuai-upload/README.md) | 1.3.1 | 发现当贝投影仪上的快传助手，把 APK 从局域网直接发送到投影仪。 |

每个插件的详细功能、用途和用法见各自目录下的 `README.md`。

## 安装到 DSH

在 DSH 的插件页面选择添加本地插件，选中 `plugins/<插件目录>`；也可以通过 `plugin_manager` 的 `install_bundle` 安装对应目录。

`dsh-tvkuai-upload` 和 `dsh-remote-repo-confirm` 声明了 `engines.dsh: ^0.4.0-rc.1`；`dsh-md-edit` 和 `dsh-turn-stats` 没有声明 `engines.dsh`，按 DSH 的兼容规则可在任意版本加载。

## 开发与测试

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

## 状态文件

`dsh-tvkuai-upload` 会在 DSH 主目录的 `storages/dsh-tvkuai-upload/known-receivers.json` 记住见过的投影仪主机名与最近地址；不会保存 APK 内容。该状态文件不进仓库。

## 许可证

[MIT](LICENSE) © 2026 Liuyiran
