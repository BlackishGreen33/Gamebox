# Web 后端与 Worker 的业务约束

`src/app/api/[[...route]]/route.go` 是唯一 Web API 入口，`src/server/api` 分配路由，`src/server/store` 通过 pgx 读写现有 Neon schema。页面和 Server Action 请求 Go，然后展示、刷新或导航。仅会话启动和签发需要在 Go 授权后额外调用 Node SDK。Worker 仍用现有 Drizzle schema 保存消息、沙箱关系和账本。`pnpm db:push` 用于本地隔离数据库。

## 请求身份

Clerk `src/proxy.ts` 继续处理 Next.js 的会话入口。受保护的 Go 路由以同源请求的 `__session` cookie 或服务端转送的 Bearer JWT 为凭据。Go 在读写业务数据前，使用指定 Clerk 实例的 JWKS 校验签名、签发方、有效期和允许的会话来源，并从已验证的会话读取用户及当前组织。组织写入还校验请求来源。各路由按现有契约处理未登录、缺当前组织和资源不可见的情况。[Clerk 会话验证](https://clerk.com/docs/guides/sessions/verifying) · [JWT 校验要求](https://clerk.com/docs/guides/sessions/manual-jwt-verification)

游戏和项目归组织所有，置顶及未读偏好归各用户。文字分享是创建时的快照，公开试玩以已发布的沙箱版本为准。双方继续使用现有 Neon Postgres schema，权限和数据迁移按各业务入口切换。

## 会话、回合与额度

Go Web 负责游戏访问校验、额度查询和会话恢复规则。Trigger.dev 的 TypeScript SDK 继续提供会话启动及短期权杖签发，浏览器继续使用 `TriggerChatTransport`。这些适配依赖已通过的 Web 授权。SDK 的会话启动会准备首个运行、幂等标识、会话权杖和待接单状态，直接使用 Sessions API 时需要验证这些行为。[Trigger.dev Sessions API](https://trigger.dev/docs/management/sessions/create)

TypeScript `game-chat` Worker 读取原会话，负责模型、工具、事件流、回合保存和逐步扣费。Web 恢复读取可用事件与已保存的游标。回合与扣费各由一个写入者保存，切换 Web 版本时要能继续读取 Worker 已保存的数据。正式环境继续使用 [README 的部署约定](../../README.md#部署)。

## 沙箱与预览

Go 调用 Daytona v0 API 和 toolbox。私有预览先检查组织访问权，再启动沙箱并签发 3000 端口地址。公开试玩通过独立的分享 ID 检查固定副本，只从 3001 的公开目录提供文件。附件、Worker 编辑和版本操作共用 `game-versions.py` 的写入租约。删除先结束会话与运行，再清理沙箱和数据行，部分失败后可按原游戏重试。Go 的嵌入资产用于 Web，Worker 继续从自己的发布目录读取模板和版本脚本。发布方式见 [README 部署约定](../../README.md#部署)。
