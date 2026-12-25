import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const members = sqliteTable("members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  roleDesc: text("role_desc").notNull(),
  whenDispatch: text("when_dispatch").notNull(),
  saveQuota: text("save_quota").notNull(),
  color: text("color").notNull(),
  status: text("status", { enum: ["idle", "thinking", "working", "rest"] })
    .notNull()
    .default("idle"),
  completed: integer("completed").notNull().default(0),
  quotaPercent: integer("quota_percent"),
  sort: integer("sort").notNull().default(0),
});

export const dispatches = sqliteTable("dispatches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  memberKey: text("member_key").notNull(),
  task: text("task").notNull(),
  done: integer("done").notNull().default(0),
  // 真实执行状态：queued 已下发排队 / running 执行中 / done 已完成 / failed 失败 / manual 旧手动记录
  state: text("state", { enum: ["queued", "running", "done", "failed", "manual"] })
    .notNull()
    .default("manual"),
  // direct 董事长直派 / manager 经 Muse 总经理转派
  via: text("via", { enum: ["direct", "manager"] }).notNull().default("direct"),
  result: text("result"),
  agentTaskId: text("agent_task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const notes = sqliteTable("notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["standard", "prompt"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 界面设置（场景/明暗）服务端持久化，不靠浏览器缓存
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
