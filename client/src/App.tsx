import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  BedDouble, Brain, Building2, Check, ClipboardList, Coffee, Copy,
  Crosshair, Footprints, Loader2, Maximize, MessageSquare, Minus, Moon, Pencil, Pin, Plus, RotateCcw, Send,
  Sun, SunMoon, Trash2, TriangleAlert, Trophy, Users, X, Zap
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { BEAR_INFO, FISH_CREW, Office3D, SCENE_REGISTRY, type MemberStatus, type SceneId, type SceneTheme, type TapTarget, type ZoomAction } from "./Office3D";
import museAvatar from "./assets/avatars/muse.png";
import xiaohongAvatar from "./assets/avatars/xiaohong.png";
import xiaoheiAvatar from "./assets/avatars/xiaohei.png";
import codexAvatar from "./assets/avatars/codex.png";
import minisAvatar from "./assets/avatars/minis.png";
import chairmanAvatar from "./assets/avatars/chairman.png";

/** 成员头像：本人 3D 模型头部特写渲染图 */
const MEMBER_AVATAR: Record<string, string> = {
  muse: museAvatar, xiaohong: xiaohongAvatar, xiaohei: xiaoheiAvatar,
  codex: codexAvatar, minis: minisAvatar,
};

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Member = State["members"][number];
type Dispatch = State["dispatches"][number];
type Note = State["notes"][number];
type Tab = "team" | "dispatch" | "standard" | "prompt";
type Via = "direct" | "manager";

const STATUS_META: Record<MemberStatus, { label: string; color: string }> = {
  idle: { label: "自由活动", color: "#007aff" },
  thinking: { label: "接单思考中", color: "#c93400" },
  working: { label: "执行中", color: "#248a3d" },
  rest: { label: "休息", color: "#8e8e93" },
};
/* 状态点语义色：休息灰 / 休闲绿 / 做事蓝 / 上楼收指令紫 / 等指令金 / 打招呼串门粉 / 运动橙 */
function activityColor(activity: string | undefined, status: MemberStatus): string {
  const a = activity ?? "";
  if (/等董事长指令|等指令/.test(a)) return "#c9a355";
  if (/上楼|收指令|听令路上|去董事长面前/.test(a)) return "#7c5cff";
  if (/打招呼|串门|递咖啡|碰头|请教|对齐|庆祝/.test(a)) return "#ff6482";
  if (/运动|跑步|拉伸|健身/.test(a)) return "#f08c1e";
  if (/休息|沙发|躺平/.test(a) || status === "rest") return "#30d158"; // 休息=休闲，统一绿色
  if (/工作|执行|思考|工位/.test(a) || status === "working" || status === "thinking") return "#007aff";
  return "#30d158";
}
/* 董事长状态点：喝茶金 / 雪茄橙 / 巡视紫 / 伸展绿 */
function chairmanActivityColor(activity: string | undefined): string {
  const a = activity ?? "";
  if (/雪茄/.test(a)) return "#f08c1e";
  if (/视察|巡视|踱步|散步|回二楼|起身/.test(a)) return "#7c5cff";
  if (/伸展|活动/.test(a)) return "#30d158";
  return "#c9a355";
}
const DISPATCH_STATE_META: Record<Dispatch["state"], { label: string; color: string }> = {
  queued: { label: "已下发 · 排队接单", color: "#c93400" },
  running: { label: "执行中", color: "#248a3d" },
  done: { label: "已完成", color: "#248a3d" },
  failed: { label: "失败", color: "#d70015" },
  manual: { label: "待处理", color: "#8e8e93" },
};

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso));
}

function Avatar({ member, size = 36 }: { member: Member; size?: number }) {
  const src = MEMBER_AVATAR[member.key];
  if (src) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-medium text-white"
      style={{
        width: size, height: size, fontSize: size * 0.42,
        background: member.color,
      }}
    >
      {member.name.slice(0, 1)}
    </span>
  );
}

/** 状态滚动屏：固定 3 排窗口，内容从下往上连续滚动循环；按下暂停。 */
function StatusTicker({ items }: { items: { color: string; name: string; text: string }[] }) {
  const [paused, setPaused] = useState(false);
  const list = (hidden: boolean) => (
    <div aria-hidden={hidden || undefined}>
      {items.map((item, i) => (
        <div key={i} className="flex h-[22px] items-center gap-1.5 px-3 text-xs leading-[22px]">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} aria-hidden />
          {item.name && <span className="shrink-0 font-medium text-[var(--text)]">{item.name}</span>}
          <span className="truncate text-[var(--dim)]">{item.text}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div
      aria-label="全员状态滚动屏，按下暂停"
      className="h-[74px] overflow-hidden bg-[var(--surface)] py-1"
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerLeave={() => setPaused(false)}
      onPointerCancel={() => setPaused(false)}
    >
      <div
        className="ticker-track"
        style={{
          animationDuration: `${Math.max(items.length, 1) * 2.4}s`,
          animationPlayState: paused ? "paused" : "running",
        }}
      >
        {list(false)}
        {list(true)}
      </div>
    </div>
  );
}

function ViaToggle({ via, setVia, memberName }: {
  via: Via; setVia: (v: Via) => void; memberName: string;
}) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="派单方式">
      <button
        type="button"
        aria-pressed={via === "direct"}
        onClick={() => setVia("direct")}
        className={`rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
          via === "direct" ? "bg-[var(--sel-bg)] text-[var(--sel-text)]" : "bg-[var(--soft)] text-[var(--dim)]"
        }`}
      >
        董事长直派
        <span className={`block text-xs font-normal ${via === "direct" ? "opacity-70" : ""}`}>
          直接指派 {memberName} 执行
        </span>
      </button>
      <button
        type="button"
        aria-pressed={via === "manager"}
        onClick={() => setVia("manager")}
        className={`rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
          via === "manager" ? "bg-[var(--sel-bg)] text-[var(--sel-text)]" : "bg-[var(--soft)] text-[var(--dim)]"
        }`}
      >
        经总经理派
        <span className={`block text-xs font-normal ${via === "manager" ? "opacity-70" : ""}`}>
          Muse 拆解转派并验收
        </span>
      </button>
    </div>
  );
}

function FishAvatar({ specKey }: { specKey: string }) {
  const spec = FISH_CREW.find((f) => f.key === specKey) ?? FISH_CREW[0]!;
  return (
    <svg width="52" height="52" viewBox="0 0 64 64" role="img" aria-label={`${spec.name} 头像`} className="shrink-0">
      <rect x="14" y="4" width="36" height="56" rx="18" fill={spec.body} />
      <path d="M14 42h36v6a18 12 0 0 1-36 0z" fill={spec.shirt} />
      <circle cx="25" cy="24" r="6.5" fill="#fff" />
      <circle cx="39" cy="24" r="6.5" fill="#fff" />
      <path d="M18.5 24a6.5 6.5 0 0 1 13 0z" fill={spec.lid} />
      <path d="M32.5 24a6.5 6.5 0 0 1 13 0z" fill={spec.lid} />
      <circle cx="26.5" cy="26" r="2.4" fill="#14181d" />
      <circle cx="40.5" cy="26" r="2.4" fill="#14181d" />
      <ellipse cx="32" cy="37" rx="8.5" ry="4.2" fill={spec.lip} />
      <line x1="25" y1="37" x2="39" y2="37" stroke="#3a2a22" strokeWidth="1.6" />
    </svg>
  );
}

