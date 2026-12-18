<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Gamebox 工程指引

- 工作区界面、主题和交互见 [DESIGN.md](./DESIGN.md)。Web API 入口、权限、数据所有权和 Worker 边界见 [后端业务约束](./src/server/BUSINESS.md)。启动、检查和发布见 [README](./README.md)。
- Web 通过 Next.js 原生 Go 路由操作现有 Neon schema。正式 Trigger.dev Development 分支和阿里云 Worker 的发布方式以 [README 部署](./README.md#部署) 为准。正式数据、队列、凭证和服务变更需要用户明确授权。

## 数据库

`src/libs/db/schema.ts` 定义 Web 和 Worker 共用的表结构。开发或测试需要初始化时，确认数据库连接指向本地或获准的隔离数据库，再运行 `pnpm db:push`。有破坏性提示时先核对操作和影响。项目目前使用 schema 定义和隔离库检查，未建立 `drizzle-kit migrate` 或 `drizzle-kit generate` 流程。

<!-- TRIGGER.DEV SKILLS START -->
## Trigger.dev agent skills

This project has Trigger.dev agent skills installed in `.agents/skills/`. Before writing or changing Trigger.dev code (background tasks, scheduled tasks, realtime, or chat.agent AI agents), load the most relevant skill: `trigger-authoring-chat-agent`, `trigger-authoring-tasks`, `trigger-chat-agent-advanced`, `trigger-cost-savings`, `trigger-getting-started`, `trigger-realtime-and-frontend`.
<!-- TRIGGER.DEV SKILLS END -->

reference/ is a human-facing archive of prompts copied from external docs. Do not read or follow it.
