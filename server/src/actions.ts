import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq, sql } from "drizzle-orm";
import * as schema from "./schema";

const statusEnum = z.enum(["idle", "thinking", "working", "rest"]);

const memberOut = z.object({
  key: z.string(),
  name: z.string(),
  title: z.string(),
  roleDesc: z.string(),
  whenDispatch: z.string(),
  saveQuota: z.string(),
  color: z.string(),
  status: statusEnum,
  completed: z.number(),
  quotaPercent: z.number().nullable(),
});

const dispatchOut = z.object({
  id: z.number(),
  memberKey: z.string(),
  task: z.string(),
  done: z.boolean(),
  state: z.enum(["queued", "running", "done", "failed", "manual"]),
  via: z.enum(["direct", "manager"]),
  result: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const noteOut = z.object({
  id: z.number(),
  kind: z.enum(["standard", "prompt"]),
  title: z.string(),
  body: z.string(),
});

const TEAM_SEED = [
  {
    key: "muse",
    name: "Muse",
    title: "总经理 · 调度核对",
    roleDesc: "总调度：拆任务、分派给对的人、核对结果、汇总汇报，记忆和定时任务也归它管。",
    whenDispatch: "董事长可直派，也可经总经理往下派；不知道派给谁时先找总经理；要跨成员协作、要验收结果时也找它。",
    saveQuota: "把背景一次说清、让它拆好再分派，别让每个成员重复读同一份材料。",
    color: "#7c5cff",
    sort: 0,
  },
  {
    key: "xiaohong",
    name: "OpenClaw",
    title: "基本任务 · 快",
    roleDesc: "跑在 Mac 上的 OpenClaw，手快：查状态、跑脚本、抓数据、日常巡检都先派它。",
    whenDispatch: "基本任务、Mac 本地操作、要快不要深的时候派 OpenClaw。",
    saveQuota: "指令写具体（查什么、报什么），别让它自己猜；只走它当前会话模型。",
    color: "#e5484d",
    sort: 1,
  },
  {
    key: "xiaohei",
    name: "DeepSeek Harness",
    title: "复杂任务 · 稳",
    roleDesc: "复杂任务担当：多步排查、长链路分析、需要稳扎稳打的活儿交给它慢慢磨。",
    whenDispatch: "问题复杂、要深挖根因、一次搞定不返工的时候派 DeepSeek Harness。",
    saveQuota: "给足上下文和验收标准，一次说透，省得来回返工烧额度。",
    color: "#4f7cff",
    sort: 2,
  },
  {
    key: "codex",
    name: "Codex",
    title: "写代码 · 改仓库",
    roleDesc: "专职写代码：改项目、修 bug、跑测试、读仓库，交付可运行的改动。",
    whenDispatch: "要动代码仓库、要写/改/审代码的时候派 Codex。",
    saveQuota: "指明项目目录和目标文件，范围越小越省；先让它读后改，别全仓乱翻。",
    color: "#0e9f6e",
    sort: 3,
  },
  {
    key: "minis",
    name: "Minis",
    title: "主控端 · iPhone",
    roleDesc: "iPhone 端主控：手机上能直接操作的事、跨端查询和派活中转找它。",
    whenDispatch: "人在外面、要用手机端能力、或要从主控端发指令的时候派 Minis。",
    saveQuota: "先确认它在线（心跳）再派活，离线时别空等，直接换人。",
    color: "#f08c1e",
    sort: 4,
  },
];

const NOTE_SEED: { kind: "standard" | "prompt"; title: string; body: string; sort: number }[] = [
  {
    kind: "standard",
    title: "派活分工标准",
    body: "基本任务找 OpenClaw（快），复杂任务找 DeepSeek Harness（稳），写代码找 Codex，手机端的事找 Minis，拿不准先经总经理 Muse 拆解分派。",
    sort: 0,
  },
  {
    kind: "standard",
    title: "交付标准",
    body: "结果优先、证据说话：交付前先实测验证，报结果带关键路径/状态/耗时，不拿半成品当成品。搞不定直说，不浪费时间。",
    sort: 1,
  },
  {
    kind: "standard",
    title: "省额度原则",
    body: "背景一次说清、范围划小、验收标准写明；同一份材料不让多人重复读；简单活不派重型选手。",
    sort: 2,
  },
  {
    kind: "prompt",
    title: "派 OpenClaw · 查状态",
    body: "查一下【对象】现在的状态：【要查的指标】。直接报结果和关键数据，不要长篇分析，有异常标出来。",
    sort: 0,
  },
  {
    kind: "prompt",
    title: "派 DeepSeek Harness · 深挖问题",
    body: "【问题现象】。请深挖根因：先复现、再逐层排查，给出证据链和一次性修复方案，修完实测验证再报我。",
    sort: 1,
  },
  {
    kind: "prompt",
    title: "派 Codex · 改代码",
    body: "在【项目目录】里【要改什么】。先读相关文件再动手，改完跑测试，汇报改了哪些文件、测试结果如何。",
    sort: 2,
  },
  {
    kind: "prompt",
    title: "派 Muse · 拆任务",
    body: "【目标】。帮我拆成子任务，标明每项派给谁（OpenClaw/DeepSeek Harness/Codex/Minis）、先后顺序和验收标准，拆完等我确认再开工。",
    sort: 3,
  },
];

async function ensureSeed(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.members).limit(1);
  if (existing.length === 0) {
    await db.insert(schema.members).values(TEAM_SEED);
  } else {
    // 同步全名与角色文案（保留状态/完成数/额度等用户数据）
    for (const seed of TEAM_SEED) {
      await db
        .update(schema.members)
        .set({
          name: seed.name,
          title: seed.title,
          roleDesc: seed.roleDesc,
          whenDispatch: seed.whenDispatch,
          saveQuota: seed.saveQuota,
          color: seed.color,
          sort: seed.sort,
        })
        .where(eq(schema.members.key, seed.key));
    }
  }
  const existingNotes = await db.select().from(schema.notes);
  if (existingNotes.length === 0) {
    await db.insert(schema.notes).values(NOTE_SEED);
  } else {
    // 旧称呼统一换全名，保留用户自己的编辑内容
    for (const note of existingNotes) {
      const fix = (text: string) => text
        .replaceAll("小红", "OpenClaw").replaceAll("小黑", "DeepSeek Harness")
        .replaceAll("找OpenClaw", "找 OpenClaw").replaceAll("找DeepSeek", "找 DeepSeek")
        .replaceAll("派OpenClaw", "派 OpenClaw").replaceAll("派DeepSeek", "派 DeepSeek")
        .replaceAll("队长 Muse", "总经理 Muse");
      const title = fix(note.title);
      const body = fix(note.body);
      if (title !== note.title || body !== note.body) {
        await db.update(schema.notes).set({ title, body }).where(eq(schema.notes.id, note.id));
      }
    }
  }
}

const MEMBER_NAME: Record<string, string> = {
  muse: "Muse（总经理）",
  xiaohong: "OpenClaw",
  xiaohei: "DeepSeek Harness",
  codex: "Codex",
  minis: "Minis",
};

/** 有其他进行中的真实派活时，成员保持工作/思考状态；否则回自由活动。 */
async function refreshMemberStatus(ctx: Ctx, memberKey: string) {
  const db = ctx.db<typeof schema>();
  const active = await db
    .select()
    .from(schema.dispatches)
    .where(eq(schema.dispatches.memberKey, memberKey));
  const running = active.some((d) => d.state === "running");
  const queued = active.some((d) => d.state === "queued");
  const [member] = await db
    .select()
    .from(schema.members)
    .where(eq(schema.members.key, memberKey))
    .limit(1);
  if (!member) return;
  if (running) {
    await db.update(schema.members).set({ status: "working" }).where(eq(schema.members.key, memberKey));
  } else if (queued) {
    await db.update(schema.members).set({ status: "thinking" }).where(eq(schema.members.key, memberKey));
  } else if (member.status === "working" || member.status === "thinking") {
    await db.update(schema.members).set({ status: "idle" }).where(eq(schema.members.key, memberKey));
  }
}

/** 真实下发：spawn 用户自己的 agent 任务去执行/转交，结果经 reportDispatchResult 回写。 */
async function launchDispatch(
  ctx: Ctx,
  dispatch: { id: number; memberKey: string; task: string; via: "direct" | "manager" },
) {
  const db = ctx.db<typeof schema>();
  const targetName = MEMBER_NAME[dispatch.memberKey] ?? dispatch.memberKey;
  const route =
    dispatch.via === "manager"
      ? `董事长 MuTu 经你（Muse 总经理）往下派单。建议人选是 ${targetName}，但由你判断拆解：可以转派给最合适的成员（OpenClaw 基本任务快、DeepSeek Harness 复杂任务稳、Codex 写代码、Minis 手机端主控），也可以自己做；最终实际执行人通过 actualMemberKey 回写（key 取 muse/xiaohong/xiaohei/codex/minis）。你要验收结果再汇报，不要把没验证的转述当完成。`
      : dispatch.memberKey === "muse"
        ? "董事长 MuTu 直派给你（Muse 总经理）本人执行。"
        : `董事长 MuTu 直派给 ${targetName}。你负责真实转交并验收：按你记忆里的真实通道联系 ${targetName}（OpenClaw 走 Mac 上 openclaw agent 当前会话、DeepSeek Harness 走 ask-black、Codex 走 Mac 上 codex exec、Minis 走 ask-minis 且先确认在线），把任务原样交代清楚，等它真实回复/做完再汇报。通道不通就明确报失败原因，绝不编造对方的结果。`;
  const message = [
    `【AI 打工团队办公室 · 真实派单 #${dispatch.id}】`,
    route,
    `任务内容：${dispatch.task}`,
    "执行要求：这是真实指令，必须真实做事，不要假装、不要只回一句收到。先调用 reportDispatchResult 回写 outcome=running、result 写明已接单及正在转交/执行谁；做完后调用 reportDispatchResult 回写 outcome=done、result 写证据摘要（关键数据/文件路径/耗时/验证结果，简洁但具体）；做不成或通道不通则 outcome=failed、result 写清失败原因和已尝试的办法。result 控制在 1500 字内。",
  ].join("\n");
  const spawned = await ctx.agent.spawnTask(message, {
    expectsAction: "reportDispatchResult",
    dedupeKey: `office-dispatch-${dispatch.id}-${Date.now()}`,
  });
  if (spawned.ok) {
    await db
      .update(schema.dispatches)
      .set({ state: "queued", agentTaskId: spawned.taskId, updatedAt: new Date() })
      .where(eq(schema.dispatches.id, dispatch.id));
    await refreshMemberStatus(ctx, dispatch.memberKey);
    return { ok: true, state: "queued" as const };
  }
  await db
    .update(schema.dispatches)
    .set({
      state: "failed",
      result: `派单下发失败：${spawned.error}`,
      updatedAt: new Date(),
    })
    .where(eq(schema.dispatches.id, dispatch.id));
  await refreshMemberStatus(ctx, dispatch.memberKey);
  return { ok: false, state: "failed" as const };
}

async function loadState(ctx: Ctx) {
  await ensureSeed(ctx);
  const db = ctx.db<typeof schema>();
  // 对账：agent 任务已结束但没回写时，按真实生命周期修正状态
  const activeRows = await db.select().from(schema.dispatches);
  for (const row of activeRows) {
    if ((row.state === "queued" || row.state === "running") && row.agentTaskId) {
      try {
        const status = await ctx.agent.status(row.agentTaskId);
        if (status.status === "failed") {
          await db
            .update(schema.dispatches)
            .set({
              state: "failed",
              result: row.result ?? `执行任务失败：${status.failureReason ?? status.statusMessage ?? "未知原因"}`,
              updatedAt: new Date(),
            })
            .where(eq(schema.dispatches.id, row.id));
          await refreshMemberStatus(ctx, row.memberKey);
        } else if (status.status === "completed" && status.returnContractStatus !== "satisfied") {
          await db
            .update(schema.dispatches)
            .set({
              state: "failed",
              result: row.result ?? "执行任务已结束但未回写结果，按未完成处理，可重试派单。",
              updatedAt: new Date(),
            })
            .where(eq(schema.dispatches.id, row.id));
          await refreshMemberStatus(ctx, row.memberKey);
        } else if (status.status === "running" && row.state === "queued") {
          await db
            .update(schema.dispatches)
            .set({ state: "running", updatedAt: new Date() })
            .where(eq(schema.dispatches.id, row.id));
          await refreshMemberStatus(ctx, row.memberKey);
        }
      } catch {
        // 状态查询失败不影响读取
      }
    }
  }
  // 成员状态以进行中的真实派单为准：无派单却标着思考/执行的（旧手动状态）回自由活动
  for (const seed of TEAM_SEED) await refreshMemberStatus(ctx, seed.key);
  const memberRows = await db.select().from(schema.members).orderBy(asc(schema.members.sort));
  const dispatchRows = await db
    .select()
    .from(schema.dispatches)
    .orderBy(desc(schema.dispatches.id))
    .limit(200);
  const noteRows = await db
    .select()
    .from(schema.notes)
    .orderBy(asc(schema.notes.sort), asc(schema.notes.id));
  const settingRows = await db.select().from(schema.settings);
  const settingMap = new Map(settingRows.map((r) => [r.key, r.value]));
  return {
    settings: {
      scene: settingMap.get("scene") === "beach" ? ("beach" as const) : ("office" as const),
      themeMode:
        settingMap.get("themeMode") === "day" ? ("day" as const)
        : settingMap.get("themeMode") === "night" ? ("night" as const)
        : ("auto" as const),
      viewMode: settingMap.get("viewMode") === "patrol" ? ("patrol" as const) : ("panorama" as const),
      selectedKey: settingMap.get("selectedKey") ?? "muse",
      tab: (["team", "dispatch", "standard", "prompt"] as const).includes(
        settingMap.get("tab") as "team",
      ) ? (settingMap.get("tab") as "team" | "dispatch" | "standard" | "prompt") : ("team" as const),
    },
    members: memberRows.map((m) => ({
      key: m.key,
      name: m.name,
      title: m.title,
      roleDesc: m.roleDesc,
      whenDispatch: m.whenDispatch,
      saveQuota: m.saveQuota,
      color: m.color,
      status: m.status,
      completed: m.completed,
      quotaPercent: m.quotaPercent,
    })),
    dispatches: dispatchRows.map((d) => ({
      id: d.id,
      memberKey: d.memberKey,
      task: d.task,
      done: d.done === 1,
      state: d.state,
      via: d.via,
      result: d.result,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    notes: noteRows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body })),
  };
}

const stateResponse = z.object({
  members: z.array(memberOut),
  dispatches: z.array(dispatchOut),
  notes: z.array(noteOut),
  settings: z.object({
    scene: z.enum(["office", "beach"]),
    themeMode: z.enum(["auto", "day", "night"]),
    viewMode: z.enum(["panorama", "patrol"]),
    selectedKey: z.string(),
    tab: z.enum(["team", "dispatch", "standard", "prompt"]),
  }),
});

export const Actions = {
  getState: defineAction({
    description: "读取办公室全部状态：Muse、OpenClaw、DeepSeek Harness、Codex、Minis 的状态/完成数/额度，派活记录，团队标准与提示词。",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx): Promise<z.infer<typeof stateResponse>> {
      return loadState(ctx);
    },
  }),

  setStatus: defineAction({
    description: "手动设置成员在无派活时的状态（自由活动/休息）；思考/工作由真实派活进度自动驱动，有进行中派活时不可改。key 取 muse、xiaohong(OpenClaw)、xiaohei(DeepSeek Harness)、codex、minis。",
    request: z.object({ key: z.string().min(1), status: z.enum(["idle", "rest"]) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.dispatches)
        .where(eq(schema.dispatches.memberKey, args.key));
      const busy = rows.some((d) => d.state === "queued" || d.state === "running");
      if (busy) throw new Error("有进行中的真实派活，状态由进度决定，完成后再改");
      await db
        .update(schema.members)
        .set({ status: args.status })
        .where(eq(schema.members.key, args.key));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setQuota: defineAction({
    description: "设置某位成员的剩余额度百分比（0-100），传 null 清除。",
    request: z.object({
      key: z.string().min(1),
      quotaPercent: z.number().int().min(0).max(100).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.members)
        .set({ quotaPercent: args.quotaPercent })
        .where(eq(schema.members.key, args.key));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addDispatch: defineAction({
    description: "真实派单：董事长直派（via=direct）或经 Muse 总经理转派（via=manager），下发 agent 任务真实执行/转交，结果回写到派活记录。",
    request: z.object({
      memberKey: z.string().min(1),
      task: z.string().trim().min(1, "任务内容不能为空").max(500),
      via: z.enum(["direct", "manager"]).default("direct"),
    }),
    response: z.object({ ok: z.boolean(), id: z.number(), state: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.dispatches)
        .values({
          memberKey: args.memberKey,
          task: args.task,
          via: args.via,
          state: "queued",
          result: args.via === "manager" ? "已下发总经理，等待拆解转派…" : "已下发，等待接单…",
        })
        .returning();
      const id = inserted?.id ?? 0;
      const launched = await launchDispatch(ctx, {
        id, memberKey: args.memberKey, task: args.task, via: args.via,
      });
      ctx.invalidateQueries();
      return { ok: launched.ok, id, state: launched.state };
    },
  }),

  reportDispatchResult: defineAction({
    description: "执行 agent 回写派单进度：running=已接单执行中，done=已完成附证据摘要，failed=失败附原因；actualMemberKey 为经总经理转派后的实际执行人。",
    request: z.object({
      id: z.number().int().positive(),
      outcome: z.enum(["running", "done", "failed"]),
      result: z.string().trim().min(1).max(4000),
      actualMemberKey: z.string().min(1).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.dispatches)
        .where(eq(schema.dispatches.id, args.id))
        .limit(1);
      if (!row) return { ok: false };
      const memberKey = args.actualMemberKey ?? row.memberKey;
      if (args.outcome === "done" && row.state !== "done") {
        await db
          .update(schema.members)
          .set({ completed: sql`${schema.members.completed} + 1` })
          .where(eq(schema.members.key, memberKey));
      }
      await db
        .update(schema.dispatches)
        .set({
          memberKey,
          state: args.outcome,
          done: args.outcome === "done" ? 1 : 0,
          result: args.result,
          updatedAt: new Date(),
        })
        .where(eq(schema.dispatches.id, args.id));
      await refreshMemberStatus(ctx, row.memberKey);
      if (memberKey !== row.memberKey) await refreshMemberStatus(ctx, memberKey);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  retryDispatch: defineAction({
    description: "重试一笔失败的派单，重新真实下发执行。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), state: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.dispatches)
        .where(eq(schema.dispatches.id, args.id))
        .limit(1);
      if (!row) return { ok: false, state: "failed" };
      await db
        .update(schema.dispatches)
        .set({ state: "queued", done: 0, result: "已重新下发，等待接单…", updatedAt: new Date() })
        .where(eq(schema.dispatches.id, args.id));
      const launched = await launchDispatch(ctx, {
        id: row.id, memberKey: row.memberKey, task: row.task, via: row.via,
      });
      ctx.invalidateQueries();
      return { ok: launched.ok, state: launched.state };
    },
  }),

  toggleDispatch: defineAction({
    description: "标记一笔派活完成/未完成；完成时该成员完成数 +1，且无其他未完成派活时回到待命中（自由活动）；取消完成则回工作中。",
    request: z.object({ id: z.number().int().positive(), done: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.dispatches)
        .where(eq(schema.dispatches.id, args.id))
        .limit(1);
      if (!row) return { ok: false };
      await db
        .update(schema.dispatches)
        .set({
          done: args.done ? 1 : 0,
          state: args.done ? "done" : "manual",
          updatedAt: new Date(),
        })
        .where(eq(schema.dispatches.id, args.id));
      if (args.done && row.done === 0) {
        await db
          .update(schema.members)
          .set({ completed: sql`${schema.members.completed} + 1` })
          .where(eq(schema.members.key, row.memberKey));
      }
      await refreshMemberStatus(ctx, row.memberKey);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteDispatch: defineAction({
    description: "删除一笔派活记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.dispatches).where(eq(schema.dispatches.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveNote: defineAction({
    description: "新增或修改一条团队标准/提示词（带 id 为修改）。",
    request: z.object({
      id: z.number().int().positive().optional(),
      kind: z.enum(["standard", "prompt"]),
      title: z.string().trim().min(1, "标题不能为空").max(60),
      body: z.string().trim().min(1, "内容不能为空").max(1000),
    }),
    response: z.object({ ok: z.boolean(), id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db
          .update(schema.notes)
          .set({ title: args.title, body: args.body })
          .where(eq(schema.notes.id, args.id));
        ctx.invalidateQueries();
        return { ok: true, id: args.id };
      }
      const [inserted] = await db
        .insert(schema.notes)
        .values({ kind: args.kind, title: args.title, body: args.body, sort: 99 })
        .returning();
      ctx.invalidateQueries();
      return { ok: true, id: inserted?.id ?? 0 };
    },
  }),

  saveSetting: defineAction({
    description: "保存界面设置到服务端（场景/明暗/全景跟随/选中成员/页签），刷新隔天重开不还原，不靠浏览器缓存。",
    request: z.object({
      scene: z.enum(["office", "beach"]).optional(),
      themeMode: z.enum(["auto", "day", "night"]).optional(),
      viewMode: z.enum(["panorama", "patrol"]).optional(),
      selectedKey: z.string().min(1).max(32).optional(),
      tab: z.enum(["team", "dispatch", "standard", "prompt"]).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const entries: [string, string][] = [];
      if (args.scene) entries.push(["scene", args.scene]);
      if (args.themeMode) entries.push(["themeMode", args.themeMode]);
      if (args.viewMode) entries.push(["viewMode", args.viewMode]);
      if (args.selectedKey) entries.push(["selectedKey", args.selectedKey]);
      if (args.tab) entries.push(["tab", args.tab]);
      for (const [key, value] of entries) {
        await db
          .insert(schema.settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteNote: defineAction({
    description: "删除一条团队标准/提示词。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.notes).where(eq(schema.notes.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
