# 日报助手（Chrome 扩展）

根据 **GitLab（含自托管）/ GitHub / Gitee** 仓库的提交记录，自动生成一份中文工作日报。

不用再翻 git log 凑日报：填好仓库地址，选个时间范围，点一下就能拿到按功能模块组织好的 Markdown 日报。

## 功能特性

- 🌍 **多平台**：GitHub / Gitee / GitLab（含自托管部署），按仓库地址域名自动识别，可混合填写
- 🔧 **兼容各版本 GitLab**：API 优先 `/api/v4`，自动回退 `/api/v3`，适配新旧部署
- 🗂 支持多个仓库（每行一个），支持 `https://` 和 `git@host:path` 两种格式，多级群组路径（`group/sub/project`）也可识别
- 🌿 **全分支统计**：GitLab 平台默认扫描最近活跃的分支（最多 8 个），开发提交在 `dev`/`feature` 分支也不会漏；也可手动指定分支
- 🔀 **合并提交展开**：把 `Merge` 提交还原为它实际带入的开发明细，功能分支已删除也能追溯
- 👤 支持按提交作者过滤（GitHub/Gitee 走服务端；GitLab 按姓名或邮箱本地模糊匹配）
- 📅 时间范围：今天 / 昨天 / 最近 3 天 / 本周 / 自定义起止日期
- 🤖 **AI 智能总结**：把提交记录归纳为按功能模块组织的日报（融入 STAR 精神叙述，而非机械分节）；**服务商与模型可自行指定**，只要接口兼容 `/v1/messages` 即可换用任意更强的模型
- 📝 **本地模板**：无需任何 AI Key，按约定式提交前缀（feat/fix/refactor/docs/test/chore）归类生成
- 🪟 **三种使用形态**：网页内悬浮面板（可拖拽、记忆位置）、独立页签、扩展弹窗
- 📋 一键复制 Markdown，配置与上次结果自动保存在浏览器本地

## 安装步骤

1. 克隆或下载本仓库
   ```bash
   git clone https://github.com/Kelly-kml/day-reports.git
   ```
2. 打开 Chrome，访问 `chrome://extensions/`
3. 打开右上角「开发者模式」
4. 点击「加载已解压的扩展程序」，选择本仓库目录
5. 点击工具栏中的「日报助手」图标，当前网页右下角会出现悬浮面板

## 使用方法

1. 填写仓库地址（每行一个），例如：

   ```
   https://gitlab.example.com/your-group/your-project
   https://github.com/owner/repo
   https://gitee.com/owner/repo
   ```

2. 认证方式（公开仓库**无需填写任何令牌**）：

   | 平台 | 默认认证方式 | 令牌获取方式 |
   |---|---|---|
   | GitLab（含自托管） | **复用浏览器中已登录的会话**（Cookie）；部分部署的 API 不接受 Cookie，此时需要令牌 | 站点内「个人设置 → 访问令牌」，勾选 `api` 权限 |
   | GitHub | 公开仓库免认证 | [github.com/settings/tokens](https://github.com/settings/tokens)，私有仓库需 `Contents: Read` |
   | Gitee | 公开仓库免认证 | Gitee「设置 → 私人令牌」，勾选 `projects` |

3. 可选填「提交作者」（只统计自己的提交）和「分支」（留空则自动扫描活跃分支）
4. 选择时间范围和总结模式：
   - **AI 智能总结**：把提交记录交给大模型归纳，效果最好。**服务商和模型都由你自己指定**——三个输入框分别对应 Key、API 地址、模型名：
     - Anthropic 官方：Key 在 [platform.claude.com](https://platform.claude.com/) 获取（`sk-ant-` 开头），「API 地址」留空，「模型名」留空即用 `claude-opus-4-8`
     - 任意兼容网关 / 自选服务商：填入该服务商的 Key、API 地址（只要兼容 `/v1/messages` 接口即可）和模型名。想用更强的模型直接改「模型名」这一项就行
   - **本地模板**：无需任何 Key，按提交前缀规则化生成，数据不出浏览器
5. 点击「生成日报」。**首次访问自托管 GitLab 等自定义域名时，Chrome 会弹出授权请求，点击「允许」即可**
6. 完成后点「复制」，粘贴到你的日报工具中

连不上自托管 GitLab 时，点「检查 GitLab 连接」——它会逐步排查域名权限、登录态、API 认证、真实拉取，并告诉你卡在哪一步。

## 输出示例

```markdown
# 工作日报（今天）

## 1. 商品列表页开发
为支撑运营侧的商品管理需求，完成列表页从零搭建：接入分页查询接口，
实现按类目和上架状态的组合筛选，并补充了空态与加载态。联调中发现
分页参数在切换筛选条件后未重置，已修复。功能已提测。

## 2. 登录态失效的静默续期
线上反馈用户操作中途被踢出登录。定位为 token 到期后未触发续期，
在请求拦截器中加入 401 静默重试机制，重试期间挂起并串行化并发请求，
避免重复刷新。修复后该类反馈归零。

## 本期成果小结
- 完成功能 2 项、修复问题 3 个，共提交 11 次

## 明日计划
- （待补充）
```

## 隐私与安全说明

- 各平台令牌和 API Key **仅保存在浏览器本地**（`chrome.storage.local`），不会上传到任何第三方服务器
- 免令牌模式只是在请求时附带浏览器已有的会话 Cookie（`credentials: include`），扩展不读取、不存储 Cookie 本身
- 自定义域名的访问权限采用**运行时按需授权**：manifest 只固定授权 `api.github.com`、`gitee.com`、`api.anthropic.com`，访问其他域名时由你手动确认
- ⚠️ **AI 模式会把提交信息（提交说明、作者、仓库名）发送到你配置的 API 服务商**用于生成总结。数据流向完全由你决定：AI 服务商与模型都可自行指定（见「使用方法」第 4 步），也可选**本地模板模式**，提交信息不出浏览器

## 文件结构

```
day-reports/
├── manifest.json    # 扩展配置（Manifest V3）
├── background.js    # Service Worker：点击图标注入悬浮面板
├── content.js       # 内容脚本：Shadow DOM 悬浮面板（可拖拽、记忆位置）
├── popup.html       # 主界面
├── popup.css        # 样式
├── popup.js         # 核心逻辑：平台识别 + 拉取提交 + 日报生成
├── icons/           # 扩展图标（含 generate_icons.py，可重新生成）
└── README.md
```

## 已知限制

- 单个分支单次最多拉取 100 条提交；GitLab 回退分页模式最多翻 3 页
- GitLab 平台未指定分支时，最多扫描最近活跃的 8 个分支
- 单次最多展开 10 个合并提交的详细内容
- GitLab 提交接口不支持服务端按作者过滤，作者过滤在本地完成（姓名/邮箱模糊匹配）
- GitHub 未配置 Token 时受匿名 API 限流（60 次/小时）约束，共用出口 IP 的网络下容易触顶
- 裸 `owner/repo` 格式默认按 GitHub 处理；自托管 GitLab 仓库请填写完整 URL
- 访问自托管 GitLab 需要浏览器所在网络能直接连通该域名

## License

MIT © 2026 [Kelly-kml](https://github.com/Kelly-kml)
