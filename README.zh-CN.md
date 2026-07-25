<p align="center">
  <a href="./README.md">English</a> · <strong>简体中文</strong>
</p>

<h1 align="center">
  <img src="./assets/readme/hero.zh-CN.svg" width="100%" alt="FlowForge 将一句需求转化为经过校验、可运行的浏览器应用">
</h1>

<p align="center">
  <a href="https://github.com/Totoro-qaq/flowforge/actions/workflows/ci.yml"><img src="https://github.com/Totoro-qaq/flowforge/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI 状态"></a>
  <a href="https://github.com/Totoro-qaq/flowforge/actions/workflows/codeql.yml"><img src="https://github.com/Totoro-qaq/flowforge/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL 状态"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/Totoro-qaq/flowforge" alt="MIT 许可证"></a>
</p>

<p align="center">
  <a href="https://flowforge-fawn-ten.vercel.app"><strong>🚀 在线体验 FlowForge</strong></a>
</p>

> [!NOTE]
> 在线版本托管于 Vercel。受网络环境影响，中国大陆部分网络可能无法稳定访问
> `*.vercel.app`。若页面无法加载，可查看下方产品截图，或按照「无需 API Key
> 的本地运行」在本地体验完整流程。

FlowForge 将自然语言产品需求转化为可审阅的计划和本地优先的 CRUD
应用。模型只生成类型明确的 `ProductPlan` 与 `AppSpec` 数据；可信编译器、
产物校验器和沙箱握手负责创建并放行真正可执行的结果。

## 看看 FlowForge 如何工作

<p align="center">
  <img src="./assets/readme/studio-preview.jpg" width="100%" alt="FlowForge Studio 同时展示构建流水线、校验器、生成的报名应用和版本控制">
</p>

> 截图使用 Fixture 模式。流水线、编译器、校验器、沙箱握手、生成运行时和
> 持久化均为实际产品逻辑；只有模型响应来自经过审查的固定数据。

<p align="center">
  <img src="./assets/readme/dashboard.jpg" width="100%" alt="FlowForge Dashboard 展示需求输入、主题选择和内置示例">
</p>

输入需求、审阅产品计划、构建版本并直接使用生成的应用。配置真实 AI
Provider 后，还可以继续通过自然语言生成新版本。

## 你会得到什么

- **构建前的人工检查点。** 在开始构建前审阅和修改标题、目标用户、字段、
  功能、假设与主题。
- **受约束的生成。** AI 只输出结构化计划和 AppSpec；FlowForge
  不执行模型生成的任意代码。
- **真正可操作的数据应用。** 围绕一个核心实体提供新增、编辑、删除、搜索、
  可选筛选和统计。
- **失败安全的版本。** 成功构建会保存为不可变版本；失败不会替换当前可用版本。
- **可检查的运行过程。** 桌面、平板和手机预览与源码、构建事件、产物检查和
  Runtime 诊断并列展示。
- **本地持久化和导出。** 项目、版本与记录保存在 IndexedDB；当前版本还能重新
  编译为独立 HTML，并使用一套全新的 `localStorage` 数据。

## 工作原理

<p align="center">
  <img src="./assets/readme/workflow.zh-CN.svg" width="100%" alt="FlowForge 从需求、计划审阅到可信编译、校验、沙箱预览和不可变版本的工作流">
</p>

信任边界是刻意设计的：模型负责提出结构化数据；确定性程序负责 HTML、CSS、
CRUD Runtime、内容安全策略、产物检查和预览准入。

## 无需 API Key 的本地运行

要求 Node.js 22 或更高版本。

```bash
git clone https://github.com/Totoro-qaq/flowforge.git
cd flowforge
npm ci
cp .env.example .env.local
```

在 `.env.local` 中设置：

```dotenv
AI_FIXTURE_MODE=true
RATE_LIMIT_BACKEND=memory
```

然后启动：

```bash
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)，点击三张内置示例卡中的
任意一张，保持计划语义不变并确认构建。该路径允许修改主题。

Fixture 模式有意保持严格：

- 仅接受内置示例卡填入的完整 Prompt；
- 修改字段、功能等计划语义后将无法匹配 Fixture；
- 不支持自然语言修订；
- 生产环境会拒绝 Fixture 与内存限流。

## 接入真实 AI Provider

FlowForge 调用 OpenAI-compatible Chat Completions 接口，并要求模型支持
JSON Object 响应。

```dotenv
AI_API_KEY=仅服务端使用的密钥
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=支持-json-object-的模型
AI_THINKING_MODE=auto
AI_FIXTURE_MODE=false
```

`AI_BASE_URL` 可省略，默认使用 `https://api.openai.com/v1`。不要给密钥添加
`NEXT_PUBLIC_` 前缀，也不要提交 `.env.local`。