function BearAvatar() {
  return (
    <svg width="52" height="52" viewBox="0 0 64 64" role="img" aria-label="熊哥头像" className="shrink-0">
      <circle cx="16" cy="15" r="8" fill="#5b3a24" />
      <circle cx="48" cy="15" r="8" fill="#5b3a24" />
      <circle cx="16" cy="15" r="4" fill="#d9b48c" />
      <circle cx="48" cy="15" r="4" fill="#d9b48c" />
      <circle cx="32" cy="34" r="24" fill="#5b3a24" />
      <ellipse cx="32" cy="44" rx="11" ry="8" fill="#d9b48c" />
      <ellipse cx="32" cy="40" rx="4.6" ry="3.2" fill="#191210" />
      <rect x="10" y="22" width="19" height="12" rx="5" fill="#0a0c10" />
      <rect x="35" y="22" width="19" height="12" rx="5" fill="#0a0c10" />
      <rect x="28" y="25" width="8" height="3.4" fill="#0a0c10" />
      <line x1="16" y1="33" x2="20" y2="24" stroke="#f0cf82" strokeWidth="2.4" />
      <line x1="41" y1="33" x2="45" y2="24" stroke="#f0cf82" strokeWidth="2.4" />
    </svg>
  );
}

const MEMBER_QUICK: Record<string, string[]> = {
  muse: ["查一下全员状态并汇报", "拆一下本周任务并分派验收", "复盘最近失败的派单"],
  xiaohong: ["查 Surge 三端状态并报延迟", "巡检 Mac 四大金刚状态"],
  xiaohei: ["深挖一个复杂问题根因", "把最近的异常逐层排查"],
  codex: ["改一个仓库问题并跑测试", "审查最近的代码改动"],
  minis: ["手机端查一下心跳状态", "同步主控端最新情况"],
};

