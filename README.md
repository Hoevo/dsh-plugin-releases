# Hoevo DSH 插件公开目录

使用原版 DeepSeek Harness `0.2.3-alpha.4` 和 pnpm。运行 `dsh web`，打开 **插件 → 实验性插件 → 自定义插件索引**，再到 **发现 → 添加索引源** 填入以下 HTTPS 地址。

```text
https://raw.githubusercontent.com/Hoevo/dsh-plugin-releases/main/index.json
```

选择 **QR 巡检** 或 **畅苑数据同步**，点击安装并启用。目录和安装包均可匿名读取。后续发版时，在同一个目录刷新并点击 **更新**。从公司私有目录切换到公开目录时，DSH 需要从公开目录重新安装插件，因为两个来源的 Git 仓库地址不同。

## 接入业务环境

安装权限和数据权限分别配置。QR 巡检使用 DSH 宿主的 `DSH_PLUGIN_QRCODE_SOCKET` 连接经企微授权的 QR broker。畅苑可直接使用 `pdftotext` 解析本地电费 PDF。读取工作邮箱需要宿主上的 `agently-cli` 授权。上传公建电费需要 `SMAPI_TOKEN` 和宿主配置中的接口与项目对照。

公司管理员可单独提供畅苑的宿主配置文件。用 `CHANGYUAN_SYNC_CONFIG` 指向该 JSON 文件并重启 DSH。工作邮箱在插件页配置，飞书凭据继续存放在宿主的私有凭据文件中。

| 配置键 | 用途 |
|---|---|
| `smapiOrigin` | 允许上传公建电费的 HTTPS 源 |
| `accountProjects` | 缴费户号到 `{projectId, projectName}` 的对照 |
| `blockedProjectIds` | 禁止上传公建电费的项目 ID 列表，数字和等值字符串视为同一项目 |
| `chanjet.accountingPage` | `cloud2.chanjet.com` 上的好会计账套首页 |
| `chanjet.expenseQuery` | 帐套要求的报销单查询参数 |
| `chanjet.feishu` | `sshHost`、`base`、`applyTable`、`expenseTable` 以及 `applyCredentialsFile`、`expenseCredentialsFile` 两个私有凭据文件路径 |

好会计检查和报销单导出使用 macOS 上的 Google Chrome、`agent-browser` 和带 `openpyxl` 的 Python。先在独立 Chrome profile 正常登录好会计，再用同一个 profile 启动无头检查。默认 profile 为 `~/.dsh/chanjet-browser`，也可设置 `CHANJET_BROWSER_PROFILE`。写入飞书需要公司业务权限和宿主 SSH 配置，申请单导出还依赖 Kimi WebBridge。

```sh
agent-browser --session hoevo-chanjet-login --profile "$HOME/.dsh/chanjet-browser" \
  --executable-path '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
  --headed open https://cloud2.chanjet.com/
# 在浏览器正常登录后关闭该会话，再运行插件的检查连接
agent-browser --session hoevo-chanjet-login close
```

## 发布新版本

更新包版本并提交公开包目录。再将 `index.json` 中的新版本指向该提交，保留对应包路径和历史版本，更新 `dist-tags.latest`。公开目录只接受可公开分发的代码、文档和安装元数据。租户配置、项目映射、账单和凭据保存在公司内部。
