# LibreTV → TVBox 自动转换器（Node.js）

使用 GitHub Actions 每天拉取 LibreTV 数据源订阅 JSON，将点播 API 与直播播放列表整理为一个 TVBox 风格配置，并在校验通过后提交生成文件。

> 仅对你有权使用的源进行转换。该工具只处理配置数据，不托管媒体、不破解访问限制，也不会自动生成 Spider/JAR/DRPY 适配器。

## 输出文件

| 文件 | 用途 |
|---|---|
| `dist/tvbox.json` | TVBox 主配置，包含 `sites`、`lives`、`parses`、`flags` 等字段 |
| `dist/report.json` | 转换时间、输入/输出数量、警告与兼容性限制 |
| `dist/live-sources.json` | 规范化后的直播源列表，便于其他程序复用 |

## 自动更新

- 每天 UTC 02:17（中国标准时间 10:17）运行。
- 可在仓库的 **Actions → Update TVBox Config → Run workflow** 手动触发。
- 转换、校验失败时工作流失败，不会提交新生成文件。
- 使用 GitHub 自带的 `GITHUB_TOKEN`，无需配置额外密钥。
- `main` 分支需允许 Actions 写入仓库内容：Settings → Actions → General → Workflow permissions → **Read and write permissions**。

GitHub 的定时任务可能延迟执行；它不是精确计时服务。

## 快速开始

1. 在 GitHub 新建一个空仓库。
2. 将本项目所有文件上传并推送到默认分支（建议 `main`）。
3. 在仓库 Settings 中启用 Actions，并设置上述写入权限。
4. 打开 Actions，运行一次 **Update TVBox Config**。
5. 检查 `dist/tvbox.json` 和 `dist/report.json`。

生成文件可使用以下订阅地址形式（把 `OWNER` 和 `REPO` 替换成自己的仓库名）：

```text
https://raw.githubusercontent.com/OWNER/REPO/main/dist/tvbox.json
```

如果访问 raw 较慢，也可尝试：

```text
https://cdn.jsdelivr.net/gh/OWNER/REPO@main/dist/tvbox.json
```

jsDelivr 有缓存，更新可能不会立即显示。

## 本地运行

要求 Node.js 20 或更新版本，不需要安装第三方依赖。

```bash
npm run check
npm run convert
```

本地转换使用固定的测试数据：

```bash
npm run convert:local
```

也可以指定输入文件、上游 URL 和输出目录：

```bash
node scripts/convert.mjs --input test/fixture.json --out dist-test
node scripts/convert.mjs --url "https://example.org/sources.json" --out dist-test
```

可用环境变量：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `SOURCE_URL` | 上游 jsDelivr 地址 | 上游 JSON 地址 |
| `FETCH_TIMEOUT_MS` | `20000` | 下载超时毫秒数 |
| `MIN_VOD_SOURCES` | `1` | 低于该数量时拒绝输出 |
| `MIN_LIVE_SOURCES` | `1` | 低于该数量时拒绝输出 |

## 转换规则

### 点播源

上游 `sources[]` 的每项应包含 `name` 和 HTTP(S) `url`。每个源转换为：

```json
{
  "key": "cms-example-cms-12345678",
  "name": "Example CMS",
  "type": 1,
  "api": "https://example.com/api.php/provide/vod",
  "searchable": 1,
  "quickSearch": 1,
  "filterable": 1,
  "changeable": 1
}
```

`key` 由名称和 URL 的哈希稳定生成。源 URL 不重复；无效条目会导致整个任务失败，避免静默生成不完整配置。

### 直播源

上游 `liveSources[]` 每项映射为 `lives[]` 中的 `{ "name": "...", "type": 0, "url": "..." }`。URL 保持原样，不会把 M3U/TXT 内容下载后转存，也不会将其转换成另一个直播清单格式。

## 兼容性说明

- `type: 1` 是常见 TVBox CMS JSON 站点类型；各 TVBox 分支对字段的支持可能略有差异。
- 点播源是否可用，取决于上游是否实际提供兼容的 CMS API。
- 直播源 URL 可能指向 M3U 或 TXT 清单。目标客户端对清单格式、网络协议和编码的支持会影响播放。
- 本工具不会把 LibreTV 的普通源 URL“变成”CSP/Spider 源，也不会自动产生 `jar`、DRPY 脚本或解析器。
- `parses` 默认为空；若某个客户端要求自定义解析器，请仅添加你有权使用且可信的配置。
- `flags` 是常见播放器站点识别关键字列表，不代表所有解析规则都适用于你的客户端。
- 校验通过只代表结构有效，不代表每个第三方服务在线、合法授权状态已核实或一定能播放。

## 故障排查

- **Actions 没有运行**：确认仓库已启用 Actions；定时任务通常只在默认分支执行。
- **提交被拒绝**：检查 Workflow permissions 是否为 Read and write。
- **上游 JSON 结构变化**：查看 Actions 日志；更新 `validateSourceDocument()` 中的校验规则前先检查上游结构。
- **不想覆盖旧文件**：本程序会先验证所有输入，再写临时文件并重命名；上游请求或结构校验失败时不会进入生成步骤。
- **源数量异常减少**：提高 `MIN_VOD_SOURCES` / `MIN_LIVE_SOURCES`，设置为你能接受的下限。

## 项目结构

```text
.
├── .github/workflows/update.yml
├── scripts/convert.mjs
├── test/fixture.json
│   └── upstream-snapshot.json  # 初始上游快照，用于离线复现
├── dist/
│   ├── tvbox.json
│   ├── report.json
│   └── live-sources.json
├── package.json
└── README.md
```

## 许可与来源

本项目代码可按你自己的需要使用和修改。上游数据的再分发许可与源服务条款应分别确认；上游源地址的所有权及授权不因转换而改变。
