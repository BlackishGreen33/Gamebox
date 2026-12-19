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

- [系统架构](#系统架构)
- [功能](#功能)
- [界面设计规范](./DESIGN.md)
- [技术栈](#技术栈)
- [本地启动](#本地启动)
- [环境变量](#环境变量)
- [Agent 与记忆](#agent-与记忆)
- [沙箱与版本](#沙箱与版本)
- [预览 API](#预览-api)
- [开发与测试](#开发与测试)
- [部署](#部署)
- [项目结构](#项目结构)

## 系统架构

Gamebox 把一款游戏的对话、文件和可玩版本分开管理。对话保存在 Neon，工作文件和已确认的版本保存在 Daytona。恢复游戏文件会保留原对话，继续编辑也不会改动已经发布的试玩副本。

[项目说明](https://gamebox-sable.vercel.app/project-guide)可以分别查看生成、断线恢复和试玩三条路径。工作区侧栏的同名入口在新标签页打开。

```mermaid
flowchart TB
  UI["浏览器工作区"]
  subgraph web["Vercel · Next.js"]
    Node["Node SDK"]
    Go["Go API"]
    Node -->|校验权限| Go
  end
  Session["Trigger.dev Development<br/>gamebox-vercel"]
  Worker["阿里云 Worker<br/>game-chat"]
  Auth["Clerk"]
  DB[("Neon Postgres")]
  Model["模型服务"]
  Sandbox["Daytona 沙箱"]
  UI -->|请求| Go
  UI -->|请求会话| Node
  Go -->|身份与组织| Auth
  Node -->|创建会话与签发令牌| Session
  UI <-->|消息与事件| Session
  Go -->|恢复| Session
  Session <-->|任务与结果| Worker
  Worker <-->|AI SDK| Model
  Worker <-->|Drizzle| DB
  Go <-->|pgx| DB
  Worker <-->|读写文件| Sandbox
  Go -->|预览与版本| Sandbox
  UI -->|直连试玩| Sandbox
  style Worker fill:#a84d32,color:#fff,stroke:#a84d32
```

Vercel 上的 Go API 管理组织权限、额度、会话恢复、附件和游戏版本。Node SDK 在 Go 授权后创建 Trigger.dev 会话并签发短期令牌，浏览器直接与 Trigger.dev 收发消息。

正式站由 Trigger.dev **Development** 分支 `gamebox-vercel` 调度，阿里云的 `game-chat` Worker 执行模型调用和工具。Web 与 Worker [分别发布](#部署)。

## 功能

| 功能         | 说明                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| 澄清玩法     | 碰到会影响游戏的设计选择时，Agent 一次只问一个问题。                                   |
| 制作游戏     | 首次操作文件或上传模型时，创建独立的 Daytona 沙箱。                           |
| 3D 资产      | 上传 Blender 导出的 GLB 或 glTF，也可让 Agent 用 Blender 生成低多边形模型，或直接用 Three.js 搭建场景。 |
| 浏览器试玩   | 桌面端可收起或拖动游戏预览，手机端可在聊天与预览之间切换。                               |
| 迭代修改     | Agent 读取已有文件，再按新要求修改。                                                   |
| 对话记录     | 侧栏按标题搜索对话（`Cmd/Ctrl+K`）。支持复制消息和代码、重用提示词、导出 Markdown。      |
| 工作区和额度 | 游戏与可选的模型额度按当前 Clerk 组织管理。                                            |
| 设置         | 从侧栏进入设置，管理语言、主题、默认对话模式、账号和组织。                               |

## 技术栈

| 层级            | 技术                                                           |
| --------------- | -------------------------------------------------------------- |
| 运行环境        | Node.js 24.x、pnpm 12.6.0、Go 1.25.x                           |
| Web             | Next.js 16 App Router、Turbopack、React Compiler、TypeScript   |
| 界面            | Tailwind CSS v4、shadcn/ui                                     |
| 后端与 Web 请求 | Next.js 原生 Go 路由、pgx、Fetch API、TanStack Query             |
| 客户端偏好      | Jotai、next-themes                                            |
| Agent 和试玩    | Trigger.dev、AI SDK、兼容 OpenAI 的模型服务、Daytona、three.js |
| 数据和身份      | Neon Postgres、Clerk Organizations、Worker 与 schema 使用 Drizzle |
| 监控和测试      | Sentry、Vitest、Playwright                                     |

TypeScript 6 和 ESLint 9 与当前 Next.js 的 lint 插件配套使用。Node.js 类型声明与 24.x 运行时一致。

项目使用既有的 shadcn/ui 组件、Base UI 无障碍基础和 Lucide 图标。游戏模板从 CDN 加载 Three.js。 [界面规范](./DESIGN.md) · [Three.js 许可证](https://github.com/mrdoob/three.js/blob/dev/LICENSE)

## 本地启动

首次配置时，在项目目录用 Node.js 24.x 和 pnpm 12.6.0 安装依赖并创建本地配置。Next.js 开发和构建需要 Go 1.25.x 工具链。

```bash
pnpm install --frozen-lockfile
go mod download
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

这条命令同时启动 Next.js 和 Trigger.dev 开发 Worker。开发者使用自己的 Development 分支，`gamebox-vercel` [专供正式站使用](#部署)。按 `Ctrl+C` 可一起停止。打开 [本地 Gamebox](http://localhost:3000)，登录后进入设置，选择或创建一个组织，再开始对话。

## 环境变量

Web 应用和开发 Worker 都读取 `.env.local`。[.env.example](./.env.example) 列出了变量和登录、注册路由。

| 服务        | 变量                                                    | 获取方式                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clerk       | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`、`CLERK_SECRET_KEY` | 在 Clerk 应用的 **API keys** 页面复制两把密钥，并在同一个应用启用 **Organizations**。[API 密钥](https://clerk.com/docs/nextjs/getting-started/quickstart) · [组织功能](https://clerk.com/docs/nextjs/guides/organizations/getting-started)        |
| Neon        | `DATABASE_URL`、`DATABASE_URL_UNPOOLED`                 | 打开项目的 **Connect** 窗口。带连接池的连接串用于 Web 和 Worker，关闭连接池后复制直连串给 `pnpm db:push`。[连接指南](https://neon.com/docs/connect/connect-from-any-app)                                                                          |
| Trigger.dev | `TRIGGER_PROJECT_REF`、`TRIGGER_SECRET_KEY`             | 在项目设置中复制 `proj_…`，在 **Development** 环境获取服务端 API Key。密钥需要能触发 `game-chat`、管理该任务的会话并取消运行。[配置指南](https://trigger.dev/docs/manual-setup) · [密钥权限](https://trigger.dev/changelog/api-key-custom-access) |
| Daytona     | `DAYTONA_API_KEY`                                       | 在有权使用 v0 沙箱的 Daytona 组织下创建 API Key。Gamebox 用它创建、启动和删除沙箱，并签发试玩链接。[API 密钥](https://www.daytona.io/docs/en/api-keys/) · [SDK 文档](https://www.daytona.io/docs/en/typescript-sdk/)                              |
| 模型服务    | `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`     | 从服务商获取 API 地址、密钥和准确的模型 ID。模型需要通过 Chat Completions 支持流式输出和工具调用。[兼容服务配置](https://ai-sdk.dev/providers/openai-compatible-providers)                                                                        |

`OPENAI_BASE_URL` 填模型服务的 API 前缀。Gamebox 会拼接 `/chat/completions`。游戏 Agent 和自动生成标题都使用 `OPENAI_MODEL`。更新模型配置后，重启 Web 和开发 Worker。

要启用 Blender 工具，可以用仓库的 Dockerfile 创建 Daytona 容器快照。

```bash
daytona-v0 snapshot create gamebox-blender --sandbox-class container --cpu 2 --memory 4 --disk 8 --dockerfile docker/daytona-blender/Dockerfile
```

快照启用后，在 Web 和 Worker 设置 `DAYTONA_BLENDER_SNAPSHOT=gamebox-blender`。新沙箱会使用这个快照，已有沙箱需要能运行 `blender` 才能使用工具。[Daytona 快照文档](https://www.daytona.io/docs/en/snapshots/)

Sentry 是可选服务。在 Sentry 项目的 **Client Keys (DSN)** 页面获取 DSN，填入 `NEXT_PUBLIC_SENTRY_DSN` 和 `SENTRY_DSN`。前者用于浏览器，后者用于服务端和 Worker。本地可将 `NEXT_PUBLIC_SENTRY_ENVIRONMENT` 和 `SENTRY_ENVIRONMENT` 设为 `development`。构建或部署时若要上传 source maps，再配置 `SENTRY_ORG`、`SENTRY_PROJECT` 和 `SENTRY_AUTH_TOKEN`。[Sentry 配置指南](https://docs.sentry.io/platforms/javascript/guides/nextjs/sourcemaps/)

模型费用由所配置的服务商结算。如需在 Gamebox 内按用量扣减额度，在 Web 和 Worker 都填写 `MODEL_INPUT_USD_PER_MILLION`、`MODEL_OUTPUT_USD_PER_MILLION`，两项至少有一项大于零。输入费率覆盖服务商统计的全部输入 token，含缓存命中。每个组织有 1 美元初始额度。开通付费额度需要配置 Clerk 组织计费方案，账本每个付费月增加 10 美元额度。

## Agent 与记忆

### Agent 如何选择和执行工具

[game-chat](./src/trigger/chat.ts) 按游戏 ID 绑定工具，每轮读取最新一条用户消息的模式。问答关闭所有工具。计划只允许 `ask_player`，一次确认一个设计选择。

自动模式可以回答、规划或制作，制作模式以本轮实现为目标。自动和制作模式加载[游戏制作指令](./src/libs/games/skills/build-browser-game/SKILL.md)，允许读写文件和调用 Blender。

每轮最多执行 48 步。工具调用串行执行，后一次读取能看到前一次写入。开启额度计费后，Worker 按模型返回的每步用量记账。

### 记忆与断线恢复

| 范围 | 数据和处理方式 |
| --- | --- |
| 短期记忆 | Worker 按消息 ID 合并历史和新输入。从最近的用户消息往前取最多 8 个不同的附件路径。文件被工具改写后，[模型输入](./src/libs/games/tools.ts)中的旧读取结果替换为重读提示，原对话保留。 |
| 长期记忆 | 每款游戏对应一个对话。Worker 每轮从 Neon 读取历史，开始时保存合并后的消息，结束时将回复和最后的事件 ID [一起写回游戏记录](./src/libs/games/chat-store.ts)。 |
| 断线恢复 | [Go 恢复逻辑](./src/server/jobs/recovery.go)比较已保存的消息、游标、Trigger.dev 事件和待确认的投递 ID，决定补播、等待还是报告失败。 |
| 跨对话引用 | 玩家主动引用同一组织下的对话，每次最多 4 段。可指定截止消息，每段保留可见文字末尾最多 6,000 个 UTF-16 代码单元。[摘录规则](./src/server/conversation/transcript.go) |

## 沙箱与版本

- **写入隔离。** 首次操作文件或上传模型时，Gamebox 为该游戏创建独立的 Daytona 沙箱。Agent 编辑和附件上传共用写入租约，版本操作检查同一租约。
- **确认可玩版本。** [预览组件](./src/components/preview/chat-preview.tsx)收到首帧信号后，带上本次预览的文件版本请求确认。[版本脚本](./src/libs/daytona/game-versions.py)检查是否仍有写入、版本是否一致、文件是否可保存。首帧只证明游戏已开始渲染，玩法和操作仍需实际试玩。
- **恢复和发布。** 沙箱保留最近两个内容不同的已确认版本。恢复只替换游戏文件。工作区通过有时效的签名地址访问 3000 端口。公开试玩从 3001 端口读取已发布的固定副本。分享对话独立保存文字快照。

### 3D 资产

在输入框附加 4 MB 以内的 GLB 或内嵌资源的 glTF 2.0。以下工具在游戏沙箱内调用 Blender。

| 工具 | 操作 |
| --- | --- |
| `create_blender_asset` | 生成低多边形模型。 |
| `inspect_blender_asset` | 检查网格、UV 和原点。 |
| `optimize_blender_asset` | 对静态不透明模型重新展开 UV、对齐底部中心并烘焙光照，另存为带 WebP 贴图的 Draco GLB。动画和骨架使用原始导出文件。 |

Three.js 也可以直接用代码生成场景，或加载 Draco、Meshopt、WebP 和 KTX2 资产。Agent 对共享几何体和材质的重复静态物件使用 `InstancedMesh`。使用新版引擎的游戏在预览中会提示单帧超过 10 万个三角面。

## 预览 API

`GET /api/games/:id/preview` 为当前组织中有权访问的游戏返回 `{ "url": "…" }`，版本状态可用时同时返回 `versions`。游戏不存在、无权访问或 ID 无效时返回 `404`。沙箱尚未创建时返回 `409`。预览启动失败时返回 `500`。试玩链接有有效期，响应带有 `Cache-Control: private, no-store`。`POST /api/games/:id/versions` 确认、恢复、发布或撤销版本。文字快照从 `/share/:id` 阅读，固定可玩副本从 `/play/:gameId/:shareId` 打开。

## 开发与测试

`GET /api/health` 由 Next.js 原生 Go 路由处理，无需登录，返回 `{"service":"gamebox","backend":"go"}`。

```bash
pnpm check
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Vitest 验证版本脚本、沙箱模板和模型额度计算，`pnpm check` 同时运行 Go 单元测试。Playwright 构建并运行 Next.js，验证健康检查、匿名路由、语言偏好、工作区和试玩。测试默认使用 3100 端口，可用 `GAMEBOX_E2E_PORT` 指定端口。设置 `GAMEBOX_E2E_DATABASE_URL` 为带现有 schema 的 `127.0.0.1` 隔离 PostgreSQL 后，额外运行组织权限、Go 数据读写、会话恢复和沙箱生命周期测试。需要初始化时，确认两个 `DATABASE_URL` 均指向隔离库后执行 `pnpm db:push`。Next.js 构建时会从 Google 获取字体。

联调时，可以在自己的工作区新建游戏，回答 Agent 的问题，试玩后提交一次修改，再重新打开游戏检查对话是否保留。

## 部署

**正式站由 Vercel Production 提供 Web，阿里云专用服务器执行 `game-chat`。** Gamebox 多次在 Trigger.dev Production 部署 Worker 时遇到问题，因此改用官方 Development 环境调度正式任务。

Trigger.dev 的 [Development 分支](https://trigger.dev/docs/deployment/dev-branches) `gamebox-vercel` 管理会话、排队和传输事件。浏览器和 Web 访问 `api.trigger.dev` 是正常流程。

| 环节 | 正式站配置 |
| --- | --- |
| Vercel Production | Web 使用分支所属开发者的 Development `TRIGGER_SECRET_KEY`，并设置 `TRIGGER_PREVIEW_BRANCH=gamebox-vercel`。创建会话、续签和[读取恢复事件](./src/server/jobs/recovery.go)都指向这个分支，优先于 Vercel 的 Git 分支名 `main`。浏览器只拿到当前会话的短期令牌。 |
| 阿里云 Worker | systemd 服务 `gamebox-trigger-dev.service` 在独立发布目录运行 `pnpm exec trigger dev --branch gamebox-vercel --env-file .env.local --skip-update-check`。这个分支仅供该服务器接单。 |

**`gamebox-vercel` 承载正式流量。** 开发者不归档它，也不用本机 Worker 接单。清理 Git 分支、移除 worktree 和迁移 Web 后端都保留这条路径。正式发布不运行 `pnpm trigger:deploy`，切换到 Trigger.dev Production 需要单独决定。

### Web 和 Worker 分别发布

Vercel 从 Git `main` 构建 Web。构建需要 Clerk Publishable Key 和公开 URL，Clerk 应用中需登记部署域名。Web 和 Worker 使用同一数据库、Clerk 应用、模型和启用的额度费率。Worker 的 `.env.local` 还提供 Daytona 配置。

推送 `main` 不会更新阿里云上的 Worker。发布 Worker 时，运维人员在新目录按已验收的提交执行 `pnpm install --frozen-lockfile`，核对任务源码、锁文件、游戏模板、Skill 和沙箱脚本。

运维人员确认切换不会中断当前会话后，再切换服务目录并重启。发布记录保留源提交、文件摘要和注册版本，原目录用于回退。

### 正式站验收

1. 运维人员用 `systemctl show gamebox-trigger-dev.service -p User -p WorkingDirectory -p ActiveState` 确认服务和发布目录，在服务日志中核对 `Local worker ready on branch: gamebox-vercel` 及注册版本。若日志提示 `CLI login expired`，运维人员核对服务账号的 CLI 登录状态。
2. 验收人用 `pnpm exec trigger runs list --env dev --branch gamebox-vercel --task game-chat` 查找正式站发起的任务，再按同一运行 ID 和版本核对阿里云上的接单日志。分支显示已连接不能单独证明是哪台主机接单。若 Worker 已接单、模型随后返回 401，运维人员核对 Worker 的模型端点、模型名和对应凭证。
3. 验收人比对该回合的 `turn-complete` 事件、数据库中保存的回复和刷新后的页面。一个会话可以包含多个回合，单轮回复完成后，整个任务仍可能显示 `EXECUTING`。

## 项目结构

```text
src/
├── app/                  # App Router 页面、登录、注册和预览 API
├── client/               # 浏览器请求与 React hooks
├── components/           # 工作区、对话、试玩和共用 UI
├── i18n/                 # 界面翻译和语言偏好
├── libs/
│   ├── billing/          # 额度账本和 token 计费
│   ├── daytona/          # 游戏沙箱和预览服务器
│   ├── db/               # Drizzle 表结构和 Postgres 客户端
│   ├── games/            # Agent 指令、工具、对话存储和游戏初始文件
│       └── skills/       # 游戏制作 Skill 和 Blender 脚本
├── server/               # 原生 Go 后端
├── trigger/              # 聊天任务和 Worker 初始化
├── types/                # 页面与服务端共用的数据类型
└── utils/                # 共用工具函数
e2e/                      # Playwright 测试
tests/                    # Vitest 测试
public/                   # 静态资源
trigger.config.ts         # Worker 配置
```

Go Web 后端与 Worker 的数据和发布边界见 [后端业务约束](./src/server/BUSINESS.md)。