function DialogueSheet({
  dialogue, members, activity, dispatches, dispatching, onClose, onSend, onBubble, onRest,
}: {
  dialogue: TapTarget & { nonce: number };
  members: Member[];
  activity?: string;
  dispatches: Dispatch[];
  dispatching: boolean;
  onClose: () => void;
  onSend: (memberKey: string, task: string, via: Via, notice?: string) => void;
  onBubble: (key: string, text: string) => void;
  onRest: (key: string) => void;
}) {
  const [task, setTask] = useState("");
  const [via, setVia] = useState<Via>("direct");
  const [pick, setPick] = useState("muse");
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<{ from: "me" | "them"; text: string }[]>([
    { from: "them", text: dialogue.line },
  ]);
  const member = members.find((m) => m.key === dialogue.key);
  const fish = FISH_CREW.find((f) => f.key === dialogue.key);
  const title = dialogue.kind === "member" ? (member?.title ?? "")
    : dialogue.kind === "chairman" ? "宇宙无敌帅神集团 · 董事长"
    : dialogue.kind === "fish" ? (fish?.title ?? "鱼鱼小队")
    : BEAR_INFO.title;
  const quick = dialogue.kind === "member" ? (MEMBER_QUICK[dialogue.key] ?? [])
    : dialogue.kind === "chairman" ? ["查一下全员状态并汇报", "安排本周任务并验收", "复盘最近失败的派单"]
    : dialogue.kind === "fish" ? ["提醒大家喝水休息", "巡逻一圈汇报办公室状态", "喊大家集合开晨会"]
    : ["巡逻办公室汇报安全", "盯着茶水间别断咖啡", "护送 Muse 上楼见董事长"];
  const targetKey = dialogue.kind === "member" ? dialogue.key
    : dialogue.kind === "chairman" ? pick : "muse";
  const targetName = members.find((m) => m.key === targetKey)?.name ?? "";
  const myDispatches = member ? dispatches.filter((d) => d.memberKey === member.key) : [];
  const openDispatch = myDispatches.find((d) => d.state === "queued" || d.state === "running");
  const latestDispatch = myDispatches[0];
  const statusText = dialogue.kind === "member" && member
    ? `${activity ?? STATUS_META[member.status].label} · 已完成 ${member.completed} 件`
    : dialogue.kind === "chairman" ? `${activity ?? "二楼办公室喝茶中"} · 全员听令`
    : dialogue.kind === "fish" ? "一楼左前角迎宾中"
    : "办公室巡逻中";

  const reply = (text: string) => {
    setMessages((prev) => [...prev.slice(-7), { from: "them" as const, text }]);
    onBubble(dialogue.key, text);
  };
  /* 快捷聊：回复基于真实状态/派活记录，同时进头顶气泡和对话卡 */
  const chat = (question: string) => {
    setMessages((prev) => [...prev.slice(-7), { from: "me" as const, text: question }]);
    if (dialogue.kind === "chairman") {
      const busy = members.filter((m) => m.status === "working" || m.status === "thinking");
      const done = members.reduce((sum, m) => sum + m.completed, 0);
      reply(question.includes("休息")
        ? "我状态拉满，不累。喝茶雪茄巡视轮着来，倒是你也歇会儿。"
        : `全员 ${members.length} 人，${busy.length} 人执行中，累计完成 ${done} 件。${busy.length ? `正在干活：${busy.map((m) => m.name).join("、")}。` : "现在没人接单，点谁谁到我面前听令。"}`);
      return;
    }
    if (dialogue.kind === "fish" || dialogue.kind === "bear") {
      reply(question.includes("休息")
        ? "收到！我这就喊大家轮流歇会儿，董事长放心。"
        : question.includes("拍板")
          ? "暂时没有要拍板的，办公室一切正常。"
          : dialogue.kind === "fish"
            ? "迎宾中，谁来都先过我这关。办公室风平浪静。"
            : "巡逻中，茶水间、杂物间、厕所都安全，董事长放心。");
      return;
    }
    if (!member) return;
    if (question.includes("休息")) {
      if (member.status === "working" || member.status === "thinking") {
        reply(`谢谢董事长，我手头还有活（${openDispatch?.task ?? "执行中"}），干完再休息。`);
      } else if (member.status === "rest") {
        reply("我已经在休息啦，谢谢董事长关心。");
      } else {
        onRest(member.key);
        reply("谢谢董事长，我去沙发休息一下，有事随时喊我。");
      }
      return;
    }
    if (question.includes("拍板")) {
      const failed = myDispatches.find((d) => d.state === "failed");
      reply(failed
        ? `有一笔失败的派单需要您拍板：「${failed.task}」，原因在派活记录里。`
        : openDispatch
          ? `暂时不用拍板，我正在处理「${openDispatch.task}」，有结果马上汇报。`
          : "暂时没有需要拍板的，我随时待命。");
      return;
    }
    if (question.includes("进度")) {
      reply(openDispatch
        ? `正在${openDispatch.state === "queued" ? "排队接单" : "执行"}：「${openDispatch.task}」，${openDispatch.result ?? "进度实时更新中"}。`
        : latestDispatch
          ? `最近一笔「${latestDispatch.task}」${DISPATCH_STATE_META[latestDispatch.state].label}，累计完成 ${member.completed} 件。`
          : `还没接过单，累计完成 ${member.completed} 件，董事长尽管派活。`);
      return;
    }
    reply(openDispatch
      ? `忙着「${openDispatch.task}」呢，${activity ?? "执行中"}。`
      : `现在${activity ?? STATUS_META[member.status].label}，没接单，董事长有活尽管派。`);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!task.trim()) {
      setError("先写指令内容再下达");
      return;
    }
    setError("");
    const text = task.trim();
    setMessages((prev) => [...prev.slice(-7), { from: "me" as const, text }]);
    if (dialogue.kind === "fish" || dialogue.kind === "bear") {
      onSend("muse", `【${dialogue.name}传话】${text}`, "direct",
        `${dialogue.name} 已传话给 Muse 总经理，真实下发执行`);
      reply("收到！我这就传话给 Muse 总经理，真实下发执行。");
    } else {
      onSend(targetKey, text, targetKey === "muse" ? "direct" : via);
      reply(dialogue.kind === "chairman"
        ? `好，安排 ${targetName} 去办，我盯着验收。`
        : "收到，董事长，马上办。进度在派活记录里实时更新。");
    }
    setTask("");
  };

  return (
    <div
      role="dialog"
      aria-label={`与${dialogue.name}对话下指令`}
      className="fixed inset-x-3 bottom-24 z-30 mx-auto max-h-[72dvh] max-w-xl overflow-y-auto rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-start gap-3">
        {dialogue.kind === "fish" ? <FishAvatar specKey={dialogue.key} />
          : dialogue.kind === "bear" ? <BearAvatar />
          : dialogue.kind === "chairman" ? (
            <img
              src={chairmanAvatar}
              alt=""
              aria-hidden
              className="shrink-0 rounded-full object-cover"
              style={{ width: 52, height: 52 }}
            />
          ) : member ? <Avatar member={member} size={52} /> : null}
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-medium leading-tight">{dialogue.name}</h2>
          <p className="text-xs text-[var(--dim)]">{title}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--dim)]">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: member ? activityColor(activity, member.status) : "#c9a355" }}
              aria-hidden
            />
            {statusText}
          </p>
        </div>
        <button
          type="button"
          aria-label="结束对话"
          onClick={onClose}
          className="shrink-0 rounded-full bg-[var(--soft)] px-3 py-1.5 text-xs font-medium text-[var(--dim)]"
        >
          结束
        </button>
      </div>

      <div className="mt-3 space-y-1.5" aria-label="对话记录" aria-live="polite">
        {messages.map((msg, i) => (
          <div key={i} className={msg.from === "me" ? "flex justify-end" : "flex justify-start"}>
            <p className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
              msg.from === "me"
                ? "rounded-br-md bg-[#2e4a3f] text-white"
                : "rounded-tl-md bg-[var(--soft)] text-[var(--text)]"
            }`}>
              {msg.text}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="快捷聊">
        {["最近忙什么？", "汇报一下进度", "有什么需要我拍板的？", "辛苦了，休息一下"].map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => chat(text)}
            className="rounded-full bg-[var(--soft)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition"
          >
            {text}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="快捷指令">
        {quick.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => setTask(text)}
            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--dim)] transition"
          >
            {text}
          </button>
        ))}
      </div>

      {dialogue.kind === "chairman" && (
        <div className="mt-3">
          <p className="text-sm font-medium">董事长指派给谁</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="选择被指派成员">
            {members.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={pick === m.key}
                onClick={() => setPick(m.key)}
                className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-sm font-medium transition ${
                  pick === m.key ? "border-[#007aff] bg-[var(--surface)]" : "border-transparent bg-[var(--soft)] text-[var(--dim)]"
                }`}
              >
                <Avatar member={m} size={22} />
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={submit} className="mt-3">
        <label htmlFor="dialogue-task" className="text-sm font-medium">
          {dialogue.kind === "fish" || dialogue.kind === "bear"
            ? `让${dialogue.name}传话给 Muse 总经理`
            : `对${dialogue.name}说…（下指令真实派单）`}
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="dialogue-task"
            aria-label="指令内容"
            value={task}
            {...FIELDS.addDispatch.task}
            onChange={(e) => setTask(e.target.value)}
            placeholder={`对${dialogue.name}说…`}
            className="min-w-0 flex-1 rounded-full bg-[var(--soft)] px-4 py-2.5 text-[16px] text-[var(--text)] outline-none"
          />
          <button
            type="submit"
            disabled={dispatching}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#2e4a3f] px-4 py-2.5 text-sm font-medium text-white transition disabled:opacity-50"
          >
            {dispatching ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />}
            发送
          </button>
        </div>
        {targetKey !== "muse" && dialogue.kind !== "fish" && dialogue.kind !== "bear" && (
          <ViaToggle via={via} setVia={setVia} memberName={targetName} />
        )}
        {error && <p role="alert" className="mt-1 text-sm text-[#d70015]">{error}</p>}
      </form>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
    refetchInterval: (query) =>
      query.state.data?.dispatches.some((d) => d.state === "queued" || d.state === "running")
        ? 4000
        : false,
  });
  const [tab, setTab] = useState<Tab>("team");
  const [selectedKey, setSelectedKey] = useState("muse");
  const [viewMode, setViewMode] = useState<"panorama" | "patrol">("panorama");
  // 场景/明暗设置存服务端 DB（saveSetting），不靠浏览器缓存，重开不丢
  const [sceneId, setSceneId] = useState<SceneId>("office");
  const saveSetting = useMutation({
    mutationFn: (args: {
      scene?: SceneId; themeMode?: "auto" | SceneTheme;
      viewMode?: "panorama" | "patrol"; selectedKey?: string; tab?: Tab;
    }) => api.saveSetting(args),
  });
  const switchScene = (id: SceneId) => {
    setSceneId(id);
    saveSetting.mutate({ scene: id });
    const def = SCENE_REGISTRY.find((d) => d.id === id);
    showNotice(id === "beach"
      ? "全公司去沙滩，场景加载中，稍等几秒"
      : `回到${def?.label ?? "办公室"}，继续干活`);
  };
  const selectMember = (key: string) => {
    setSelectedKey(key);
    saveSetting.mutate({ selectedKey: key });
  };
  const switchViewMode = (mode: "panorama" | "patrol") => {
    setViewMode(mode);
    saveSetting.mutate({ viewMode: mode });
  };
  const switchTab = (next: Tab) => {
    setTab(next);
    saveSetting.mutate({ tab: next });
  };
  // 自动 = 跟随手机系统外观（prefers-color-scheme），实时监听系统切换；
  // 手机浅色=日间、深色=夜间亮灯。手动日间/夜间可覆盖，选自动恢复跟随。
  const [themeMode, setThemeMode] = useState<"auto" | SceneTheme>("auto");
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== "undefined"
      && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const autoTheme: SceneTheme = systemDark ? "night" : "day";
  const sceneTheme: SceneTheme = themeMode === "auto" ? autoTheme : themeMode;
  const [dialogue, setDialogue] = useState<(TapTarget & { nonce: number }) | null>(null);
  const [summonEvent, setSummonEvent] = useState<{ key: string; nonce: number } | null>(null);
  const [bubbleEvent, setBubbleEvent] = useState<{ key: string; text: string; nonce: number } | null>(null);
  const [zoomEvent, setZoomEvent] = useState<{ action: ZoomAction; nonce: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const nonceRef = useRef(0);
  const nextNonce = () => Date.now() * 1000 + (nonceRef.current = (nonceRef.current + 1) % 1000);
  const [activities, setActivities] = useState<Record<string, string>>({});
  const [dispatchEvent, setDispatchEvent] = useState<{
    key: string; task: string; via: Via; nonce: number;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | undefined>(undefined);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 4600);
  }, []);
  const onActivities = useCallback((next: Record<string, string>) => {
    setActivities((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, []);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onError = (e: unknown) => showNotice(e instanceof Error ? e.message : "操作失败，再试一次");

  const setStatus = useMutation({
    mutationFn: (args: { key: string; status: "idle" | "rest" }) => api.setStatus(args),
    onSuccess: invalidate, onError,
  });
  const setQuota = useMutation({
    mutationFn: (args: { key: string; quotaPercent: number | null }) => api.setQuota(args),
    onSuccess: () => { invalidate(); showNotice("额度已保存"); }, onError,
  });
  const addDispatch = useMutation({
    mutationFn: (args: { memberKey: string; task: string; via: Via; notice?: string }) =>
      api.addDispatch({ memberKey: args.memberKey, task: args.task, via: args.via }),
    onSuccess: (result, args) => {
      invalidate();
      setDispatchEvent({ key: args.memberKey, task: args.task, via: args.via, nonce: nextNonce() });
      const name = state.data?.members.find((m) => m.key === args.memberKey)?.name ?? "";
      showNotice(
        result.ok
          ? args.notice
            ?? (args.via === "manager"
              ? `董事长发话：Muse 总经理安排 ${name}，已真实下发`
              : `董事长指派 ${name}，已真实下发执行`)
          : "派单下发失败，看派活记录里的原因",
      );
    },
    onError,
  });
  const retryDispatch = useMutation({
    mutationFn: (id: number) => api.retryDispatch({ id }),
    onSuccess: () => { invalidate(); showNotice("已重新下发执行"); },
    onError,
  });
  const toggleDispatch = useMutation({
    mutationFn: (args: { id: number; done: boolean }) => api.toggleDispatch(args),
    onSuccess: (_data, args) => {
      invalidate();
      if (args.done) showNotice("已确认完成");
    },
    onError,
  });
  const deleteDispatch = useMutation({
    mutationFn: (id: number) => api.deleteDispatch({ id }),
    onSuccess: invalidate, onError,
  });
  const saveNote = useMutation({
    mutationFn: (args: { id?: number; kind: "standard" | "prompt"; title: string; body: string }) =>
      api.saveNote(args),
    onSuccess: () => { invalidate(); showNotice("已保存"); }, onError,
  });
  const deleteNote = useMutation({
    mutationFn: (id: number) => api.deleteNote({ id }),
    onSuccess: invalidate, onError,
  });

  const data = state.data;
  const appliedSettings = useRef(false);
  useEffect(() => {
    if (!data || appliedSettings.current) return;
    const st = data.settings;
    {
      appliedSettings.current = true;
      setSceneId(st.scene);
      setThemeMode(st.themeMode);
      setViewMode(st.viewMode);
      if (data.members.some((m) => m.key === st.selectedKey)) setSelectedKey(st.selectedKey);
      setTab(st.tab);
    }
  }, [data]);
  const selected: Member | undefined =
    data?.members.find((m) => m.key === selectedKey) ?? data?.members[0];

  const stats = useMemo(() => {
    if (!data) return { working: 0, leisure: 0, today: 0, open: 0, totalDone: 0 };
    const todayStr = new Date().toDateString();
    return {
      working: data.members.filter((m) => m.status === "working" || m.status === "thinking").length,
      leisure: data.members.filter((m) => m.status === "idle" || m.status === "rest").length,
      today: data.dispatches.filter((d) => new Date(d.createdAt).toDateString() === todayStr).length,
      open: data.dispatches.filter((d) => d.state === "queued" || d.state === "running").length,
      totalDone: data.members.reduce((sum, m) => sum + m.completed, 0),
    };
  }, [data]);

  const night = sceneTheme === "night";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-3 pb-28 sm:px-4">
        <section aria-label="团队战况" className="grid grid-cols-4 gap-2 pt-3">
          <StatBox icon={<Zap size={13} />} label="执行中" value={`${stats.working} 人`} color="#34c759" />
          <StatBox icon={<Coffee size={13} />} label="休闲中" value={`${stats.leisure} 人`} color="#007aff" />
          <StatBox icon={<ClipboardList size={13} />} label="进行中" value={`${stats.open} 笔`} color="#ff9500" />
          <StatBox icon={<Trophy size={13} />} label="已完成" value={`${stats.totalDone} 件`} color="#af52de" />
        </section>

        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">办公室开门中…</p>}
        {state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">加载失败</p>
            <button
              type="button"
              className="mt-3 rounded-full bg-[var(--sel-bg)] px-4 py-2 text-sm font-medium text-[var(--sel-text)]"
              onClick={() => state.refetch()}
            >
              重新加载
            </button>
          </div>
        )}

        {data && selected && (
          <div className={tab === "team" ? undefined : "hidden"} aria-hidden={tab !== "team"}>
            {/* 3D 办公室舞台 */}
            <section
              aria-label="3D 办公室实况"
              className="mt-3 overflow-hidden rounded-3xl"
              style={{
                background: sceneId === "beach"
                  ? night ? "#14344e" : "#cdeaf6"
                  : night ? "#242428" : "#e9e9ee",
              }}
            >
              {/* 控制钮工具行：不压画布，画布高度贴合场景比例，无空白段 */}
              <div className="flex flex-nowrap items-center gap-1 px-2.5 pb-2 pt-2.5">
              <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white py-1.5 pl-2 pr-2.5 text-[11px] font-medium text-black">
                <span className="live-dot h-2 w-2 rounded-full bg-[#30d158]" aria-hidden />
                {sceneId === "beach" ? "沙滩实况" : "办公室实况"}
                <span className="hidden font-normal text-[#6e6e73] sm:inline">
                  {stats.working} 执行 · {stats.leisure} 休闲
                </span>
              </div>

              <div className="ml-auto flex flex-nowrap items-center justify-end gap-1">
                <div className="flex overflow-hidden rounded-full bg-[#efeff4] p-0.5" role="group" aria-label="场景">
                  {SCENE_REGISTRY.map((def) => (
                    <button
                      key={def.id}
                      type="button"
                      aria-label={`切换到${def.label}场景`}
                      aria-pressed={sceneId === def.id}
                      className={`whitespace-nowrap rounded-full px-1.5 py-1 text-xs font-medium transition sm:px-3 sm:py-1.5 sm:text-sm ${
                        sceneId === def.id ? "bg-white text-black" : "text-[#3a3a3c]"
                      }`}
                      onClick={() => switchScene(def.id)}
                    >
                      {def.label}
                    </button>
                  ))}
                </div>
                <div className="contents">
                <button
                  type="button"
                  aria-label={
                    themeMode === "auto"
                      ? `自动亮灯中（当前${night ? "夜间亮灯" : "日间"}），点按切日间`
                      : themeMode === "day" ? "日间模式，点按切夜间亮灯" : "夜间亮灯模式，点按回自动"
                  }
                  aria-pressed={night}
                  onClick={() => {
                    const next = themeMode === "auto" ? "day" : themeMode === "day" ? "night" : "auto";
                    setThemeMode(next);
                    saveSetting.mutate({ themeMode: next });
                  }}
                  className="relative flex h-8 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-[#efeff4] px-1.5 text-[11px] font-medium text-black transition sm:h-9 sm:text-xs"
                >
                  {themeMode === "auto" ? <SunMoon size={16} aria-hidden />
                    : night ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
                  {themeMode === "auto" ? "自动" : night ? "亮灯" : "日间"}
                </button>
                <div className="flex overflow-hidden rounded-full bg-[#efeff4] p-0.5" role="group" aria-label="视角">
                  {([["panorama", "全景"], ["patrol", "跟随"]] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={viewMode === mode}
                      className={`whitespace-nowrap rounded-full px-1.5 py-1 text-xs font-medium transition sm:px-3.5 sm:py-1.5 sm:text-sm ${
                        viewMode === mode ? "bg-white text-black" : "text-[#3a3a3c]"
                      }`}
                      onClick={() => switchViewMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                </div>
              </div>
              </div>

              {/* 画布按场景投影比例（约 8:5）定高，填满不留空白、不裁切 */}
              <div className={`relative w-full ${sceneId === "beach" ? "aspect-[13/5]" : "aspect-[8/5]"}`}>
                <Office3D
                  members={data.members}
                  selectedKey={selected.key}
                  viewMode={viewMode}
                  sceneTheme={sceneTheme}
                  sceneId={sceneId}
                  dispatchEvent={dispatchEvent}
                  onSelect={selectMember}
                  onActivities={onActivities}
                  onTapCharacter={(target) => setDialogue({ ...target, nonce: nextNonce() })}
                  summonEvent={summonEvent}
                  bubbleEvent={bubbleEvent}
                  zoomEvent={zoomEvent}
                  onGuide={showNotice}
                  onZoomLevel={setZoomLevel}
                />
                {/* 缩放控制：放大很多倍到人物近景 / 缩小 / 回全景 / 聚焦选中成员 */}
                <div className="absolute right-2 top-2 flex flex-col items-center gap-1.5" role="group" aria-label="镜头缩放">
                  <button
                    type="button"
                    aria-label="放大镜头"
                    onClick={() => setZoomEvent({ action: "in", nonce: nextNonce() })}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition active:scale-95"
                  >
                    <Plus size={18} aria-hidden />
                  </button>
                  <span
                    aria-label={`当前放大 ${zoomLevel.toFixed(1)} 倍`}
                    className="rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur"
                  >
                    {zoomLevel.toFixed(1)}×
                  </span>
                  <button
                    type="button"
                    aria-label="缩小镜头"
                    onClick={() => setZoomEvent({ action: "out", nonce: nextNonce() })}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition active:scale-95"
                  >
                    <Minus size={18} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`聚焦${selected.name}近景`}
                    onClick={() => setZoomEvent({ action: "focusSelected", nonce: nextNonce() })}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition active:scale-95"
                  >
                    <Crosshair size={17} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label="回全景"
                    onClick={() => setZoomEvent({ action: "reset", nonce: nextNonce() })}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition active:scale-95"
                  >
                    <Maximize size={16} aria-hidden />
                  </button>
                </div>
                <p className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur">
                  点地面引导走动 · 捏合/双击放大 · 放大后拖动看细节
                </p>
              </div>

              <StatusTicker
                items={[
                  {
                    color: chairmanActivityColor(activities.chairman), name: "董事长 MuTu",
                    text: `${activities.chairman ?? (sceneId === "beach" ? "沙滩喝茶看海中" : "二楼办公室喝茶中")} · 点任意成员到面前听令`,
                  },
                  ...data.members.map((m) => ({
                    color: activityColor(activities[m.key], m.status), name: m.name,
                    text: activities[m.key] ?? STATUS_META[m.status].label,
                  })),
                  { color: "#f5c518", name: "鱼鱼小队", text: "左前角小迎宾 · 见人主动招呼" },
                  { color: "#e3b83c", name: "熊哥", text: "小熊保镖巡逻 · 见人让路敬礼" },
                  { color: "#c7c7cc", name: "", text: "点地面箭头引导选中成员走动 · 捏合/双击放大很多倍看细节 · 点人物气泡对话上楼听令 · 见面打招呼让路" },
                ]}
              />
            </section>

            <section aria-label="选择成员" className="mt-3 grid grid-cols-2 gap-2">
              {data.members.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={selected.key === m.key}
                  onClick={() => {
                    selectMember(m.key);
                    setSummonEvent({ key: m.key, nonce: nextNonce() });
                    setDialogue({
                      kind: "member", key: m.key, name: m.name,
                      line: sceneId === "office" && !/视察|鱼鱼|健身|前台|茶水间门口|杂物间|工位区|圆桌|阅读区/.test(activities.chairman ?? "")
                        ? "收到，我这就上楼到董事长面前听令。"
                        : "收到，我这就到董事长面前听令。",
                      nonce: nextNonce(),
                    });
                  }}
                  className={`flex h-12 w-full min-w-0 items-center gap-2 rounded-2xl border px-2.5 text-left transition ${
                    selected.key === m.key
                      ? "border-[#007aff] bg-[var(--surface)]"
                      : "border-transparent bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  <Avatar member={m} size={26} />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block whitespace-nowrap text-xs font-medium">{m.name}</span>
                    <span className="block truncate text-[11px] text-[var(--dim)]">
                      {activities[m.key] ?? STATUS_META[m.status].label}
                    </span>
                  </span>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: activityColor(activities[m.key], m.status) }}
                    aria-hidden
                  />
                </button>
              ))}
              {/* 董事长格：与成员等宽等高凑满两列三排，点击=董事长对话 */}
              <button
                type="button"
                aria-label="董事长 MuTu 对话"
                onClick={() => setDialogue({
                  kind: "chairman", key: "chairman", name: "董事长 MuTu",
                  line: `嗯，我正${activities.chairman ?? (sceneId === "beach" ? "沙滩喝茶看海" : "二楼办公室喝茶")}。说吧，派给谁、干什么？`,
                  nonce: nextNonce(),
                })}
                className="flex h-12 w-full min-w-0 items-center gap-2 rounded-2xl border border-transparent bg-[var(--surface)] px-2.5 text-left text-[var(--dim)] transition"
              >
                <img
                  src={chairmanAvatar}
                  alt=""
                  aria-hidden
                  className="shrink-0 rounded-full object-cover"
                  style={{ width: 26, height: 26 }}
                />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block whitespace-nowrap text-xs font-medium">董事长 MuTu</span>
                  <span className="block truncate text-[11px] text-[var(--dim)]">
                    {activities.chairman ?? (sceneId === "beach" ? "沙滩喝茶看海中" : "二楼办公室喝茶中")}
                  </span>
                </span>
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: chairmanActivityColor(activities.chairman) }}
                  aria-hidden
                />
              </button>
            </section>
            <p className="mt-2 flex flex-nowrap items-center gap-x-2.5 overflow-hidden whitespace-nowrap px-1 text-[10px] text-[var(--dim)]" aria-label="状态点图例">
              {([["#30d158","休闲"],["#007aff","做事"],["#7c5cff","上楼收指令"],["#c9a355","等指令"],["#ff6482","打招呼串门"],["#f08c1e","运动"]] as const).map(([c,label]) => (
                <span key={label} className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ background: c }} aria-hidden />{label}
                </span>
              ))}
            </p>

            <MemberPanel
              key={selected.key}
              member={selected}
              activity={activities[selected.key]}
              dispatches={data.dispatches.filter((d) => d.memberKey === selected.key)}
              onStatus={(status) => setStatus.mutate({ key: selected.key, status })}
              onQuota={(quotaPercent) => setQuota.mutate({ key: selected.key, quotaPercent })}
              onDispatch={(task, via) => addDispatch.mutate({ memberKey: selected.key, task, via })}
              dispatching={addDispatch.isPending}
              onRetry={(id) => retryDispatch.mutate(id)}
            />

            <h2 className="mb-2 mt-6 flex items-center gap-2 text-[15px] font-medium">
              <Users size={16} aria-hidden /> 战队名单
              <span className="text-sm font-normal text-[var(--dim)]">今日派单 {stats.today} 笔</span>
            </h2>
            <section aria-label="战队名单" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.members.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => selectMember(m.key)}
                  className={`rounded-2xl border bg-[var(--surface)] p-3 text-left transition ${
                    selected.key === m.key ? "border-[#007aff]" : "border-transparent"
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2.5 font-medium">
                      <Avatar member={m} size={30} />
                      <span className="leading-tight">
                        {m.name}
                        <span className="block text-xs font-normal text-[var(--dim)]">{m.title}</span>
                      </span>
                    </span>
                    <span
                      className="flex items-center gap-1 text-xs font-medium"
                      style={{ color: STATUS_META[m.status].color }}
                    >
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_META[m.status].color }} aria-hidden />
                      {STATUS_META[m.status].label}
                    </span>
                  </span>
                  <span className="mt-2.5 flex items-center justify-between text-sm">
                    <span className="text-[var(--dim)]">
                      现在：<span className="font-medium text-[var(--text)]">{activities[m.key] ?? "—"}</span>
                    </span>
                    <span>
                      完成 <span className="font-medium tabular-nums">{m.completed}</span> 件
                    </span>
                  </span>
                  <span className="mt-2 flex items-center gap-2 text-xs text-[var(--dim)]">
                    <span className="shrink-0">额度</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--soft)]">
                      <span
                        className="block h-full rounded-full transition-all"
                        style={{
                          width: `${m.quotaPercent ?? 0}%`,
                          background:
                            m.quotaPercent === null ? "transparent"
                            : m.quotaPercent <= 20 ? "#ff3b30"
                            : m.quotaPercent <= 50 ? "#ff9500" : "#34c759",
                        }}
                      />
                    </span>
                    <span className="tabular-nums">{m.quotaPercent === null ? "未填" : `${m.quotaPercent}%`}</span>
                  </span>
                </button>
              ))}
            </section>
          </div>
        )}

        {data && tab === "dispatch" && (
          <DispatchTab
            data={data}
            onAdd={(memberKey, task, via) => addDispatch.mutate({ memberKey, task, via })}
            adding={addDispatch.isPending}
            onToggle={(id, done) => toggleDispatch.mutate({ id, done })}
            onDelete={(id) => deleteDispatch.mutate(id)}
            onRetry={(id) => retryDispatch.mutate(id)}
          />
        )}

        {data && (tab === "standard" || tab === "prompt") && (
          <NotesTab
            kind={tab}
            notes={data.notes.filter((n) => n.kind === tab)}
            onSave={(args) => saveNote.mutate(args)}
            onDelete={(id) => deleteNote.mutate(id)}
            showNotice={showNotice}
          />
        )}
      </main>

      {dialogue && data && (
        <DialogueSheet
          key={`${dialogue.kind}-${dialogue.key}-${dialogue.nonce}`}
          dialogue={dialogue}
          members={data.members}
          activity={activities[dialogue.key]}
          dispatches={data.dispatches}
          dispatching={addDispatch.isPending}
          onClose={() => setDialogue(null)}
          onSend={(memberKey, task, via, noticeText) =>
            addDispatch.mutate({ memberKey, task, via, notice: noticeText })}
          onBubble={(key, text) => setBubbleEvent({ key, text, nonce: nextNonce() })}
          onRest={(key) => setStatus.mutate({ key, status: "rest" })}
        />
      )}

      {notice && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-24 z-20 mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--text)]"
        >
          <Check size={16} className="shrink-0 text-[#30d158]" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button type="button" aria-label="关闭提示" className="shrink-0 p-1" onClick={() => setNotice("")}>
            <X size={16} aria-hidden />
          </button>
        </p>
      )}

      <nav
        aria-label="主导航"
        className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-10 translate-y-[3px] px-3"
      >
        <div
          className="pointer-events-auto mx-auto grid max-w-md grid-cols-4 rounded-full border p-1 shadow-[0_8px_28px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.55)] backdrop-blur-xl backdrop-saturate-150"
          style={{
            background: "color-mix(in srgb, var(--surface) 58%, transparent)",
            borderColor: "color-mix(in srgb, var(--text) 10%, transparent)",
          }}
        >
          {([
            ["team", Building2, "打工团队"],
            ["dispatch", ClipboardList, "派活记录"],
            ["standard", Pin, "团队标准"],
            ["prompt", MessageSquare, "提示词"],
          ] as [Tab, typeof Building2, string][]).map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => switchTab(key)}
              className={`relative flex flex-col items-center gap-0.5 rounded-full py-1 text-[11px] transition ${
                tab === key ? "font-medium text-[var(--text)]" : "font-normal text-[var(--dim)]"
              }`}
              style={tab === key ? {
                background: "color-mix(in srgb, var(--text) 9%, transparent)",
                boxShadow: "inset 0 1px 0 rgba(255,255,255,0.5), 0 2px 8px rgba(0,0,0,0.08)",
              } : undefined}
            >
              <Icon size={17} aria-hidden />
              {label}
              {key === "dispatch" && stats.open > 0 && (
                <span className="absolute right-[calc(50%-24px)] top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ff3b30] px-1 text-[11px] font-medium text-white">
                  {stats.open}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

function StatBox({ icon, label, value, color }: {
  icon: React.ReactNode; label: string; value: string; color: string;
}) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] px-3 py-2.5">
      <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--dim)]">
        <span
          className="flex h-[22px] w-[22px] items-center justify-center rounded-md text-white"
          style={{ background: color }}
          aria-hidden
        >
          {icon}
        </span>
        {label}
      </p>
      <p className="mt-1.5 text-[15px] font-medium tabular-nums leading-tight">{value}</p>
    </div>
  );
}

