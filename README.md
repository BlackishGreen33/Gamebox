<div align="center">
  <img src="./public/logo.svg" width="56" height="56" alt="" />
  <h1>Gamebox</h1>
  <p>聊出一个能在浏览器里试玩的 3D 游戏。</p>
  <p><a href="#本地启动">本地启动</a> · <a href="#环境变量">配置服务</a> · <a href="#开发与测试">运行测试</a></p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-24.x-339933?logo=node.js&logoColor=white" alt="Node.js 24.x" />
    <img src="https://img.shields.io/badge/pnpm-12.6.0-F69220?logo=pnpm&logoColor=white" alt="pnpm 12.6.0" />
    <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  </p>
</div>

## 目录

- [为什么做 Gamebox](#为什么做-gamebox)
- [功能](#功能)
- [界面设计规范](./DESIGN.md)
- [技术栈](#技术栈)
- [本地启动](#本地启动)
- [环境变量](#环境变量)
- [Agent 与记忆](#agent-与记忆)
- [预览 API](#预览-api)
- [开发与测试](#开发与测试)
- [部署](#部署)
- [项目结构](#项目结构)

## 为什么做 Gamebox

有个学生想做一款游戏。夜里，一只飞蛾要穿过满是路灯的城市回家。她知道想做出什么感觉，但得亲手玩一遍，才知道沿着灯光找路好不好玩。

在 Gamebox 里，Agent 会问清那些影响玩法的决定，把想法做成可以试玩的版本。试玩后，她说「保留慢慢滑翔的手感，让最亮的灯变成陷阱」。Agent 会读当前的游戏文件，把已有的关卡改给她继续试。

我们希望有游戏点子的人都能尽早玩到自己的作品。网页承载对话和试玩。两次试玩之间，Agent 负责读代码、修改规则和更新游戏。

## 功能

| 功能         | 说明                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| 澄清玩法     | 碰到会影响游戏的设计选择时，Agent 一次只问一个问题。                                   |
| 制作游戏     | Agent 需要读取或修改游戏文件时，才创建独立的 Daytona 沙箱。                           |
| 3D 资产      | 上传 Blender 导出的 GLB 或 glTF，也可让 Agent 用 Blender 生成低多边形模型，或直接用 Three.js 搭建场景。 |
| 浏览器试玩   | 桌面端可收起或拖动游戏预览，手机端可在聊天与预览之间切换。                               |
| 迭代修改     | Agent 读取已有文件，再按新要求修改。                                                   |
| 对话记录     | 侧栏按标题搜索对话（`Cmd/Ctrl+K`）。支持复制消息和代码、重用提示词、导出 Markdown。      |
| 工作区和额度 | 游戏与可选的模型额度按当前 Clerk 组织管理。                                            |
| 设置         | 从侧栏进入设置，管理语言、主题、默认对话模式、账号和组织。                               |

## 技术栈

| 层级            | 技术                                                           |
| --------------- | -------------------------------------------------------------- |
| 运行环境        | Node.js 24.x、pnpm 12.6.0                                      |
| Web             | Next.js 16 App Router、Turbopack、React Compiler、TypeScript   |
| 界面            | Tailwind CSS v4、shadcn/ui                                     |
| 预览 API 和请求 | Hono 路由、Zod 校验、Fetch API、TanStack Query                 |
| 客户端偏好      | Jotai、next-themes                                            |
| Agent 和试玩    | Trigger.dev、AI SDK、兼容 OpenAI 的模型服务、Daytona、three.js |
| 数据和身份      | Neon Postgres、Drizzle ORM、Clerk Organizations                |
| 监控和测试      | Sentry、Vitest、Playwright                                     |

TypeScript 6 和 ESLint 9 与当前 Next.js 的 lint 插件配套使用。Node.js 类型声明与 24.x 运行时一致。

## 本地启动

首次配置时，在项目目录用 Node.js 24.x 和 pnpm 12.6.0 安装依赖并创建本地配置。

```bash
pnpm install --frozen-lockfile
test -f .env.local || cp .env.example .env.local
```

填好[环境变量](#环境变量)。两条 Neon 连接串使用同一个开发分支，并在 Clerk 应用里打开 Organizations。然后将 [Drizzle 表结构](./src/libs/db/schema.ts)应用到开发库，登录 Trigger.dev CLI。

```bash
pnpm db:push
pnpm exec trigger login
```

配置完成后，每次开发只需一条命令。

```bash
pnpm dev:all
```

这条命令同时启动 Next.js 和 Trigger.dev 开发 Worker。按 `Ctrl+C` 可一起停止。打开 [本地 Gamebox](http://localhost:3000)，登录后进入设置，选择或创建一个组织，再开始对话。

## 环境变量

Web 应用和开发 Worker 都读取 `.env.local`。[.env.example](./.env.example) 列出了变量和登录、注册路由。

| 服务        | 变量                                                    | 获取方式                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clerk       | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`、`CLERK_SECRET_KEY` | 在 Clerk 应用的 **API keys** 页面复制两把密钥，并在同一个应用启用 **Organizations**。[API 密钥](https://clerk.com/docs/nextjs/getting-started/quickstart) · [组织功能](https://clerk.com/docs/nextjs/guides/organizations/getting-started)        |
| Neon        | `DATABASE_URL`、`DATABASE_URL_UNPOOLED`                 | 打开项目的 **Connect** 窗口。带连接池的连接串用于 Web 和 Worker，关闭连接池后复制直连串给 `pnpm db:push`。[连接指南](https://neon.com/docs/connect/connect-from-any-app)                                                                          |
| Trigger.dev | `TRIGGER_PROJECT_REF`、`TRIGGER_SECRET_KEY`             | 在项目设置中复制 `proj_…`，在 **Development** 环境获取服务端 API Key。密钥需要能触发 `game-chat`、管理该任务的会话并取消运行。[配置指南](https://trigger.dev/docs/manual-setup) · [密钥权限](https://trigger.dev/changelog/api-key-custom-access) |
| Daytona     | `DAYTONA_API_KEY`                                       | 在有权使用 v0 沙箱的 Daytona 组织下创建 API Key。Gamebox 用它创建、启动和删除沙箱，并签发试玩链接。[API 密钥](https://www.daytona.io/docs/en/api-keys/) · [SDK 文档](https://www.daytona.io/docs/en/typescript-sdk/)                              |
| 模型服务    | `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`     | 从服务商获取 API 地址、密钥和准确的模型 ID。模型需要通过 Chat Completions 支持流式输出和工具调用。[兼容服务配置](https://ai-sdk.dev/providers/openai-compatible-providers)                                                                        |

`OPENAI_BASE_URL` 填 API 前缀，例如 `https://api.openai.com/v1`。Gamebox 会拼接 `/chat/completions`。游戏 Agent 和自动生成标题都使用 `OPENAI_MODEL`。更新模型配置后，重启 Web 和开发 Worker。

要启用 Blender 工具，可以用仓库的 Dockerfile 创建 Daytona 容器快照。

```bash
daytona-v0 snapshot create gamebox-blender --sandbox-class container --cpu 2 --memory 4 --disk 8 --dockerfile docker/daytona-blender/Dockerfile
```

快照启用后，在 Web 和 Worker 设置 `DAYTONA_BLENDER_SNAPSHOT=gamebox-blender`。新沙箱会使用这个快照，已有沙箱需要能运行 `blender` 才能使用工具。[Daytona 快照文档](https://www.daytona.io/docs/en/snapshots/)

Sentry 是可选服务。在 Sentry 项目的 **Client Keys (DSN)** 页面获取 DSN，填入 `NEXT_PUBLIC_SENTRY_DSN` 和 `SENTRY_DSN`。前者用于浏览器，后者用于服务端和 Worker。本地可将 `NEXT_PUBLIC_SENTRY_ENVIRONMENT` 和 `SENTRY_ENVIRONMENT` 设为 `development`。构建或部署时若要上传 source maps，再配置 `SENTRY_ORG`、`SENTRY_PROJECT` 和 `SENTRY_AUTH_TOKEN`。[Sentry 配置指南](https://docs.sentry.io/platforms/javascript/guides/nextjs/sourcemaps/)

模型费用由所配置的服务商结算。如需在 Gamebox 内按用量扣减额度，在 Web 和 Worker 都填写 `MODEL_INPUT_USD_PER_MILLION`、`MODEL_OUTPUT_USD_PER_MILLION`，两项至少有一项大于零。输入费率覆盖服务商统计的全部输入 token，含缓存命中。每个组织有 1 美元初始额度。开通付费额度需要配置 Clerk 组织计费方案，账本每个付费月增加 10 美元额度。

## Agent 与记忆

Gamebox 在 [Worker](./src/trigger/chat.ts) 和[游戏模块](./src/libs/games/)中定义 Agent 的指令和工具。Trigger.dev 运行聊天会话，AI SDK 调用所配置的模型生成回复和工具调用，Daytona 保存游戏文件并提供预览。

每个游戏有独立的对话和记忆。Worker 每轮从 Postgres 读取该游戏的消息，并保存新消息和流游标。重新打开游戏时，可以接着看进度或继续修改。Agent 也会读取当前的游戏文件，了解上一次做到哪里。

输入框可以选择自动、问答、计划或制作模式。问答模式直接回复文字。计划模式可以向玩家确认玩法。制作模式允许 Agent 使用文件与 Blender 工具。首次操作游戏文件或上传模型时，Gamebox 会创建 Daytona 沙箱。

在输入框附加 4 MB 以内的 GLB 或内嵌资源的 glTF 2.0，即可把 Blender 导出的模型交给 Agent。`create_blender_asset` 用 Blender 生成低模。`optimize_blender_asset` 为上传的静态不透明模型重新展开 UV、对齐底部中心并烘焙光照，另外导出带 WebP 贴图的 Draco GLB。动画和骨架用原始导出文件载入。`inspect_blender_asset` 检查主角的网格、UV 和原点。这些工具在游戏沙箱内调用 Blender。

Three.js 也可以直接用代码生成场景，或加载 Draco、Meshopt、WebP 和 KTX2 资产。Agent 对共享几何体和材质的重复静态物件使用 `InstancedMesh`。使用新版引擎的游戏在预览中会提示单帧超过 10 万个三角面。

Worker 启动时加载[浏览器游戏制作 Skill](./src/libs/games/skills/build-browser-game/SKILL.md)，让模型按其中的流程确认玩法、修改文件，再简短说明改了什么和怎么玩。

```mermaid
flowchart LR
    Web["Next.js 对话界面"] --> Worker["Trigger.dev 游戏 Agent"]
    Worker <-->|"生成回复和调用工具"| Model["AI SDK 调用配置的模型"]
    Worker <-->|"读写消息和流游标"| DB[("Neon Postgres")]
    Worker -->|"读写游戏文件"| Daytona["Daytona 沙箱"]
    Web -->|"请求试玩"| API["Hono 路由"]
    API -->|"启动服务器并签发链接"| Daytona
    Daytona -->|"运行游戏"| Preview["浏览器预览"]
```

## 预览 API

`GET /api/games/:id/preview` 为当前组织中有权访问的游戏返回 `{ "url": "…" }`。游戏不存在、无权访问或 ID 无效时返回 `404`。沙箱尚未创建时返回 `409`。预览启动失败时返回 `500`。试玩链接有有效期，响应带有 `Cache-Control: private, no-store`。

## 开发与测试

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Vitest 覆盖预览路由、组织访问范围、沙箱初始文件和模型额度计算。Playwright 在 3100 端口运行构建后的应用，检查登录跳转、登录和注册页的语言切换、刷新后保留语言，以及未登录时的预览响应。测试使用独立配置，无需外部服务账号。Next.js 构建时会从 Google 获取字体。

联调时，可以在自己的工作区新建游戏，回答 Agent 的问题，试玩后提交一次修改，再重新打开游戏检查对话是否保留。

## 部署

用 `pnpm build` 构建 Next.js 应用，用 `pnpm start` 启动。填入部署环境对应的 Trigger.dev 服务端 API Key，并在构建时提供 Clerk Publishable Key 和公开 URL。在 Clerk 中登记部署域名。

在 Trigger.dev 的目标环境配置 Worker 的 `DATABASE_URL`、`DAYTONA_API_KEY` 和 `CLERK_SECRET_KEY`。Web 和 Worker 要使用同一套模型、额度费率（启用时）、数据库和 Clerk 应用。初始化数据库后，用 `pnpm trigger:deploy --project-ref <project-ref>` 部署 Worker。构建包会包含游戏的初始文件和 Skill。[Trigger.dev 部署环境变量](https://trigger.dev/docs/deploy-environment-variables)

## 项目结构

```text
src/
├── app/                  # App Router 页面、登录、注册和预览 API
├── components/           # 游戏工作区和共用界面组件
├── hooks/                # 预览请求和响应式界面
├── libs/
│   ├── billing/          # 额度账本和 token 计费
│   ├── daytona/          # 游戏沙箱和预览服务器
│   ├── db/               # Drizzle 表结构和 Postgres 客户端
│   ├── games/            # Agent 指令、工具、对话存储和游戏初始文件
│   │   └── skills/       # 游戏制作 Skill 和 Blender 脚本
│   └── i18n/             # 界面翻译和语言偏好
├── trigger/              # 聊天任务和 Worker 初始化
└── utils/                # 共用工具函数
e2e/                      # Playwright 测试
tests/                    # Vitest 测试
public/                   # 静态资源
trigger.config.ts         # Worker 配置
```
