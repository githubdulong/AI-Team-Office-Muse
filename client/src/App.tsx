import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  BedDouble, Brain, Briefcase, Building2, Check, ClipboardList, Coffee, Copy,
  Crown, Footprints, Loader2, MessageSquare, Moon, Pencil, Pin, RotateCcw, Send,
  Sun, Trash2, TriangleAlert, Trophy, Users, X, Zap,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { Office3D, type MemberStatus, type SceneTheme } from "./Office3D";
import chairmanImg from "./assets/chairman.webp";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Member = State["members"][number];
type Dispatch = State["dispatches"][number];
type Note = State["notes"][number];
type Tab = "team" | "dispatch" | "standard" | "prompt";
type Via = "direct" | "manager";

const STATUS_META: Record<MemberStatus, { label: string; color: string; bg: string }> = {
  idle: { label: "自由活动", color: "#0284c7", bg: "#e0f2fe" },
  thinking: { label: "接单思考中", color: "#b45309", bg: "#fef3c7" },
  working: { label: "执行中", color: "#15803d", bg: "#dcfce7" },
  rest: { label: "休息", color: "#7c3aed", bg: "#ede9fe" },
};
const DISPATCH_STATE_META: Record<Dispatch["state"], { label: string; color: string; bg: string }> = {
  queued: { label: "已下发 · 排队接单", color: "#b45309", bg: "#fef3c7" },
  running: { label: "执行中", color: "#15803d", bg: "#dcfce7" },
  done: { label: "已完成", color: "#15803d", bg: "#dcfce7" },
  failed: { label: "失败", color: "#dc2626", bg: "#fee2e2" },
  manual: { label: "待处理", color: "#64748b", bg: "#e2e8f0" },
};

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso));
}