function DispatchCard({ dispatch, member, onToggle, onDelete, onRetry}: {
dispatch: Dispatch;
member?: Member;
onToggle?: (id: number, done: boolean) => void;
onDelete?: (id: number) => void;
onRetry?: (id: number) => void;
}) {
const meta = DISPATCH_STATE_META[dispatch.state];
const active = dispatch.state === "queued" || dispatch.state === "running";
return (
<li className="rounded-2xl bg-[var(--surface)] p-3.5">
<div className="flex items-start gap-3">
{onToggle? (
<input
type="checkbox"
aria-label={`标记「${dispatch.task}」${dispatch.done? "未完成": "完成"}`}
checked={dispatch.done}
onChange={(e) => onToggle(dispatch.id, e.target.checked)}
className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--accent)]"
/>
): null}
<div className="min-w-0 flex-1">
<p className={dispatch.done? "font-medium": "font-medium"}>{dispatch.task}</p>
<p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
<span className="flex items-center gap-1.5 font-medium text-[var(--text)]">
<span className="h-2 w-2 rounded-[3px]" style={{ background: member?.color?? "#8e8e93"}} aria-hidden />
{member?.name?? dispatch.memberKey}
</span>
<span>{dispatch.via === "manager"? "经总经理派": "董事长直派"}</span>
<span
className="flex items-center gap-1 font-medium"
style={{ color: meta.color}}
>
{active && <Loader2 size={11} className="animate-spin" aria-hidden />}
{dispatch.state === "failed" && <TriangleAlert size={11} aria-hidden />}
{meta.label}
</span>
<time>{formatTime(dispatch.createdAt)}</time>
</p>
{dispatch.result && (
<p className={`mt-2 whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-relaxed ${
dispatch.state === "failed"
? "bg-[#fff1f0] text-[#a8071a] dark:bg-[#2c1618] dark:text-[#ff9f9a]"
: "bg-[var(--soft)] text-[var(--text)]"
}`}>
{dispatch.result}
</p>
)}
</div>
<div className="flex shrink-0 flex-col gap-1">
{dispatch.state === "failed" && onRetry && (
<button
type="button"
aria-label={`重试派单「${dispatch.task}」`}
onClick={() => onRetry(dispatch.id)}
className="flex items-center gap-1 rounded-full bg-[var(--sel-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sel-text)]"
>
<RotateCcw size={13} aria-hidden /> 重试
</button>
)}
{onDelete && (
<button
type="button"
aria-label={`删除派活「${dispatch.task}」`}
onClick={() => onDelete(dispatch.id)}
className="rounded-full bg-[var(--soft)] p-2.5 text-[var(--dim)]"
>
<Trash2 size={16} aria-hidden />
</button>
)}
</div>
</div>
</li>
);
}