使用智谱 GLM-5.2 时配置：

```dotenv
AI_BASE_URL=https://open.bigmodel.cn/api/paas/v4
AI_MODEL=glm-5.2
AI_THINKING_MODE=auto
```

`AI_THINKING_MODE` 支持 `auto`、`disabled` 和 `enabled`。默认的 `auto`
会针对智谱端点上的 GLM-5 关闭 Thinking，以提高结构化生成稳定性；需要深度推理
时可显式设为 `enabled`。其他 OpenAI-compatible Provider 不会收到该专用参数。
单次 Provider 请求最多等待 45 秒，Agent Route 的 Vercel Function 时长为 60 秒。

CI 与 Fixture 测试不会验证真实模型。公开部署前，请使用最终选择的 Provider
和模型完整跑一次需求、构建、CRUD 和自然语言修订流程。

## 验证仓库

```bash
npm run lint
npm test
npm run build
```

自动化测试覆盖领域 Schema、已审查 Fixture、受约束修订规则、编译、产物校验、
持久化查询、Runtime 消息和 standalone HTML 导出。

## 部署到 Vercel

不需要自行购买服务器。在 [Vercel New Project](https://vercel.com/new)
中导入这个公开仓库，然后配置以下 Production 环境变量：

```dotenv
AI_API_KEY=...
AI_BASE_URL=...
AI_MODEL=...
AI_THINKING_MODE=auto
AI_FIXTURE_MODE=false

APP_ORIGIN=https://your-project.vercel.app
SESSION_SIGNING_SECRET=<openssl-rand-hex-32-的输出>

RATE_LIMIT_BACKEND=redis
RATE_LIMIT_STORE_URL=Upstash-compatible-REST-URL
RATE_LIMIT_STORE_TOKEN=...
RATE_LIMIT_MAX=5
RATE_LIMIT_WINDOW_SECONDS=600
```

可在本地运行 `openssl rand -hex 32` 生成签名密钥。Vercel 分配生产域名后，
将 `APP_ORIGIN` 改为完整且一致的 Origin，然后重新部署。生产环境必须使用
Redis 限流，因为 Serverless 实例无法共享内存计数器。

仓库根目录的 `vercel.json` 已将构建命令固定为
`npm run validate:production-env && npm run build`。缺少或错误的生产环境变量
会让部署在编译前失败，避免出现前端可访问但生成接口不可用的假绿部署。Preview
部署同样执行该校验。用于本次公开评测时请以 Production 为准；若启用 Preview，
其 `APP_ORIGIN` 必须匹配该分支的 Preview 域名，否则生成接口会按设计拒绝请求。

部署完成后：

1. 访问 `/api/health` 确认应用可访问。它只是存活检查，不会验证 AI、Redis
   或生产环境变量。
2. 使用无痕窗口完整走一次真实 Provider 构建和 CRUD 流程。
3. 发起一次自然语言修订，确认成功保存新版本且原有记录仍然可用；这是本项目的
   主要延展能力。

## 数据与安全边界

- Builder 项目、版本、构建事件和应用记录保存在当前浏览器 IndexedDB 中；
  没有账号或跨设备同步。
- 清除站点数据会删除本地项目和记录。
- 预览应用运行在 opaque-origin iframe sandbox 中；Runtime 消息同时检查当前
  iframe source 与一次性 nonce。
- CSP 和静态校验会拒绝外部脚本、默认网络访问、嵌套 iframe、导航和动态代码。
- 失败的构建不会覆盖最后成功版本。
- 导出的 HTML 使用独立且为空的本地数据空间，不会复制 Builder 中的已有记录。

## 当前边界

- 只生成单页、单核心实体、2–6 个字段的表格型应用。
- 字段类型包括 text、number、date、boolean 和 select。
- 每个项目最多保存 20 个版本和 200 条应用记录。
- 不支持任意代码、第三方依赖、Connector、多页面、多人协作、云数据库、分享，
  也不提供生成应用的一键公网发布。
- 删除字段或修改已有字段类型的破坏性修订会被拒绝，以保护现有记录。
- Builder 界面目前以中文为主。

## 技术栈

Next.js 16 · React 19 · TypeScript · Zod · Vitest · IndexedDB

## 许可证

FlowForge 使用 [MIT License](./LICENSE)。