function Avatar({ member, size = 36 }: { member: Member; size?: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-black text-white shadow-inner"
      style={{
        width: size, height: size, fontSize: size * 0.42,
        background: `linear-gradient(140deg, ${member.color}, ${member.color}bb)`,
      }}
    >
      {member.name.slice(0, 1)}
    </span>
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
        className={`rounded-2xl px-3 py-2.5 text-left text-sm font-bold transition ${
          via === "direct" ? "bg-[#14213d] text-white shadow" : "bg-[var(--soft)] text-[var(--dim)]"
        }`}
      >
        董事长直派
        <span className={`block text-xs font-normal ${via === "direct" ? "text-white/70" : ""}`}>
          直接指派 {memberName} 执行
        </span>
      </button>
      <button
        type="button"
        aria-pressed={via === "manager"}
        onClick={() => setVia("manager")}
        className={`rounded-2xl px-3 py-2.5 text-left text-sm font-bold transition ${
          via === "manager" ? "bg-[#7c5cff] text-white shadow" : "bg-[var(--soft)] text-[var(--dim)]"
        }`}
      >
        经总经理派
        <span className={`block text-xs font-normal ${via === "manager" ? "text-white/75" : ""}`}>
          Muse 拆解转派并验收
        </span>
      </button>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    refetchInterval: (query) =>
      query.state.data?.dispatches.some((d) => d.state === "queued" || d.state === "running")
        ? 4000
        : false,
  });
  const [tab, setTab] = useState<Tab>("team");
  const [selectedKey, setSelectedKey] = useState("muse");
  const [viewMode, setViewMode] = useState<"panorama" | "patrol">("panorama");
  const [sceneTheme, setSceneTheme] = useState<SceneTheme>(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "night" : "day",
  );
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
    mutationFn: (args: { memberKey: string; task: string; via: Via }) => api.addDispatch(args),
    onSuccess: (result, args) => {
      invalidate();
      setDispatchEvent({ key: args.memberKey, task: args.task, via: args.via, nonce: Date.now() });
      const name = state.data?.members.find((m) => m.key === args.memberKey)?.name ?? "";
      showNotice(
        result.ok
          ? args.via === "manager"
            ? `董事长发话：Muse 总经理安排 ${name}，已真实下发`
            : `董事长指派 ${name}，已真实下发执行`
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
          <StatBox icon={<Zap size={15} />} label="执行中" value={`${stats.working} 人`} color="#16a34a" />
          <StatBox icon={<Coffee size={15} />} label="休闲中" value={`${stats.leisure} 人`} color="#0284c7" />
          <StatBox icon={<ClipboardList size={15} />} label="进行中" value={`${stats.open} 笔`} color="#d97706" />
          <StatBox icon={<Trophy size={15} />} label="已完成" value={`${stats.totalDone} 件`} color="#7c5cff" />
        </section>

        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">办公室开门中…</p>}
        {state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">加载失败</p>
            <button
              type="button"
              className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-[var(--on-accent)]"
              onClick={() => state.refetch()}
            >
              重新加载
            </button>
          </div>
        )}

        {data && selected && tab === "team" && (
          <>
            {/* 组织架构：董事长 -> 总经理 -> 成员 */}
            <section
              aria-label="组织架构"
              className="mt-3 flex items-center gap-2.5 overflow-hidden rounded-3xl bg-[#14213d] p-3 text-white shadow-md"
            >
              <img
                src={chairmanImg}
                alt="董事长 MuTu：墨镜西装帅气头像"
                className="h-14 w-14 shrink-0 rounded-2xl object-cover object-top ring-2 ring-[#f5c542]"
              />
              <div className="shrink-0 leading-tight">
                <p className="flex items-center gap-1 text-[11px] font-semibold tracking-wide text-[#f5c542]">
                  <Crown size={12} aria-hidden /> 董事长
                </p>
                <p className="text-base font-black">MuTu</p>
                <p className="text-[11px] text-white/65">老板椅喝茶 · 发号施令</p>
              </div>
              <span aria-hidden className="shrink-0 text-white/40">→</span>
              <button
                type="button"
                onClick={() => setSelectedKey("muse")}
                className="flex shrink-0 items-center gap-2 rounded-2xl bg-white/10 px-2.5 py-2 text-left transition hover:bg-white/15"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#7c5cff] font-black">M</span>
                <span className="leading-tight">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-white/70">
                    <Briefcase size={11} aria-hidden /> 总经理
                  </span>
                  <span className="block text-sm font-bold">Muse</span>
                </span>
              </button>
              <span aria-hidden className="hidden shrink-0 text-white/40 sm:block">→</span>
              <div className="hidden min-w-0 flex-1 leading-tight sm:block">
                <p className="text-[11px] font-semibold text-white/70">团队成员</p>
                <p className="truncate text-xs text-white/85">
                  OpenClaw · DeepSeek Harness · Codex · Minis
                </p>
                <p className="text-[11px] text-white/55">可直派，也可经总经理往下派</p>
              </div>
            </section>

            {/* 3D 办公室舞台 */}
            <section
              aria-label="3D 办公室实况"
              className="relative mt-3 overflow-hidden rounded-[1.75rem] shadow-lg ring-1 ring-black/10"
              style={{
                background: night
                  ? "radial-gradient(120% 90% at 50% 0%, #1d2c52 0%, #0d1830 55%, #070d1d 100%)"
                  : "radial-gradient(120% 90% at 50% 0%, #eaf6ff 0%, #d7ecf7 55%, #c4e2dc 100%)",
              }}
            >
              <div className="h-[430px] sm:h-[510px]">
                <Office3D
                  members={data.members}
                  selectedKey={selected.key}
                  viewMode={viewMode}
                  sceneTheme={sceneTheme}
                  dispatchEvent={dispatchEvent}
                  onSelect={setSelectedKey}
                  onActivities={onActivities}
                />
              </div>

              <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/45 py-1.5 pl-3 pr-3.5 text-xs font-semibold text-white backdrop-blur">
                <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
                办公室实况
                <span className="font-normal text-white/75">
                  {stats.working} 执行 · {stats.leisure} 休闲
                </span>
              </div>

              <div className="absolute right-3 top-3 flex items-center gap-2">
                <button
                  type="button"
                  aria-label={night ? "切换到日间模式" : "切换到夜间模式"}
                  aria-pressed={night}
                  onClick={() => setSceneTheme(night ? "day" : "night")}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow backdrop-blur transition hover:bg-white"
                >
                  {night ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <div className="flex overflow-hidden rounded-full bg-white/90 shadow backdrop-blur" role="group" aria-label="视角">
                  {([["panorama", "全景"], ["patrol", "跟随"]] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={viewMode === mode}
                      className={`px-3.5 py-2 text-sm font-semibold transition ${
                        viewMode === mode ? "bg-[#14213d] text-white" : "text-slate-600"
                      }`}
                      onClick={() => setViewMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden bg-gradient-to-t from-black/55 to-transparent pb-2 pt-7">
                <div className="office-ticker-track flex w-max gap-8 whitespace-nowrap px-4 text-xs font-medium text-white/95">
                  {[0, 1].map((copy) => (
                    <span key={copy} aria-hidden={copy === 1} className="flex gap-8">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#f5c542]" aria-hidden />
                        <b>董事长 MuTu</b>
                        <span className="text-white/75">老板椅喝茶巡场</span>
                      </span>
                      {data.members.map((m) => (
                        <span key={m.key} className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full" style={{ background: m.color }} aria-hidden />
                          <b>{m.name}</b>
                          <span className="text-white/75">{activities[m.key] ?? STATUS_META[m.status].label}</span>
                        </span>
                      ))}
                      <span className="text-white/60">拖动旋转 · 双指缩放 · 点成员选中</span>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section aria-label="选择成员" className="mt-3 flex flex-wrap gap-2">
              {data.members.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={selected.key === m.key}
                  onClick={() => setSelectedKey(m.key)}
                  className={`flex items-center gap-2 rounded-full border-2 py-1.5 pl-1.5 pr-3 text-left shadow-sm transition ${
                    selected.key === m.key
                      ? "bg-[var(--surface)]"
                      : "border-transparent bg-[var(--surface)]/60 opacity-80"
                  }`}
                  style={selected.key === m.key ? { borderColor: m.color } : undefined}
                >
                  <Avatar member={m} size={28} />
                  <span className="leading-tight">
                    <span className="block text-sm font-bold">{m.name}</span>
                    <span className="block text-[11px] text-[var(--dim)]">
                      {activities[m.key] ?? STATUS_META[m.status].label}
                    </span>
                  </span>
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: STATUS_META[m.status].color }}
                    aria-hidden
                  />
                </button>
              ))}
            </section>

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

            <h2 className="mb-2 mt-6 flex items-center gap-2 text-lg font-bold">
              <Users size={19} aria-hidden /> 战队名单
              <span className="text-sm font-normal text-[var(--dim)]">今日派单 {stats.today} 笔</span>
            </h2>
            <section aria-label="战队名单" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.members.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelectedKey(m.key)}
                  className={`rounded-3xl border-2 bg-[var(--surface)] p-3.5 text-left shadow-sm transition ${
                    selected.key === m.key ? "" : "border-transparent"
                  }`}
                  style={selected.key === m.key ? { borderColor: m.color } : undefined}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2.5 font-bold">
                      <Avatar member={m} size={34} />
                      <span className="leading-tight">
                        {m.name}
                        <span className="block text-xs font-normal text-[var(--dim)]">{m.title}</span>
                      </span>
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-semibold"
                      style={{ color: STATUS_META[m.status].color, background: STATUS_META[m.status].bg }}
                    >
                      {STATUS_META[m.status].label}
                    </span>
                  </span>
                  <span className="mt-2.5 flex items-center justify-between text-sm">
                    <span className="text-[var(--dim)]">
                      现在：<b className="text-[var(--text)]">{activities[m.key] ?? "—"}</b>
                    </span>
                    <span>
                      完成 <b className="tabular-nums">{m.completed}</b> 件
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
                            : m.quotaPercent <= 20 ? "#ef4444"
                            : m.quotaPercent <= 50 ? "#f59e0b" : "#22c55e",
                        }}
                      />
                    </span>
                    <span className="tabular-nums">{m.quotaPercent === null ? "未填" : `${m.quotaPercent}%`}</span>
                  </span>
                </button>
              ))}
            </section>
          </>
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

      {notice && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-24 z-20 mx-auto flex max-w-md items-center gap-2 rounded-2xl bg-[#14213d] px-4 py-3 text-sm font-medium text-white shadow-xl"
        >
          <Check size={16} className="shrink-0 text-emerald-400" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button type="button" aria-label="关闭提示" className="shrink-0 p-1" onClick={() => setNotice("")}>
            <X size={16} aria-hidden />
          </button>
        </p>
      )}

      <nav
        aria-label="主导航"
        className="pb-safe fixed inset-x-0 bottom-0 z-10 border-t border-[var(--border)] bg-[var(--surface)]/92 backdrop-blur"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-4">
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
              onClick={() => setTab(key)}
              className={`relative flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold transition ${
                tab === key ? "text-[var(--text)]" : "text-[var(--dim)]"
              }`}
            >
              <Icon size={21} aria-hidden />
              {label}
              {key === "dispatch" && stats.open > 0 && (
                <span className="absolute right-[calc(50%-26px)] top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold text-white">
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
    <div className="rounded-2xl bg-[var(--surface)] px-3 py-2.5 shadow-sm">
      <p className="flex items-center gap-1 whitespace-nowrap text-xs text-[var(--dim)]">
        <span style={{ color }} aria-hidden>{icon}</span>
        {label}
      </p>
      <p className="mt-0.5 text-lg font-black tabular-nums leading-tight" style={{ color }}>
        {value}
      </p>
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
<li className="rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm">
<div className="flex items-start gap-3">
{onToggle? (
<input
type="checkbox"
aria-label={`标记「${dispatch.task}」${dispatch.done? "未完成": "完成"}`}
checked={dispatch.done}
onChange={(e) => onToggle(dispatch.id, e.target.checked)}
className="mt-0.5 h-6 w-6 shrink-0 accent-emerald-500"
/>
): null}
<div className="min-w-0 flex-1">
<p className={dispatch.done? "font-medium": "font-medium"}>{dispatch.task}</p>
<p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
<span
className="rounded-full px-2 py-0.5 font-semibold text-white"
style={{ background: member?.color?? "#64748b"}}
>
{member?.name?? dispatch.memberKey}
</span>
<span className="rounded-full bg-[var(--soft)] px-2 py-0.5 font-semibold">
{dispatch.via === "manager"? "经总经理派": "董事长直派"}
</span>
<span
className="flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
style={{ color: meta.color, background: meta.bg}}
>
{active && <Loader2 size={11} className="animate-spin" aria-hidden />}
{dispatch.state === "failed" && <TriangleAlert size={11} aria-hidden />}
{meta.label}
</span>
<time>{formatTime(dispatch.createdAt)}</time>
</p>
{dispatch.result && (
<p className={`mt-2 whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed ${
dispatch.state === "failed"
? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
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
className="flex items-center gap-1 rounded-full bg-[#14213d] px-3 py-2 text-xs font-bold text-white"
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
className="mt-3 rounded-[1.75rem] border-2 bg-[var(--surface)] p-4 shadow-sm"
style={{ borderColor: member.color}}
>
<div className="flex items-start justify-between gap-3">
<div className="flex items-center gap-3">
<Avatar member={member} size={46} />
<div>
<h2 className="text-xl font-black leading-tight">{member.name}</h2>
<p className="text-sm text-[var(--dim)]">{member.title}</p>
</div>
</div>
<div className="text-right">
<p className="text-xs text-[var(--dim)]">真实完成</p>
<p className="text-2xl font-black tabular-nums leading-tight">{member.completed}</p>
</div>
</div>
<p
className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
style={{ color: STATUS_META[member.status].color, background: STATUS_META[member.status].bg}}
>
<span className="live-dot h-1.5 w-1.5 rounded-full" style={{ background: STATUS_META[member.status].color}} aria-hidden />
现在：{activity?? STATUS_META[member.status].label}
</p>

<form onSubmit={submitDispatch} className="mt-3">
<label htmlFor="dispatch-task" className="text-sm font-bold">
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
className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--soft)] px-3.5 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--dim)]"
/>
<button
type="submit"
disabled={dispatching}
className="flex shrink-0 items-center gap-1.5 rounded-2xl px-4 py-3 font-bold text-white shadow transition disabled:opacity-50"
style={{ background: member.color}}
>
{dispatching? <Loader2 size={16} className="animate-spin" aria-hidden />: <Send size={16} aria-hidden />}
派单
</button>
</div>
{member.key!== "muse" && <ViaToggle via={via} setVia={setVia} memberName={member.name} />}
{taskError && <p role="alert" className="mt-1 text-sm text-red-600">{taskError}</p>}
<p className="mt-1.5 text-xs text-[var(--dim)]">
真实下发执行：董事长会指着{via === "manager" && member.key!== "muse"? "总经理": member.name}发话，
TA 走回工位开工，结果回写到派活记录。状态按真实进度走，不假装。
</p>
</form>

{latest && (
<div className="mt-3">
<h3 className="mb-1.5 text-sm font-bold">最近一单</h3>
<ul>
<DispatchCard dispatch={latest} member={member} onRetry={onRetry} />
</ul>
</div>
)}

<div className="mt-4">
<p className="text-sm font-bold">无派活时的状态</p>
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
className={`rounded-2xl px-3 py-2.5 text-left text-sm font-bold transition disabled:opacity-40 ${
active? "text-white shadow": "bg-[var(--soft)] text-[var(--dim)]"
}`}
style={active? { background: STATUS_META[status].color}: undefined}
>
<span className="flex items-center gap-1.5">
<Icon size={16} aria-hidden /> {label}
</span>
<span className={`mt-0.5 block text-xs font-normal ${active? "text-white/75": ""}`}>{sub}</span>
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
<label htmlFor="quota-range" className="flex items-center justify-between text-sm font-semibold">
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
style={{ accentColor: member.color}}
/>
<button
type="button"
onClick={() => { onQuota(quota); setQuotaTouched(false);}}
disabled={!quotaTouched}
className="rounded-full bg-[#14213d] px-4 py-2 text-sm font-bold text-white transition disabled:opacity-40"
>
保存额度
</button>
{member.quotaPercent!== null && (
<button
type="button"
onClick={() => onQuota(null)}
className="rounded-full bg-[var(--soft)] px-3 py-2 text-sm font-semibold text-[var(--dim)]"
>
清除
</button>
)}
</div>
</div>

<dl className="mt-4 grid gap-2 rounded-3xl bg-[var(--soft)] p-3.5 text-sm leading-relaxed sm:grid-cols-3">
<div>
<dt className="font-bold" style={{ color: member.color}}>负责什么</dt>
<dd className="mt-0.5">{member.roleDesc}</dd>
</div>
<div>
<dt className="font-bold" style={{ color: member.color}}>什么时候派它</dt>
<dd className="mt-0.5">{member.whenDispatch}</dd>
</div>
<div>
<dt className="font-bold" style={{ color: member.color}}>怎么省额度</dt>
<dd className="mt-0.5">{member.saveQuota}</dd>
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
<h2 className="text-lg font-bold">派活记录</h2>
<p className="mt-1 text-sm text-[var(--dim)]">
每笔都是真实下发的指令：排队接单 → 执行中 → 完成附结果，失败附原因可重试。
</p>
<form onSubmit={submit} className="mt-2 rounded-3xl bg-[var(--surface)] p-3 shadow-sm">
<div className="flex gap-2">
<select
aria-label="派给谁"
value={memberKey}
onChange={(e) => setMemberKey(e.target.value)}
className="max-w-[42%] shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--soft)] px-2.5 py-3 text-base text-[var(--text)]"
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
className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--soft)] px-3.5 py-3 text-base text-[var(--text)] outline-none"
/>
<button
type="submit"
disabled={adding}
className="flex shrink-0 items-center gap-1.5 rounded-2xl bg-[#14213d] px-4 py-3 font-bold text-white disabled:opacity-50"
>
{adding? <Loader2 size={15} className="animate-spin" aria-hidden />: <Send size={15} aria-hidden />}
派单
</button>
</div>
{memberKey!== "muse" && selectedMember && (
<ViaToggle via={via} setVia={setVia} memberName={selectedMember.name} />
)}
{error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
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
className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
filter === key? "bg-[#14213d] text-white": "bg-[var(--surface)] text-[var(--dim)] shadow-sm"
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
<h2 className="text-lg font-bold">{isPrompt? "提示词模板": "团队标准"}</h2>
<p className="mt-1 text-sm text-[var(--dim)]">
{isPrompt? "派活时复制一条，把里换成具体内容就能发。": "团队的规矩都记在这，改了就按新的来。"}
</p>

<ul className="mt-3 space-y-2">
{notes.map((note) => (
<li key={note.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
<div className="flex items-start justify-between gap-2">
<h3 className="font-bold">{note.title}</h3>
<div className="flex shrink-0 gap-1">
{isPrompt && (
<button
type="button"
aria-label={`复制提示词「${note.title}」`}
onClick={() => copy(note)}
className="flex items-center gap-1 rounded-full bg-[#14213d] px-3 py-1.5 text-xs font-bold text-white"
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

<form onSubmit={submit} className="mt-4 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
<h3 className="font-bold">{editingId? "编辑这一条": isPrompt? "新增提示词": "新增标准"}</h3>
<input
aria-label="标题"
value={title}
{...FIELDS.saveNote.title}
onChange={(e) => setTitle(e.target.value)}
placeholder="标题"
className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--soft)] px-3.5 py-3 text-base text-[var(--text)] outline-none"
/>
<textarea
aria-label="内容"
value={body}
{...FIELDS.saveNote.body}
rows={3}
onChange={(e) => setBody(e.target.value)}
placeholder={isPrompt? "提示词内容，留给每次填": "标准内容"}
className="mt-2 w-full rounded-2xl border border-[var(--border)] bg-[var(--soft)] px-3.5 py-3 text-base text-[var(--text)] outline-none"
/>
{error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
<div className="mt-2 flex gap-2">
<button type="submit" className="rounded-full bg-[#14213d] px-5 py-2.5 font-bold text-white">
{editingId? "保存修改": "添加"}
</button>
{editingId && (
<button type="button" onClick={reset} className="rounded-full bg-[var(--soft)] px-4 py-2.5 font-semibold text-[var(--dim)]">
取消编辑
</button>
)}
</div>
</form>
</section>
);
}