function MemberPanel({
member, activity, dispatches, onStatus, onQuota, onDispatch, dispatching, onRetry,
}: {
member: Member;
activity?: string;
dispatches: Dispatch[];
onStatus: (status: "idle" | "rest") => void;
onQuota: (quotaPercent: number | null) => void;
onDispatch: (task: string, via: Via) => void;
dispatching: boolean;
onRetry: (id: number) => void;
}) {
const [quota, setQuotaLocal] = useState<number>(member.quotaPercent?? 0);
const [quotaTouched, setQuotaTouched] = useState(false);
const [task, setTask] = useState("");
const [via, setVia] = useState<Via>(member.key === "muse"? "direct": "direct");
const [taskError, setTaskError] = useState("");

useEffect(() => {
if (!quotaTouched) setQuotaLocal(member.quotaPercent?? 0);
}, [member.quotaPercent, quotaTouched]);

const activeDispatch = dispatches.find((d) => d.state === "queued" || d.state === "running");
const latest = dispatches[0];
const busy = Boolean(activeDispatch);

const submitDispatch = (e: FormEvent) => {
e.preventDefault();
if (!task.trim()) {
setTaskError("先写任务内容再派活");
return;
}
setTaskError("");
onDispatch(task.trim(), via);
setTask("");
};

return (
<section
aria-label={`${member.name} 操作面板`}
className="mt-3 rounded-[20px] bg-[var(--surface)] p-3.5"
>
<div className="flex items-start justify-between gap-3">
<div className="flex items-center gap-3">
<Avatar member={member} size={40} />
<div>
<h2 className="text-xl font-medium leading-tight">{member.name}</h2>
<p className="text-sm text-[var(--dim)]">{member.title}</p>
</div>
</div>
<div className="text-right">
<p className="text-xs text-[var(--dim)]">真实完成</p>
<p className="text-2xl font-medium tabular-nums leading-tight">{member.completed}</p>
</div>
</div>
<p
className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium"
style={{ color: STATUS_META[member.status].color}}
>
<span className="live-dot h-1.5 w-1.5 rounded-full" style={{ background: STATUS_META[member.status].color}} aria-hidden />
现在：{activity?? STATUS_META[member.status].label}
</p>

<form onSubmit={submitDispatch} className="mt-3">
<label htmlFor="dispatch-task" className="text-sm font-medium">
董事长派单给 {member.name}
</label>
<div className="mt-1.5 flex gap-2">
<input
id="dispatch-task"
aria-label={`派给 ${member.name} 的任务`}
value={task}
{...FIELDS.addDispatch.task}
onChange={(e) => setTask(e.target.value)}
placeholder={
member.key === "xiaohong"? "如：查 Surge 三端状态并报延迟"
: member.key === "xiaohei"? "如：深挖插件掉登录根因"
: member.key === "codex"? "如：改 LCUpdateChecker 备份逻辑"
: member.key === "minis"? "如：手机端查一下心跳状态"
: "如：拆一下本周任务并分派验收"
}
className="min-w-0 flex-1 rounded-xl bg-[var(--soft)] px-3.5 py-2.5 text-[16px] text-[var(--text)] outline-none"
/>
<button
type="submit"
disabled={dispatching}
className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--sel-bg)] px-4 py-2.5 text-sm font-medium text-[var(--sel-text)] transition disabled:opacity-50"
>
{dispatching? <Loader2 size={16} className="animate-spin" aria-hidden />: <Send size={16} aria-hidden />}
派单
</button>
</div>
{member.key!== "muse" && <ViaToggle via={via} setVia={setVia} memberName={member.name} />}
{taskError && <p role="alert" className="mt-1 text-sm text-[#d70015]">{taskError}</p>}
<p className="mt-1.5 text-xs text-[var(--dim)]">
真实下发执行：二楼董事长会指着{via === "manager" && member.key!== "muse"? "总经理": member.name}发话，
TA 走回工位开工，结果回写到派活记录。状态按真实进度走，不假装。
</p>
</form>

