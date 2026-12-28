# DeepSeek-DHP

DeepSeek Harness（DSH）本地插件集合。每个插件都是独立、可单独安装的 DSH bundle，源码位于 [`plugins/`](plugins/)。

## 插件

| 插件 | 版本 | 功能 |
| --- | --- | --- |
| [dsh-md-edit](plugins/dsh-md-edit/) | 1.1.0 | 在右侧边栏文档预览里渲染和编辑 Markdown（本地图片、内嵌 HTML、宿主主题）；同时支持把右侧文件树里的文件或文件夹拖进消息输入框，插入对应的 `@` 引用。原 `dsh-tree-drag` 已合并到这里。 |
| [dsh-turn-stats](plugins/dsh-turn-stats/) | 1.0.0 | 在已完成的助手回复操作行显示本轮改动文件数、增删行数，并可展开文件列表。 |
| [dsh-remote-repo-confirm](plugins/dsh-remote-repo-confirm/) | 1.3.1 | 防抢跑：只针对 GitHub/GitLab 等远程代码仓库写操作。用户明确授权或本会话确认一次后放行，否则用白话说明并弹出确认。 |
| [dsh-tvkuai-upload](plugins/dsh-tvkuai-upload/) | 1.3.1 | 发现局域网里正在运行的当贝投影仪快传助手接收端，把 APK 从 DSH 宿主直接发送到当贝投影仪；支持记住主机名、DHCP 换 IP 后重新解析。 |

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

插件清单见各目录的 `package.json`，说明文档见各自的 `README.md`（部分较早的插件将详情放在 `docs/`）。

## 状态文件

`dsh-tvkuai-upload` 会在 DSH 主目录的 `storages/dsh-tvkuai-upload/known-receivers.json` 记住见过的投影仪主机名与最近地址，用于 DHCP 换地址后的重新发现；不会保存 APK 内容。该状态文件不进仓库。

## 许可证

[MIT](LICENSE) © 2026 Liuyiran
