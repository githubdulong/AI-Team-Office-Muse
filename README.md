# AI 打工团队办公室

两层 3D 办公室 + 沙滩场景的 AI 团队调度台：董事长自主进化、不死坐喝茶：轮换喝茶、抽雪茄、起身踱步、偶尔下楼视察一楼，见到他的成员都会主动停下打招呼冒气泡；五位成员（Muse / OpenClaw / DeepSeek Harness / Codex / Minis）在办公室里自主活动——走路绕家具、见面打招呼让路、串门递咖啡；点任意成员卡或场景里的人物，该成员立刻上楼到董事长面前听令并打开对话派单面板。派单是真实下发的：经 Muse 总经理转派或董事长直派，执行结果回写到派活记录。

## 拉下来怎么用

这是 Muse Web Artifact（TypeScript Space）：React 客户端在 `client/`，服务端 actions 在 `server/src/actions.ts`，数据库 schema 在 `server/src/schema.ts` + `drizzle/` 迁移。在 Muse 里打开本 Space 即可使用；改代码后通过 Muse 的构建流程发布，不要手改 `.space-build/` 产物。

## 接入你自己的几个 AI

本仓库不含任何人的凭据、地址或密钥。接入方式：

1. **Muse（总经理）**：开箱即用。派单通过 `ctx.agent.spawnTask` 下发给你自己的 Muse agent 执行/转交，结果经 `reportDispatchResult` action 回写。
2. **OpenClaw / DeepSeek Harness / Codex / Minis**：由你的 Muse agent 按你记忆里的真实通道转交（例如 Mac 上的 OpenClaw CLI、Codex exec、手机端主控等）。把你的通道信息告诉你的 Muse（写进它的记忆），派单时它会真实联系对应成员并验收回写；通道不通会明确报失败，不编造结果。
3. 想换成员名单/角色文案：改 `server/src/actions.ts` 里的 `TEAM_SEED`（key/name/title/职责），重启后自动同步显示文案，已有状态与完成数保留。

## 持久化

成员状态、派活记录、团队标准、提示词、界面设置（场景/明暗/视角/选中成员/页签）全部存服务端数据库（`app.db`，由平台管理），刷新、隔天重开不还原，不依赖浏览器缓存。明暗选「自动」时跟随手机系统外观。

## 玩法速览

- 点成员卡 / 点场景人物：上楼听令 + 对话派单；点董事长：董事长对话（可选人派单）。
- 点其他地方聚焦、双击空白放大/还原；拖动旋转视角。
- 顶部切换办公室/沙滩、自动/日间/夜间、全景/跟随。
- 成员卡实时显示动态：打招呼、串门、递咖啡、运动、看书、听令路上等。