{latest && (
<div className="mt-3">
<h3 className="mb-1.5 text-sm font-medium">最近一单</h3>
<ul>
<DispatchCard dispatch={latest} member={member} onRetry={onRetry} />
</ul>
</div>
)}

<div className="mt-4">
<p className="text-sm font-medium">无派活时的状态</p>
<div className="mt-1.5 grid grid-cols-2 gap-2" role="group" aria-label="设置闲时状态">
{([
["idle", Footprints, "自由活动", "散步 · 运动 · 看书"],
["rest", BedDouble, "休息", "去沙发躺平"],
] as const).map(([status, Icon, label, sub]) => {
const active = member.status === status;
return (
<button
key={status}
type="button"
aria-pressed={active}
disabled={busy}
onClick={() => onStatus(status)}
className={`rounded-xl px-3 py-2 text-left text-sm font-medium transition disabled:opacity-40 ${
active? "bg-[var(--sel-bg)] text-[var(--sel-text)]": "bg-[var(--soft)] text-[var(--dim)]"
}`}
>
<span className="flex items-center gap-1.5">
<Icon size={16} aria-hidden /> {label}
</span>
<span className={`mt-0.5 block text-xs font-normal ${active? "opacity-70": ""}`}>{sub}</span>
</button>
);
})}
</div>
<p className="mt-1.5 flex items-center gap-1 text-xs text-[var(--dim)]">
<Brain size={12} aria-hidden />
{busy
? "有进行中的真实派单，思考/执行状态由进度自动驱动。"
: "接单思考与执行中状态由真实派单进度自动驱动，不能手动假装。"}
</p>
</div>

<div className="mt-4">
<label htmlFor="quota-range" className="flex items-center justify-between text-sm font-medium">
<span>剩余额度</span>
<span className="tabular-nums">
{member.quotaPercent === null? "未填": `${member.quotaPercent}%`}
{quotaTouched && <span className="text-[var(--dim)]"> → {quota}%</span>}
</span>
</label>
<div className="mt-1 flex items-center gap-2">
<input
id="quota-range"
aria-label="剩余额度百分比"
{...FIELDS.setQuota.quotaPercent}
type="range"
value={quota}
onChange={(e) => { setQuotaLocal(Number(e.target.value)); setQuotaTouched(true);}}
className="h-9 flex-1"
style={{ accentColor: "var(--accent)"}}
/>
<button
type="button"
onClick={() => { onQuota(quota); setQuotaTouched(false);}}
disabled={!quotaTouched}
className="rounded-full bg-[var(--sel-bg)] px-3.5 py-1.5 text-sm font-medium text-[var(--sel-text)] transition disabled:opacity-40"
>
保存额度
</button>
{member.quotaPercent!== null && (
<button
type="button"
onClick={() => onQuota(null)}
className="rounded-full bg-[var(--soft)] px-3 py-2 text-sm font-medium text-[var(--dim)]"
>
清除
</button>
)}
</div>
</div>

<dl className="mt-4 grid gap-3 rounded-2xl bg-[var(--soft)] p-3.5 text-sm leading-relaxed sm:grid-cols-3">
<div>
<dt className="font-medium">负责什么</dt>
<dd className="mt-0.5 text-[var(--dim)]">{member.roleDesc}</dd>
</div>
<div>
<dt className="font-medium">什么时候派它</dt>
<dd className="mt-0.5 text-[var(--dim)]">{member.whenDispatch}</dd>
</div>
<div>
<dt className="font-medium">怎么省额度</dt>
<dd className="mt-0.5 text-[var(--dim)]">{member.saveQuota}</dd>
</div>
</dl>
</section>
);
}

function DispatchTab({
data, onAdd, adding, onToggle, onDelete, onRetry,
}: {
data: State;
onAdd: (memberKey: string, task: string, via: Via) => void;
adding: boolean;
onToggle: (id: number, done: boolean) => void;
onDelete: (id: number) => void;
onRetry: (id: number) => void;
}) {
const [memberKey, setMemberKey] = useState(data.members[0]?.key?? "muse");
const [task, setTask] = useState("");
const [via, setVia] = useState<Via>("direct");
const [error, setError] = useState("");
const [filter, setFilter] = useState<"all" | "open" | "done" | "failed">("all");
const memberByKey = new Map(data.members.map((m) => [m.key, m]));
const selectedMember = memberByKey.get(memberKey);
const openCount = data.dispatches.filter((d) => d.state === "queued" || d.state === "running").length;
const doneCount = data.dispatches.filter((d) => d.state === "done").length;
const failedCount = data.dispatches.filter((d) => d.state === "failed").length;
const visible = data.dispatches.filter((d) =>
filter === "all"? true
: filter === "open"? d.state === "queued" || d.state === "running" || d.state === "manual"
: filter === "done"? d.state === "done"
: d.state === "failed",
);

const submit = (e: FormEvent) => {
e.preventDefault();
if (!task.trim()) {
setError("先写任务内容再派活");
return;
}
setError("");
onAdd(memberKey, task.trim(), memberKey === "muse"? "direct": via);
setTask("");
};

return (
<section aria-label="派活记录" className="mt-4">
<h2 className="text-[15px] font-medium">派活记录</h2>
<p className="mt-1 text-sm text-[var(--dim)]">
每笔都是真实下发的指令：排队接单 → 执行中 → 完成附结果，失败附原因可重试。
</p>
<form onSubmit={submit} className="mt-2 rounded-2xl bg-[var(--surface)] p-3">
<div className="flex gap-2">
<select
aria-label="派给谁"
value={memberKey}
onChange={(e) => setMemberKey(e.target.value)}
className="max-w-[42%] shrink-0 rounded-xl bg-[var(--soft)] px-2.5 py-2.5 text-[16px] text-[var(--text)]"
>
{data.members.map((m) => (
<option key={m.key} value={m.key}>{m.name}</option>
))}
</select>
<input
aria-label="任务内容"
value={task}
{...FIELDS.addDispatch.task}
onChange={(e) => setTask(e.target.value)}
placeholder="什么任务？"
className="min-w-0 flex-1 rounded-xl bg-[var(--soft)] px-3.5 py-2.5 text-[16px] text-[var(--text)] outline-none"
/>
<button
type="submit"
disabled={adding}
className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--sel-bg)] px-4 py-2.5 text-sm font-medium text-[var(--sel-text)] disabled:opacity-50"
>
{adding? <Loader2 size={15} className="animate-spin" aria-hidden />: <Send size={15} aria-hidden />}
派单
</button>
</div>
{memberKey!== "muse" && selectedMember && (
<ViaToggle via={via} setVia={setVia} memberName={selectedMember.name} />
)}
{error && <p role="alert" className="mt-1 text-sm text-[#d70015]">{error}</p>}
</form>

<div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="筛选派活">
{([
["all", `全部 ${data.dispatches.length}`],
["open", `进行中 ${openCount}`],
["done", `已完成 ${doneCount}`],
["failed", `失败 ${failedCount}`],
] as const).map(([key, label]) => (
<button
key={key}
type="button"
aria-pressed={filter === key}
onClick={() => setFilter(key)}
className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
filter === key? "bg-[var(--sel-bg)] text-[var(--sel-text)]": "bg-[var(--surface)] text-[var(--dim)]"
}`}
>
{label}
</button>
))}
</div>

{visible.length === 0? (
<p className="mt-10 text-center text-[var(--dim)]">
{data.dispatches.length === 0
? "还没派过单。董事长在上面发话，或者回「打工团队」点个成员派单。"
: "这个筛选下没有记录。"}
</p>
): (
<ul className="mt-3 space-y-2">
{visible.map((d) => (
<DispatchCard
key={d.id}
dispatch={d}
member={memberByKey.get(d.memberKey)}
onToggle={onToggle}
onDelete={onDelete}
onRetry={onRetry}
/>
))}
</ul>
)}
</section>
);
}

function NotesTab({
kind, notes, onSave, onDelete, showNotice,
}: {
kind: "standard" | "prompt";
notes: Note[];
onSave: (args: { id?: number; kind: "standard" | "prompt"; title: string; body: string}) => void;
onDelete: (id: number) => void;
showNotice: (text: string) => void;
}) {
const [editingId, setEditingId] = useState<number | null>(null);
const [title, setTitle] = useState("");
const [body, setBody] = useState("");
const [error, setError] = useState("");
const isPrompt = kind === "prompt";

const startEdit = (note: Note) => {
setEditingId(note.id);
setTitle(note.title);
setBody(note.body);
setError("");
};
const reset = () => {
setEditingId(null);
setTitle("");
setBody("");
setError("");
};
const submit = (e: FormEvent) => {
e.preventDefault();
if (!title.trim() ||!body.trim()) {
setError("标题和内容都要填");
return;
}
onSave({ id: editingId?? undefined, kind, title: title.trim(), body: body.trim()});
reset();
};
const copy = async (note: Note) => {
try {
await navigator.clipboard.writeText(note.body);
showNotice(`已复制「${note.title}」，粘贴就能用`);
} catch {
showNotice("复制失败，长按内容手动复制");
}
};

return (
<section aria-label={isPrompt? "提示词": "团队标准"} className="mt-4">
<h2 className="text-[15px] font-medium">{isPrompt? "提示词模板": "团队标准"}</h2>
<p className="mt-1 text-sm text-[var(--dim)]">
{isPrompt? "派活时复制一条，把里换成具体内容就能发。": "团队的规矩都记在这，改了就按新的来。"}
</p>

<ul className="mt-3 space-y-2">
{notes.map((note) => (
<li key={note.id} className="rounded-2xl bg-[var(--surface)] p-4">
<div className="flex items-start justify-between gap-2">
<h3 className="font-medium">{note.title}</h3>
<div className="flex shrink-0 gap-1">
{isPrompt && (
<button
type="button"
aria-label={`复制提示词「${note.title}」`}
onClick={() => copy(note)}
className="flex items-center gap-1 rounded-full bg-[var(--sel-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sel-text)]"
>
<Copy size={12} aria-hidden /> 复制
</button>
)}
<button
type="button"
aria-label={`编辑「${note.title}」`}
onClick={() => startEdit(note)}
className="rounded-full bg-[var(--soft)] p-2 text-[var(--dim)]"
>
<Pencil size={13} aria-hidden />
</button>
<button
type="button"
aria-label={`删除「${note.title}」`}
onClick={() => onDelete(note.id)}
className="rounded-full bg-[var(--soft)] p-2 text-[var(--dim)]"
>
<Trash2 size={13} aria-hidden />
</button>
</div>
</div>
<p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{note.body}</p>
</li>
))}
{notes.length === 0 && (
<p className="py-8 text-center text-[var(--dim)]">还没有内容，在下面加一条。</p>
)}
</ul>

<form onSubmit={submit} className="mt-4 rounded-2xl bg-[var(--surface)] p-4">
<h3 className="font-medium">{editingId? "编辑这一条": isPrompt? "新增提示词": "新增标准"}</h3>
<input
aria-label="标题"
value={title}
{...FIELDS.saveNote.title}
onChange={(e) => setTitle(e.target.value)}
placeholder="标题"
className="mt-2 w-full rounded-xl bg-[var(--soft)] px-3.5 py-2.5 text-[16px] text-[var(--text)] outline-none"
/>
<textarea
aria-label="内容"
value={body}
{...FIELDS.saveNote.body}
rows={3}
onChange={(e) => setBody(e.target.value)}
placeholder={isPrompt? "提示词内容，留给每次填": "标准内容"}
className="mt-2 w-full rounded-xl bg-[var(--soft)] px-3.5 py-2.5 text-[16px] text-[var(--text)] outline-none"
/>
{error && <p role="alert" className="mt-1 text-sm text-[#d70015]">{error}</p>}
<div className="mt-2 flex gap-2">
<button type="submit" className="rounded-full bg-[var(--sel-bg)] px-4 py-2 text-sm font-medium text-[var(--sel-text)]">
{editingId? "保存修改": "添加"}
</button>
{editingId && (
<button type="button" onClick={reset} className="rounded-full bg-[var(--soft)] px-4 py-2.5 font-medium text-[var(--dim)]">
取消编辑
</button>
)}
</div>
</form>
</section>
);
}
