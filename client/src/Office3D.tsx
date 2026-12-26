import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import museModel from "./assets/models/muse.glb";
import xiaohongModel from "./assets/models/xiaohong.glb";
import xiaoheiModel from "./assets/models/xiaohei.glb";
import codexModel from "./assets/models/codex.glb";
import minisModel from "./assets/models/minis.glb";
import beachModel from "./assets/models/beach.glb";
import {
  findPath, resolveCollision, segmentBlocked,
  OFFICE_OBSTACLES_F1, OFFICE_OBSTACLES_F2, F1_BOUNDS, F2_BOUNDS,
  type Obstacle,
} from "./nav";

export type MemberStatus = "idle" | "thinking" | "working" | "rest";
export type SceneTheme = "day" | "night";

export interface OfficeMember {
  key: string;
  name: string;
  color: string;
  status: MemberStatus;
}

/*
 * 角色模型：用户提供的归档（松间六位岗位角色）。
 * Mint Chibi Anime Catgirl 衍生，CC0 1.0；骨骼动画 Idle/Walk/SitDown/Typing/Coffee/Wave/Talk。
 * 岗位映射：Muse 总经理=Hana 团队协作，OpenClaw=多啦A 交互开发，
 * DeepSeek Harness=Ziggy 系统研发，Codex=大宝GPT 流动协作，
 * Minis=恒恒 咖啡与体验，董事长 MuTu=Gemini 视觉设计。
 */
const MODEL_URL: Record<string, string> = {
  muse: museModel,
  xiaohong: xiaohongModel,
  xiaohei: xiaoheiModel,
  codex: codexModel,
  minis: minisModel,
};

const STATUS_COLOR: Record<MemberStatus, string> = {
  idle: "#38bdf8",
  thinking: "#f59e0b",
  working: "#22c55e",
  rest: "#a78bfa",
};

/* 点击对话目标：成员 / 董事长 / 鱼鱼 / 大熊，全部可对话下指令 */
export interface TapTarget {
  kind: "member" | "chairman" | "fish" | "bear";
  key: string;
  name: string;
  line: string;
}

export interface FishSpec {
  key: string;
  name: string;
  title: string;
  body: string;
  lid: string;
  lip: string;
  shirt: string;
  pants: string;
  height: number;
  width: number;
  x: number;
  accessory: "belt" | "peace" | "tall" | "spots" | "cup";
  lines: string[];
}

/* 鱼鱼小队：按用户发的 Happy EveryDay 鱼人物图，一楼迎宾排排站 */
export const FISH_CREW: FishSpec[] = [
  {
    key: "fish-beige", name: "阿呆", title: "鱼鱼小队 · 迎宾",
    body: "#e8d9ae", lid: "#b8a06a", lip: "#c07f3e", shirt: "#e8d9ae", pants: "#1d7fd1",
    height: 1.02, width: 0.34, x: -5.95, accessory: "belt",
    lines: ["……（慢半拍）董事长好。", "我站这儿迎宾，谁来都先过我这关。", "有指令？说吧，我传给 Muse 总经理。"],
  },
  {
    key: "fish-yellow", name: "阿黄", title: "鱼鱼小队 · 气氛组",
    body: "#f5c518", lid: "#a8a02e", lip: "#7a6fd0", shirt: "#8a8f1f", pants: "#17a2b8",
    height: 1.22, width: 0.46, x: -5.35, accessory: "peace",
    lines: ["耶！董事长来啦，今天也要 Happy EveryDay！", "气氛组报到，派活我帮你喊人！", "指令交给我，传话绝不掉链子。"],
  },
  {
    key: "fish-orange", name: "阿橙", title: "鱼鱼小队 · 队长",
    body: "#f26a1b", lid: "#d94f04", lip: "#f2b04e", shirt: "#6db3f2", pants: "#f26a1b",
    height: 1.52, width: 0.42, x: -4.75, accessory: "tall",
    lines: ["队长阿橙在此，鱼鱼小队全员到齐。", "站得高看得远，办公室风吹草动我都盯着。", "董事长下指令，我立刻转达总经理。"],
  },
  {
    key: "fish-blue", name: "阿蓝", title: "鱼鱼小队 · 观察员",
    body: "#57c8e8", lid: "#1d8fc4", lip: "#f28bb4", shirt: "#ffffff", pants: "#e01f2e",
    height: 1.32, width: 0.5, x: -4.15, accessory: "spots",
    lines: ["（眯眼）我都看见了，谁在摸鱼我都知道。", "观察员阿蓝，汇报完毕。", "要派活？写下来，我传给 Muse。"],
  },
  {
    key: "fish-brown", name: "阿棕", title: "鱼鱼小队 · 茶水担当",
    body: "#b06a35", lid: "#8a4f24", lip: "#f2c4a7", shirt: "#8b5cf6", pants: "#8b5cf6",
    height: 0.84, width: 0.44, x: -3.55, accessory: "cup",
    lines: ["董事长喝茶吗？我这杯刚泡好。", "茶水间归我管，咖啡也行。", "指令给我，我边送茶边传话。"],
  },
];

export const BEAR_INFO = {
  key: "bear",
  name: "熊哥",
  title: "办公室保镖 · 墨镜大熊",
  color: "#5b3a24",
  lines: [
    "吼——董事长，熊哥在此，谁敢捣乱？",
    "墨镜一戴，谁都不爱。除了董事长。",
    "有指令尽管说，我吼一嗓子全办公室都听见。",
    "巡逻中。茶水间、杂物间、厕所都安全。",
  ],
};

// 工位：一楼办公区一排，总经理居中；二楼是董事长办公室 + 会议室。
const DESK_X: Record<string, number> = {
  xiaohong: -4.6,
  xiaohei: -2.3,
  muse: 0,
  codex: 2.3,
  minis: 4.6,
};
const DESK_Z = -0.95;
const CHAIR_Z = -1.6;

// 二楼与楼梯（左侧楼梯上下）
export const FLOOR2_Y = 2.25;
const STAIR_X = -6.0;
const STAIR_TOP = { x: STAIR_X, y: FLOOR2_Y, z: -2.8 };
const CHAIRMAN_POS = { x: -2.45, y: FLOOR2_Y, z: -3.88 };
const MUSE_UPSTAIRS = { x: -2.45, y: FLOOR2_Y, z: -3.02 };

type Pose =
  | "desk" | "read" | "sofaRead" | "rest" | "treadmill" | "stretch"
  | "coffee" | "whiteboard" | "window" | "pod" | "talk" | "stand";
type ClipName = "Idle" | "Walk" | "SitDown" | "Typing" | "Coffee" | "Wave" | "Talk";

interface Spot {
  id: string;
  x: number;
  z: number;
  y?: number;
  heading: number;
  pose: Pose;
  label: string;
  bubble: string;
  walkLabel: string;
  weight: number;
}

const LEISURE_SPOTS: Spot[] = [
  { id: "read1", x: -5.0, z: 2.45, heading: 0.38, pose: "read", label: "看书中", bubble: "📖 看书", walkLabel: "去看书", weight: 3 },
  { id: "read2", x: -3.62, z: 3.22, heading: -0.12, pose: "read", label: "看书中", bubble: "📖 看书", walkLabel: "去看书", weight: 3 },
  { id: "sofa", x: -2.3, z: 3.48, heading: 0.05, pose: "sofaRead", label: "沙发看书中", bubble: "📖 看书", walkLabel: "去沙发", weight: 2 },
  { id: "treadmill", x: 4.88, z: 2.3, heading: -0.22, pose: "treadmill", label: "跑步机运动中", bubble: "🏃 运动", walkLabel: "去运动", weight: 3 },
  { id: "stretch", x: 3.02, z: 3.42, heading: -0.18, pose: "stretch", label: "拉伸运动中", bubble: "🤸 拉伸", walkLabel: "去运动", weight: 3 },
  { id: "coffee", x: 0.72, z: -2.62, heading: Math.PI, pose: "coffee", label: "茶水间喝咖啡", bubble: "☕ 咖啡", walkLabel: "去茶水间", weight: 2 },
  { id: "water", x: 0.55, z: -2.5, heading: Math.PI, pose: "stand", label: "茶水间喝水中", bubble: "💧 喝水", walkLabel: "去茶水间", weight: 1 },
  { id: "whiteboard", x: -1.15, z: 2.32, heading: Math.PI, pose: "whiteboard", label: "看白板复盘中", bubble: "📋 复盘", walkLabel: "去看白板", weight: 2 },
  { id: "pod", x: 3.45, z: 0.45, heading: 2.2, pose: "talk", label: "圆桌碰头中", bubble: "💬 碰头", walkLabel: "去圆桌", weight: 2 },
  { id: "window", x: -4.85, z: 1.35, heading: -0.7, pose: "window", label: "楼梯口等 Muse", bubble: "🪜 楼梯口", walkLabel: "去楼梯口", weight: 1 },
  { id: "roundtable", x: 2.05, z: 1.5, heading: -2.35, pose: "talk", label: "圆桌碰头中", bubble: "💬 碰头", walkLabel: "去圆桌", weight: 2 },
];
const REST_SPOT: Spot = {
  id: "rest", x: -1.58, z: 3.48, heading: 0.02, pose: "rest",
  label: "沙发休息中", bubble: "💤 休息", walkLabel: "回休息区", weight: 1,
};
const WANDER_POINTS: [number, number][] = [
  [-3.4, 0.4], [-1.2, 0.85], [1.1, 0.35], [3.6, 2.2], [0, 0.3],
  [-4.6, 0.3], [4.6, 0.3], [1.9, 1.9], [-2.3, 0.3], [0.6, 2.15],
];
const INITIAL_SPOT: Record<string, string> = {
  muse: "read1", xiaohong: "treadmill", xiaohei: "wander",
  codex: "stretch", minis: "coffee",
};

/* ---------------- 场景注册表（派单 #5/#6 接入） ----------------
 * 新增场景 = 在 SCENE_REGISTRY 加一份 SceneDef：
 * 环境 GLB 地址（可为 null 表示代码手搭）+ 工位/休闲/休息/漫游坐标表
 * + 董事长与 Muse 听令位置 + 活动边界 + 相机。运行时点按钮即切换，
 * 角色按坐标表重新落位，派活/状态/动画逻辑与场景无关、不用改。
 * 度假场景模型：3dassets.dev「Beach Surf and Paddle Kit」整包 starter scene
 * （CC0 1.0，4.1 MB，208k tris；字节已下载进 assets/models/beach.glb 自有存储，
 * 来源 https://cdn.3dassets.dev/assets/39465/v1/model.glb），董事长 2026-12-24 指定接入。
 */
export type SceneId = "office" | "beach";

export interface SceneDef {
  id: SceneId;
  label: string;
  emoji: string;
  /** 环境整包 GLB；null = 代码手搭（办公室） */
  glbUrl: string | null;
  glbScale: number;
  glbY: number;
  deskX: Record<string, number>;
  deskZ: number;
  workLabel: string;
  leisureSpots: Spot[];
  restSpot: Spot;
  wanderPoints: [number, number][];
  chairmanPos: { x: number; y: number; z: number };
  museSpot: Spot;
  bounds: { x: number; zMin: number; zMax: number };
  camTarget: [number, number, number];
  radiusScale: number;
}

const BEACH_LEISURE: Spot[] = [
  { id: "b-read1", x: -4.6, z: 0.9, heading: 0.3, pose: "read", label: "遮阳伞下看书", bubble: "📖 看书", walkLabel: "去遮阳伞下", weight: 3 },
  { id: "b-read2", x: 3.9, z: 1.15, heading: -0.25, pose: "read", label: "沙滩椅看书", bubble: "📖 看书", walkLabel: "去沙滩椅", weight: 3 },
  { id: "b-coffee", x: -2.2, z: -1.35, heading: 0.15, pose: "coffee", label: "海边喝椰子咖啡", bubble: "☕ 咖啡", walkLabel: "去喝咖啡", weight: 2 },
  { id: "b-stretch", x: 5.1, z: 0.1, heading: -0.4, pose: "stretch", label: "沙滩拉伸运动", bubble: "🤸 拉伸", walkLabel: "去拉伸", weight: 3 },
  { id: "b-talk1", x: 1.6, z: 1.7, heading: -2.4, pose: "talk", label: "海边碰头聊天", bubble: "💬 聊天", walkLabel: "去海边", weight: 2 },
  { id: "b-talk2", x: -1.4, z: 1.95, heading: 2.5, pose: "talk", label: "海边碰头聊天", bubble: "💬 聊天", walkLabel: "去海边", weight: 2 },
  { id: "b-stand", x: 0.2, z: 2.45, heading: 0, pose: "stand", label: "看海发呆", bubble: "🌊 看海", walkLabel: "去看海", weight: 2 },
  { id: "b-window", x: -5.6, z: -0.7, heading: 0.8, pose: "window", label: "瞭望塔下待命", bubble: "🗼 待命", walkLabel: "去瞭望塔", weight: 1 },
];

export const SCENE_REGISTRY: SceneDef[] = [
  {
    id: "office", label: "办公室", emoji: "🏢",
    glbUrl: null, glbScale: 1, glbY: 0,
    deskX: DESK_X, deskZ: CHAIR_Z, workLabel: "工位",
    leisureSpots: LEISURE_SPOTS, restSpot: REST_SPOT, wanderPoints: WANDER_POINTS,
    chairmanPos: CHAIRMAN_POS,
    museSpot: {
      id: "upstairs", x: MUSE_UPSTAIRS.x, z: MUSE_UPSTAIRS.z, y: MUSE_UPSTAIRS.y,
      heading: Math.PI, pose: "talk",
      label: "二楼等董事长指令", bubble: "🫡 董事长，请下指令",
      walkLabel: "上楼", weight: 1,
    },
    bounds: { x: 6.05, zMin: -4.15, zMax: 4.3 },
    camTarget: [0, 1.3, 0.15], radiusScale: 1,
  },
  {
    id: "beach", label: "沙滩", emoji: "🏖️",
    // 3dassets.dev Beach Surf and Paddle Kit starter scene（CC0，本地自有字节）
    glbUrl: beachModel,
    glbScale: 0.55, glbY: -0.16,
    deskX: { xiaohong: -5.3, xiaohei: -2.65, muse: 0, codex: 2.65, minis: 5.3 },
    deskZ: -0.55, workLabel: "沙滩工位",
    leisureSpots: BEACH_LEISURE,
    restSpot: {
      id: "b-rest", x: 4.7, z: 2.0, heading: -0.2, pose: "rest",
      label: "躺椅休息中", bubble: "💤 休息", walkLabel: "回躺椅", weight: 1,
    },
    wanderPoints: [
      [-4.2, 0.2], [-1.6, 1.1], [1.2, 0.3], [3.6, 1.0], [0.1, -1.5],
      [-5.2, -1.2], [5.4, -0.9], [2.2, 2.2], [-2.6, -0.4], [0.7, 1.8],
    ],
    chairmanPos: { x: -3.6, y: 0, z: -2.55 },
    museSpot: {
      id: "b-summon", x: -3.6, z: -1.65, heading: Math.PI, pose: "talk",
      label: "董事长面前等指令", bubble: "🫡 董事长，请下指令",
      walkLabel: "去董事长面前", weight: 1,
    },
    bounds: { x: 6.6, zMin: -3.4, zMax: 3.1 },
    camTarget: [0, 0.9, 0], radiusScale: 1.18,
  },
];

export function sceneById(id: SceneId): SceneDef {
  return SCENE_REGISTRY.find((d) => d.id === id) ?? SCENE_REGISTRY[0]!;
}

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
function damp(cur: number, target: number, rate: number, dt: number) {
  return lerp(cur, target, 1 - Math.exp(-rate * dt));
}
function dampAngle(cur: number, target: number, rate: number, dt: number) {
  let diff = (target - cur) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * (1 - Math.exp(-rate * dt));
}
function std(hex: string, rough = 0.65, metal = 0) {
  return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
}
function rbox(w: number, h: number, d: number, r: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2.01)), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function box(w: number, h: number, d: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function ball(r: number, material: THREE.Material, w = 24, h = 18) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, w, h), material);
  mesh.castShadow = true;
  return mesh;
}
function cyl(rt: number, rb: number, h: number, material: THREE.Material, seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8; // 近景放大时纹理不糊
  return { canvas, ctx, texture };
}

function pillSprite(text: string, opts: { bg: string; fg: string; dot?: string; fontPx?: number; height?: number }) {
  const fontPx = opts.fontPx ?? 40;
  const pad = 24;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return new THREE.Sprite();
  measure.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  const textW = Math.ceil(measure.measureText(text).width);
  const dotW = opts.dot ? fontPx * 0.72 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = textW + pad * 2 + dotW;
  canvas.height = fontPx + pad * 1.25;
  const c = canvas.getContext("2d");
  if (!c) return new THREE.Sprite();
  c.shadowColor = "rgba(38,42,48,0.28)";
  c.shadowBlur = 10;
  c.shadowOffsetY = 3;
  c.beginPath();
  c.roundRect(3, 3, canvas.width - 6, canvas.height - 6, canvas.height / 2);
  c.fillStyle = opts.bg;
  c.fill();
  c.shadowColor = "transparent";
  let tx = canvas.width / 2;
  if (opts.dot) {
    c.beginPath();
    c.arc(pad + fontPx * 0.24, canvas.height / 2, fontPx * 0.24, 0, Math.PI * 2);
    c.fillStyle = opts.dot;
    c.fill();
    tx += dotW / 2;
  }
  c.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  c.fillStyle = opts.fg;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, tx, canvas.height / 2 + 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  const height = opts.height ?? 0.3;
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1);
  sprite.userData.baseScale = { x: sprite.scale.x, y: sprite.scale.y };
  sprite.renderOrder = 20;
  return sprite;
}

/* 气泡对话：白底圆角 + 小尾巴指向头顶，长台词自动换行（最多 3 行），
   近景放大时按镜头距离等比缩小，不糊脸。 */
function speechBubbleSprite(text: string, accent = "#c9a355") {
  const fontPx = 34;
  const lineH = 44;
  const maxChars = 13;
  const chars = [...text];
  const lines: string[] = [];
  for (let i = 0; i < chars.length && lines.length < 3; i += maxChars) {
    lines.push(chars.slice(i, i + maxChars).join(""));
  }
  if (chars.length > maxChars * 3 && lines[2]) lines[2] = `${lines[2].slice(0, maxChars - 1)}…`;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return new THREE.Sprite();
  measure.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  const textW = Math.max(...lines.map((l) => measure.measureText(l).width), fontPx * 2);
  const padX = 30;
  const padY = 20;
  const tailH = 20;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(textW + padX * 2);
  canvas.height = Math.ceil(lines.length * lineH + padY * 2 + tailH);
  const c = canvas.getContext("2d");
  if (!c) return new THREE.Sprite();
  const bw = canvas.width - 6;
  const bh = canvas.height - tailH - 6;
  c.shadowColor = "rgba(38,42,48,0.3)";
  c.shadowBlur = 12;
  c.shadowOffsetY = 4;
  c.beginPath();
  c.roundRect(3, 3, bw, bh, 26);
  c.fillStyle = "rgba(255,253,244,0.98)";
  c.fill();
  c.shadowColor = "transparent";
  // 小尾巴（指向人物头顶）
  c.beginPath();
  c.moveTo(canvas.width / 2 - 15, bh + 1);
  c.lineTo(canvas.width / 2 + 15, bh + 1);
  c.lineTo(canvas.width / 2, canvas.height - 3);
  c.closePath();
  c.fillStyle = "rgba(255,253,244,0.98)";
  c.fill();
  // 顶部身份色小条
  c.beginPath();
  c.roundRect(canvas.width / 2 - 26, 10, 52, 7, 4);
  c.fillStyle = accent;
  c.fill();
  c.font = `600 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  c.fillStyle = "#2e333b";
  c.textAlign = "center";
  c.textBaseline = "middle";
  lines.forEach((line, i) => {
    c.fillText(line, canvas.width / 2, padY + 8 + lineH * (i + 0.5));
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  const height = 0.3 + lines.length * 0.19;
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1);
  sprite.userData.baseScale = { x: sprite.scale.x, y: sprite.scale.y };
  sprite.renderOrder = 21;
  return sprite;
}

/* ---------------- 骨骼模型角色 ---------------- */

interface Rig {
  key: string;
  name: string;
  color: string;
  root: THREE.Group;
  model: THREE.Group | null;
  mixer: THREE.AnimationMixer | null;
  actions: Map<ClipName, THREE.AnimationAction>;
  currentClip: ClipName | null;
  currentAction: THREE.AnimationAction | null;
  cup: THREE.Object3D | null;
  headBone: THREE.Object3D | null;
  book: THREE.Group;
  nameplate: THREE.Sprite;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  bubble: THREE.Sprite | null;
  bubbleText: string;
  bubbleLift: number;
  bubbleHoldUntil: number; // 对话气泡展示期内不被状态气泡覆盖
  pendingBubble: string;
  socialKey: string | null;
  greetUntil: number;
  greetHeading: number;
  phase: number;
  seated: boolean;
  reactUntil: number;
  squashUntil: number;
  // 行为状态机（summon = 被董事长召唤上楼等指令，guide = 点地面引导走动）
  category: "desk" | "leisure" | "rest" | "summon" | "guide" | "none";
  phaseState: "walking" | "acting";
  path: THREE.Vector3[];
  targetSpot: Spot | null;
  targetPose: Pose;
  finalHeading: number;
  actTimer: number;
  label: string;
  wanderLeft: number;
  stuckTimer: number;
  stuckAnchor: { x: number; z: number };
  stuckCount: number;
}

const MODEL_SCALE = 0.92;
const MODEL_GROUND_Y = 0.955; // 模型原点离地高度（归档参考值）

function setClip(
  rig: Rig, clip: ClipName,
  opts: { loop?: boolean; timeScale?: number; fade?: number } = {},
) {
  const action = rig.actions.get(clip);
  if (!action || !rig.mixer) return;
  const loop = opts.loop ?? true;
  const timeScale = opts.timeScale ?? 1;
  if (rig.currentAction === action && rig.currentClip === clip) {
    action.setEffectiveTimeScale(timeScale);
    return;
  }
  const old = rig.currentAction;
  action.reset();
  action.enabled = true;
  action.setEffectiveWeight(1);
  action.setEffectiveTimeScale(timeScale);
  action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  action.clampWhenFinished = !loop;
  action.play();
  if (old && old !== action) {
    const fade = opts.fade ?? 0.32;
    if (fade > 0) action.crossFadeFrom(old, fade, false);
    else old.stop();
  }
  rig.currentAction = action;
  rig.currentClip = clip;
  if (rig.cup) rig.cup.visible = clip === "Coffee";
  rig.seated = clip === "SitDown" || clip === "Typing" || clip === "Coffee";
}

function poseClip(pose: Pose, status: MemberStatus): { clip: ClipName; loop: boolean; timeScale: number } {
  switch (pose) {
    case "desk":
      return status === "thinking"
        ? { clip: "SitDown", loop: false, timeScale: 1 }
        : { clip: "Typing", loop: true, timeScale: 1 };
    case "read": case "sofaRead": case "pod": case "rest":
      return { clip: "SitDown", loop: false, timeScale: 0.9 };
    case "coffee":
      return { clip: "Coffee", loop: true, timeScale: 1 };
    case "treadmill":
      return { clip: "Walk", loop: true, timeScale: 2.15 };
    case "stretch":
      return { clip: "Wave", loop: true, timeScale: 0.55 };
    case "whiteboard": case "talk":
      return { clip: "Talk", loop: true, timeScale: 0.9 };
    default:
      return { clip: "Idle", loop: true, timeScale: 1 };
  }
}

function buildRig(member: OfficeMember): Rig {
  const root = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.026, 10, 48),
    new THREE.MeshBasicMaterial({ color: STATUS_COLOR[member.status], transparent: true, opacity: 0.95 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.025;
  root.add(ring);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.4, 40),
    new THREE.MeshBasicMaterial({ color: STATUS_COLOR[member.status], transparent: true, opacity: 0.13, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.015;
  root.add(disc);

  const nameplate = pillSprite(member.name, {
    bg: "rgba(255,253,244,0.94)", fg: "#31363f", dot: member.color, fontPx: 32, height: 0.24,
  });
  nameplate.position.y = 1.95;
  root.add(nameplate);

  // 膝上书（看书姿势时出现）
  const book = new THREE.Group();
  const cover = rbox(0.42, 0.035, 0.3, 0.012, std(member.color, 0.6));
  const pages = rbox(0.39, 0.028, 0.27, 0.01, std("#fffaf0", 0.9));
  pages.position.y = 0.018;
  const spine = box(0.02, 0.04, 0.27, std("#8a6d4b", 0.7));
  spine.position.y = 0.02;
  book.add(cover, pages, spine);
  book.position.set(0, 0.45, 0.33);
  book.rotation.x = -0.68;
  book.visible = false;
  root.add(book);

  return {
    key: member.key, name: member.name, color: member.color,
    root, model: null, mixer: null, actions: new Map(),
    currentClip: null, currentAction: null, cup: null, headBone: null,
    book, nameplate, ring, disc,
    bubble: null, bubbleText: "", bubbleLift: 0.36, bubbleHoldUntil: 0, pendingBubble: "", socialKey: null,
    greetUntil: 0, greetHeading: 0,
    phase: Math.random() * Math.PI * 2,
    seated: false, reactUntil: 0, squashUntil: 0,
    category: "none", phaseState: "acting", path: [],
    targetSpot: null, targetPose: "stand", finalHeading: 0,
    actTimer: 8, label: "待命中", wanderLeft: 0,
    stuckTimer: 0, stuckAnchor: { x: 0, z: 0 }, stuckCount: 0,
  };
}

const sharedNormal: { tex: THREE.Texture | null } = { tex: null };
const sharedOrm: { tex: THREE.Texture | null } = { tex: null };

async function loadModelInto(rig: Rig, url: string, scale = MODEL_SCALE): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;
  model.scale.setScalar(scale);
  model.position.set(-0.1 * scale, MODEL_GROUND_Y * scale, -0.14 * scale);
  model.traverse((obj) => {
    obj.userData.memberKey = rig.key;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      // 六个模型共享法线/ORM 贴图，只留一份省显存
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.isMeshStandardMaterial) {
        // 近景放大服饰/脸部纹理清晰：各向异性拉满
        for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
          if (tex) tex.anisotropy = 8;
        }
        if (mat.normalMap) {
          if (sharedNormal.tex && mat.normalMap !== sharedNormal.tex) {
            mat.normalMap.dispose();
            mat.normalMap = sharedNormal.tex;
          } else sharedNormal.tex = mat.normalMap;
        }
        if (mat.roughnessMap) {
          if (sharedOrm.tex && mat.roughnessMap !== sharedOrm.tex) {
            mat.roughnessMap.dispose();
            mat.roughnessMap = sharedOrm.tex;
            mat.metalnessMap = sharedOrm.tex;
          } else sharedOrm.tex = mat.roughnessMap;
        }
      }
    }
  });
  rig.model = model;
  rig.root.add(model);
  rig.cup = model.getObjectByName("CoffeeMug") ?? null;
  if (rig.cup) rig.cup.visible = false;
  rig.headBone = model.getObjectByName("Head") ?? null;
  rig.mixer = new THREE.AnimationMixer(model);
  for (const clip of gltf.animations) {
    rig.actions.set(clip.name as ClipName, rig.mixer.clipAction(clip));
  }
  // 按当前行为立刻接上动作
  const { clip, loop, timeScale } = rig.phaseState === "walking"
    ? { clip: "Walk" as ClipName, loop: true, timeScale: 1 }
    : poseClip(rig.targetPose, "working");
  setClip(rig, clip, { loop, timeScale, fade: 0 });
}

/* ---------------- 董事长 MuTu：自主进化，不死坐喝茶 ----------------
 * root 是董事长本人（会起身、踱步、下楼视察、回座），home 是留在二楼的
 * 老板椅/茶桌/地毯（沙滩场景随办公室环境一起隐藏）。喝茶只是状态之一：
 * 还会抽雪茄、伸展、二楼看文化墙/俯瞰大厅、下楼巡视一圈再自己回座。 */
interface ChairmanRig {
  root: THREE.Group;
  home: THREE.Group;
  rig: Rig;
  shades: THREE.Group;
  shin: {
    group: THREE.Group; head: THREE.Group; armL: THREE.Group; armR: THREE.Group;
    legL: THREE.Group; legR: THREE.Group; kneeL: THREE.Group; kneeR: THREE.Group;
    cup: THREE.Group; cigar: THREE.Group; cigarSmoke: THREE.Mesh[]; ember: THREE.Mesh;
  };
  steam: THREE.Mesh[];
  bubble: THREE.Sprite | null;
  reactUntil: number;
  pointUntil: number;
  pointKey: string;
  homeHeading: number;
  nextAdjustAt: number;
  adjustUntil: number;
}

function buildChairman(scene: THREE.Scene): ChairmanRig {
  const root = new THREE.Group();
  root.position.set(CHAIRMAN_POS.x, CHAIRMAN_POS.y, CHAIRMAN_POS.z);
  const homeHeading = 0.14;
  root.rotation.y = homeHeading;
  // 家具锚点：老板椅/茶桌/地毯留在二楼，董事长本人走开时不带走家具
  const home = new THREE.Group();
  home.position.set(CHAIRMAN_POS.x, CHAIRMAN_POS.y, CHAIRMAN_POS.z);
  home.rotation.y = homeHeading;

  // 深绿金边地毯
  const rugDisc = new THREE.Mesh(new THREE.CircleGeometry(1.02, 44),
    new THREE.MeshStandardMaterial({ color: "#2e333b", roughness: 0.95 }));
  rugDisc.rotation.x = -Math.PI / 2;
  rugDisc.position.y = 0.035;
  rugDisc.receiveShadow = true;
  const rugRing = new THREE.Mesh(new THREE.TorusGeometry(0.99, 0.022, 10, 56),
    new THREE.MeshBasicMaterial({ color: "#a08c5f" }));
  rugRing.rotation.x = Math.PI / 2;
  rugRing.position.y = 0.04;
  home.add(rugDisc, rugRing);

  // 老板椅：高背皮椅 + 黄铜五星脚（座高贴合模型坐姿）
  const leather = std("#2e2119", 0.55);
  const leatherLight = std("#453325", 0.6);
  const brass = std("#a08c5f", 0.32, 0.8);
  const chair = new THREE.Group();
  chair.position.z = -0.1;
  const seat = rbox(0.8, 0.16, 0.74, 0.07, leather);
  seat.position.y = 0.3;
  const back = rbox(0.84, 1.25, 0.18, 0.09, leather);
  back.position.set(0, 0.95, -0.36);
  back.rotation.x = -0.08;
  const backInset = rbox(0.64, 1.02, 0.07, 0.06, leatherLight);
  backInset.position.set(0, 0.95, -0.27);
  backInset.rotation.x = -0.08;
  chair.add(seat, back, backInset);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const btn = ball(0.026, brass, 10, 8);
      btn.scale.z = 0.5;
      btn.position.set(-0.19 + col * 0.19, 0.58 + row * 0.25, -0.22 + row * 0.02);
      chair.add(btn);
    }
  }
  for (const side of [-1, 1]) {
    const arm = rbox(0.15, 0.1, 0.68, 0.05, leather);
    arm.position.set(0.48 * side, 0.56, -0.02);
    const armPost = rbox(0.11, 0.24, 0.13, 0.04, leather);
    armPost.position.set(0.48 * side, 0.4, 0.22);
    const armTrim = rbox(0.16, 0.028, 0.69, 0.012, brass);
    armTrim.position.set(0.48 * side, 0.625, -0.02);
    chair.add(arm, armPost, armTrim);
  }
  const pole = cyl(0.045, 0.045, 0.24, brass, 14);
  pole.position.y = 0.14;
  chair.add(pole);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const spoke = box(0.5, 0.04, 0.075, brass);
    spoke.position.set(Math.cos(a) * 0.25, 0.05, Math.sin(a) * 0.25);
    spoke.rotation.y = -a;
    const caster = ball(0.048, std("#1a1a1a", 0.4), 12, 10);
    caster.position.set(Math.cos(a) * 0.5, 0.048, Math.sin(a) * 0.5);
    chair.add(spoke, caster);
  }
  home.add(chair);

  // 董事长本人（骨骼模型，坐老板椅喝茶；派指令时 Talk 手势指人）
  const rig = buildRig({ key: "chairman", name: "董事长 MuTu", color: "#a08c5f", status: "idle" });
  rig.root.position.set(0, 0.02, 0.02);
  rig.ring.visible = false;
  rig.disc.visible = false;
  rig.nameplate.position.y = 1.78;
  // 铭牌换金底（原铭牌挂在 rig.root 上，必须从那里摘，只留一块）
  rig.root.remove(rig.nameplate);
  const plate = pillSprite("董事长 MuTu", {
    bg: "#2e333b", fg: "#f0cf82", dot: "#a08c5f", fontPx: 33, height: 0.26,
  });
  plate.position.y = 1.92;
  rig.nameplate = plate;
  rig.root.add(plate);
  rig.targetPose = "coffee";
  root.add(rig.root);

  /* 墨镜（帅气逼人😎）：直接挂到 Head 骨骼上，位置/转头/低头全跟随。
     坐标为骨骼本地（模型单位）：眼位在骨骼上方 0.12、前方 0.245（按模型
     眼睛贴图实测），镜片平面略贴脸不陷不飘，镜腿收进头发两侧。 */
  const shades = new THREE.Group();
  shades.position.set(0, 0.12, 0.252);
  const lensMat = new THREE.MeshStandardMaterial({ color: "#0a0c10", roughness: 0.12, metalness: 0.55 });
  for (const side of [-1, 1]) {
    const lens = rbox(0.175, 0.135, 0.035, 0.032, lensMat);
    lens.position.set(0.105 * side, 0, 0);
    lens.rotation.y = 0.12 * side;
    const glint = box(0.032, 0.095, 0.01, new THREE.MeshBasicMaterial({ color: "#f0cf82", transparent: true, opacity: 0.8 }));
    glint.position.set(0.078 * side, 0.008, 0.021);
    glint.rotation.z = 0.5;
    const temple = box(0.024, 0.024, 0.27, lensMat);
    temple.position.set(0.198 * side, 0.042, -0.135);
    shades.add(lens, glint, temple);
  }
  const bridge = box(0.075, 0.026, 0.03, lensMat);
  bridge.position.set(0, 0.038, 0.002);
  shades.add(bridge);
  shades.visible = true;
  shades.traverse((obj) => { obj.userData.memberKey = "chairman"; });

  /* 董事长形象：蜡笔小新（程序化建模，粗眉圆脸、红上衣黄短裤，坐老板椅喝茶） */
  const shin = (() => {
    const group = new THREE.Group();
    const skin = std("#ffd9b3", 0.65);
    const hairMat = std("#2b2118", 0.7);
    const red = std("#e23b2e", 0.75);
    const yellow = std("#f6c90e", 0.75);
    // 头部（大圆脸）
    const head = new THREE.Group();
    head.position.set(0, 1.24, 0.02);
    const hair = ball(0.355, hairMat, 32, 24);
    hair.scale.set(1.02, 0.94, 0.98);
    hair.position.set(0, 0.075, -0.055);
    const face = ball(0.335, skin, 32, 24);
    face.scale.set(1.0, 0.92, 0.94);
    face.position.set(0, -0.015, 0.045);
    head.add(hair, face);
    // 刘海锯齿
    for (let i = 0; i < 5; i++) {
      const fringe = box(0.11, 0.13, 0.05, hairMat);
      fringe.position.set(-0.22 + i * 0.11, 0.235 - Math.abs(i - 2) * 0.018, 0.27);
      fringe.rotation.z = (i - 2) * 0.16;
      head.add(fringe);
    }
    for (const side of [-1, 1]) {
      const ear = ball(0.075, skin, 16, 12);
      ear.position.set(0.335 * side, -0.03, 0.02);
      ear.scale.set(0.55, 0.85, 0.7);
      head.add(ear);
      // 招牌粗眉
      const brow = rbox(0.145, 0.042, 0.035, 0.018, hairMat);
      brow.position.set(0.135 * side, 0.145, 0.325);
      brow.rotation.z = -0.14 * side;
      head.add(brow);
      // 眼睛（墨镜后隐约可见）
      const eye = ball(0.032, std("#1c1c1e", 0.35), 14, 10);
      eye.scale.set(0.8, 1.25, 0.5);
      eye.position.set(0.125 * side, 0.015, 0.345);
      head.add(eye);
      // 腮红
      const cheek = ball(0.055, new THREE.MeshBasicMaterial({ color: "#f5a08c", transparent: true, opacity: 0.75 }), 14, 10);
      cheek.scale.set(1.15, 0.7, 0.3);
      cheek.position.set(0.215 * side, -0.115, 0.29);
      head.add(cheek);
    }
    const nose = ball(0.028, std("#f2bd8f", 0.6), 12, 10);
    nose.position.set(0, -0.055, 0.365);
    head.add(nose);
    const mouth = new THREE.Mesh(
      new THREE.TorusGeometry(0.055, 0.013, 8, 20, Math.PI),
      std("#8a4b2a", 0.5),
    );
    mouth.position.set(0.01, -0.145, 0.335);
    mouth.rotation.z = Math.PI + 0.25;
    head.add(mouth);
    group.add(head);
    // 红上衣躯干
    const torso = rbox(0.54, 0.44, 0.36, 0.14, red);
    torso.position.set(0, 0.8, 0);
    const belly = ball(0.27, red, 24, 18);
    belly.scale.set(1.0, 0.85, 0.72);
    belly.position.set(0, 0.74, 0.07);
    group.add(torso, belly);
    // 黄短裤
    const shorts = rbox(0.52, 0.26, 0.4, 0.09, yellow);
    shorts.position.set(0, 0.52, 0.06);
    group.add(shorts);
    // 手臂（肩部枢轴：左手端茶、右手发话指人/扶墨镜）
    const makeArm = (side: number) => {
      const arm = new THREE.Group();
      arm.position.set(0.3 * side, 0.94, 0.03);
      const sleeve = cyl(0.085, 0.075, 0.2, red, 16);
      sleeve.position.set(0.05 * side, -0.08, 0);
      sleeve.rotation.z = 0.5 * side;
      const forearm = cyl(0.055, 0.05, 0.3, skin, 14);
      forearm.position.set(0.13 * side, -0.26, 0.05);
      forearm.rotation.z = 0.35 * side;
      forearm.rotation.x = -0.35;
      const hand = ball(0.07, skin, 16, 12);
      hand.position.set(0.19 * side, -0.4, 0.13);
      arm.add(sleeve, forearm, hand);
      group.add(arm);
      return arm;
    };
    const armL = makeArm(-1);
    const armR = makeArm(1);
    // 左手茶杯（喝茶时出现；抽雪茄/走路时放下）
    const cup = new THREE.Group();
    const cupBody = cyl(0.055, 0.04, 0.07, std("#ffffff", 0.35), 16);
    cupBody.position.set(-0.2, -0.36, 0.15);
    const tea = cyl(0.048, 0.048, 0.012, std("#7a4a21", 0.4), 16);
    tea.position.set(-0.2, -0.325, 0.15);
    cup.add(cupBody, tea);
    armL.add(cup);
    /* 右手雪茄：棕身金环、灰烬、橙红火头（抽时才出现，带烟雾） */
    const cigar = new THREE.Group();
    cigar.position.set(0.19, -0.4, 0.16);
    cigar.rotation.set(1.15, 0, -0.35);
    const cigarBody = cyl(0.033, 0.036, 0.24, std("#6f4525", 0.72), 14);
    const cigarBand = cyl(0.037, 0.037, 0.045, std("#c9a355", 0.3, 0.75), 14);
    cigarBand.position.y = -0.055;
    const ash = cyl(0.03, 0.033, 0.05, std("#b8b4ac", 0.95), 12);
    ash.position.y = 0.14;
    const ember = ball(0.03, new THREE.MeshStandardMaterial({
      color: "#ff6a1a", emissive: new THREE.Color("#ff4d00"), emissiveIntensity: 1.6, roughness: 0.6,
    }), 12, 10);
    ember.position.y = 0.175;
    cigar.add(cigarBody, cigarBand, ash, ember);
    cigar.visible = false;
    armR.add(cigar);
    // 雪茄烟雾：挂在董事长根节点，运行时贴火头位置缓缓升起
    const cigarSmoke: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const puff = ball(0.04, new THREE.MeshBasicMaterial({
        color: "#e8edf2", transparent: true, opacity: 0, depthWrite: false,
      }), 12, 10);
      puff.userData.seed = i / 6;
      puff.visible = false;
      cigarSmoke.push(puff);
    }
    /* 腿：髋/膝双枢轴——坐姿大腿前伸小腿垂下，站起伸直，走路交替摆动 */
    const makeLeg = (side: number) => {
      const leg = new THREE.Group();
      leg.position.set(0.15 * side, 0.5, 0.1);
      const thigh = cyl(0.085, 0.075, 0.34, skin, 14);
      thigh.position.y = -0.17;
      leg.add(thigh);
      const knee = new THREE.Group();
      knee.position.y = -0.34;
      const shinLeg = cyl(0.062, 0.055, 0.32, skin, 14);
      shinLeg.position.y = -0.16;
      const sock = cyl(0.06, 0.058, 0.09, std("#ffffff", 0.8), 14);
      sock.position.y = -0.3;
      const shoe = rbox(0.13, 0.08, 0.24, 0.035, std("#33415c", 0.55));
      shoe.position.set(0, -0.36, 0.06);
      knee.add(shinLeg, sock, shoe);
      leg.add(knee);
      leg.rotation.x = -1.42; // 坐姿
      knee.rotation.x = 1.32;
      group.add(leg);
      return { leg, knee };
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);
    group.traverse((obj) => {
      obj.userData.memberKey = "chairman";
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) { mesh.castShadow = true; mesh.frustumCulled = false; }
    });
    return {
      group, head, armL, armR,
      legL: leftLeg.leg, legR: rightLeg.leg, kneeL: leftLeg.knee, kneeR: rightLeg.knee,
      cup, cigar, cigarSmoke, ember,
    };
  })();
  rig.root.add(shin.group);
  // 墨镜挂小新头部：眼位贴合，转头/点头全程戴正
  shades.position.set(0, 0.03, 0.345);
  shades.scale.setScalar(1.18);
  shin.head.add(shades);

  // 茶桌：茶壶 + 茶杯 + 热气
  const teaTable = new THREE.Group();
  teaTable.position.set(-0.92, 0, 0.52);
  const tableTop = cyl(0.4, 0.4, 0.045, std("#5b3d26", 0.5), 28);
  tableTop.position.y = 0.46;
  const tableLeg = cyl(0.04, 0.18, 0.44, std("#3e2a1a", 0.6), 16);
  tableLeg.position.y = 0.22;
  teaTable.add(tableTop, tableLeg);
  const teapot = new THREE.Group();
  teapot.position.set(-0.1, 0.55, 0.02);
  const potBody = ball(0.125, std("#8a4b2a", 0.45), 22, 16);
  potBody.scale.y = 0.82;
  const potLid = ball(0.052, std("#6f3a20", 0.45), 14, 10);
  potLid.position.y = 0.095;
  const spout = cyl(0.017, 0.03, 0.15, std("#8a4b2a", 0.45), 10);
  spout.position.set(0.145, 0.04, 0);
  spout.rotation.z = -0.9;
  const potHandle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.017, 8, 20, Math.PI), std("#6f3a20", 0.5));
  potHandle.position.set(-0.125, 0.03, 0);
  potHandle.rotation.z = Math.PI / 2;
  teapot.add(potBody, potLid, spout, potHandle);
  teaTable.add(teapot);
  for (const [cx, cz] of [[0.17, 0.13], [0.05, -0.19]] as const) {
    const miniCup = cyl(0.048, 0.033, 0.058, std("#ffffff", 0.35), 16);
    miniCup.position.set(cx, 0.51, cz);
    teaTable.add(miniCup);
  }
  home.add(teaTable);
  const steam: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = ball(0.033, new THREE.MeshBasicMaterial({
      color: "#ffffff", transparent: true, opacity: 0.4, depthWrite: false,
    }), 12, 10);
    puff.position.set(-1.02 + i * 0.05, 0.68, 0.54);
    puff.userData.seed = i * 0.37;
    steam.push(puff);
    home.add(puff);
  }

  for (const puff of shin.cigarSmoke) root.add(puff);
  scene.add(home);
  scene.add(root);
  return {
    root, home, rig, shades, shin, steam, bubble: null, reactUntil: 0, pointUntil: 0, pointKey: "",
    homeHeading, nextAdjustAt: 28, adjustUntil: 0,
  };
}

/* ---------------- 鱼鱼小队（Happy EveryDay 鱼人物） ---------------- */

interface FishRig {
  spec: FishSpec;
  root: THREE.Group;
  body: THREE.Group;
  eyes: THREE.Group[];
  bubble: THREE.Sprite | null;
  bubbleUntil: number;
  reactUntil: number;
  nextGreetAt: number;
  phase: number;
}

function tagTap(root: THREE.Object3D, kind: TapTarget["kind"], key: string) {
  root.traverse((obj) => {
    obj.userData.tapKind = kind;
    obj.userData.tapKey = key;
  });
}

function buildFish(spec: FishSpec): FishRig {
  const root = new THREE.Group();
  // 迎宾小队：明显缩小、靠左前角站，不挡视线不碍事
  root.position.set(spec.x, 0.045, 4.52);
  root.scale.setScalar(0.68);
  const body = new THREE.Group();
  root.add(body);
  const r = spec.width / 2;
  const h = spec.height;
  const bodyMat = std(spec.body, 0.55);
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(r, Math.max(0.08, h - spec.width), 8, 24), bodyMat,
  );
  torso.position.y = h / 2;
  torso.scale.z = 0.78;
  torso.castShadow = true;
  body.add(torso);
  // 衣服下半身 + 裤子
  const shirtH = h * 0.44;
  const shirt = cyl(r * 1.04, r * 1.1, shirtH, std(spec.shirt, 0.7), 24);
  shirt.position.y = shirtH / 2 + h * 0.1;
  shirt.scale.z = 0.8;
  body.add(shirt);
  const pants = cyl(r * 1.08, r * 1.12, h * 0.16, std(spec.pants, 0.7), 24);
  pants.position.y = h * 0.08;
  pants.scale.z = 0.8;
  body.add(pants);
  if (spec.accessory === "belt") {
    const belt = cyl(r * 1.12, r * 1.12, 0.07, std("#1c1c22", 0.5), 24);
    belt.position.y = h * 0.17;
    belt.scale.z = 0.82;
    const buckle = rbox(0.09, 0.055, 0.03, 0.01, std("#d7dde6", 0.3, 0.7));
    buckle.position.set(0, h * 0.17, r * 0.92);
    body.add(belt, buckle);
  }
  if (spec.accessory === "spots") {
    for (const [sy, sr] of [[0.82, 0.055], [0.68, 0.07], [0.52, 0.06]] as const) {
      const spot = ball(sr, std("#8b7fd4", 0.6), 14, 10);
      spot.scale.set(0.45, 1, 0.8);
      spot.position.set(r * 0.98, h * sy, 0.02);
      body.add(spot);
    }
    // 背鳍
    const fin = ball(0.16, std("#1d8fc4", 0.6), 16, 12);
    fin.scale.set(0.28, 1.7, 0.7);
    fin.position.set(r * 1.02, h * 0.55, -0.05);
    body.add(fin);
  }
  // 眼睛：大白眼 + 半耷拉眼皮 + 瞳孔（图里那种丧丧的表情）
  const eyes: THREE.Group[] = [];
  const eyeY = spec.accessory === "cup" ? h + 0.03 : spec.accessory === "tall" ? h * 0.86 : h * 0.79;
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    const eyeR = spec.accessory === "cup" ? 0.075 : spec.width * 0.21;
    eye.position.set(
      spec.accessory === "cup" ? side * 0.105 : side * spec.width * 0.22,
      eyeY,
      spec.accessory === "cup" ? 0.1 : r * 0.72,
    );
    const white = ball(eyeR, std("#ffffff", 0.35), 20, 16);
    white.scale.z = 0.5;
    eye.add(white);
    const pupil = ball(eyeR * 0.42, std("#14181d", 0.3), 14, 10);
    pupil.scale.z = 0.45;
    pupil.position.set(side * eyeR * 0.28, spec.accessory === "cup" ? eyeR * 0.25 : -eyeR * 0.3, eyeR * 0.42);
    eye.add(pupil);
    if (spec.accessory !== "cup") {
      const lid = new THREE.Mesh(
        new THREE.SphereGeometry(eyeR * 1.04, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        std(spec.lid, 0.6),
      );
      lid.scale.z = 0.52;
      lid.position.y = eyeR * 0.12;
      lid.rotation.x = -0.35;
      lid.castShadow = true;
      eye.add(lid);
      const brow = rbox(eyeR * 1.15, 0.022, 0.02, 0.01, std("#2b2b30", 0.6));
      brow.position.set(0, eyeR * 1.35, eyeR * 0.3);
      brow.rotation.z = side * -0.16;
      eye.add(brow);
    }
    body.add(eye);
    eyes.push(eye);
  }
  // 厚嘴唇
  const lipY = spec.accessory === "cup" ? h * 0.52 : spec.accessory === "tall" ? h * 0.66 : h * 0.6;
  const lips = new THREE.Mesh(
    new THREE.TorusGeometry(spec.width * 0.23, spec.width * 0.085, 12, 28),
    std(spec.lip, 0.5),
  );
  lips.scale.set(1, 0.52, 0.55);
  lips.position.set(0, lipY, r * 0.78);
  lips.castShadow = true;
  body.add(lips);
  const mouthLine = rbox(spec.width * 0.34, 0.018, 0.015, 0.008, std("#3a2a22", 0.6));
  mouthLine.position.set(0, lipY, r * 0.86);
  body.add(mouthLine);
  if (spec.accessory === "cup") {
    for (const side of [-1, 1]) {
      const nostril = ball(0.014, std("#5b3a24", 0.6), 8, 6);
      nostril.position.set(side * 0.045, h * 0.68, r * 0.8);
      body.add(nostril);
    }
    const collar = cyl(r * 0.72, r * 0.95, 0.09, std("#7a4fd0", 0.7), 20);
    collar.position.y = h * 0.66;
    collar.scale.z = 0.8;
    body.add(collar);
  }
  // 胳膊（鱼鳍手）
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * r * 0.95, h * 0.52, 0.02);
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, h * 0.3, 6, 12), bodyMat);
    limb.position.y = -h * 0.17;
    limb.castShadow = true;
    arm.add(limb);
    if (spec.accessory === "peace" && side === 1) {
      arm.rotation.z = -2.55;
      for (const fside of [-1, 1]) {
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.11, 6, 10), bodyMat);
        finger.position.set(fside * 0.045, -h * 0.38, 0.02);
        finger.rotation.z = fside * 0.38;
        finger.castShadow = true;
        arm.add(finger);
      }
    } else if (spec.accessory === "cup" && side === 1) {
      arm.rotation.set(-0.9, 0, -0.5);
      const cup = cyl(0.062, 0.048, 0.13, std("#d9c8f5", 0.45), 16);
      cup.position.set(0.03, -h * 0.36, 0.1);
      arm.add(cup);
    } else {
      arm.rotation.z = side * 0.22;
    }
    body.add(arm);
  }
  const plate = pillSprite(spec.name, {
    bg: "rgba(255,253,244,0.94)", fg: "#31363f", dot: spec.body, fontPx: 30, height: 0.24,
  });
  plate.position.y = h + 0.3;
  root.add(plate);
  tagTap(root, "fish", spec.key);
  return {
    spec, root, body, eyes, bubble: null, bubbleUntil: 0, reactUntil: 0, nextGreetAt: 0,
    phase: Math.random() * Math.PI * 2,
  };
}

function buildFishCrew(scene: THREE.Scene): FishRig[] {
  const rug = rbox(3.15, 0.045, 0.72, 0.08, std("#173f3a", 0.95));
  rug.position.set(-4.75, 0.022, 4.55);
  rug.castShadow = false;
  scene.add(rug);
  const trim = rbox(3.19, 0.02, 0.76, 0.05, std("#a08c5f", 0.45, 0.5));
  trim.position.set(-4.75, 0.008, 4.55);
  trim.castShadow = false;
  scene.add(trim);
  const sign = pillSprite("鱼鱼小队 · Happy EveryDay", {
    bg: "#173f3a", fg: "#f7efdd", dot: "#f5c518", fontPx: 32, height: 0.23,
  });
  sign.position.set(-4.75, 1.52, 4.55);
  scene.add(sign);
  return FISH_CREW.map((spec) => {
    const fish = buildFish(spec);
    scene.add(fish.root);
    return fish;
  });
}

/* ---------------- 酷酷大熊：墨镜保镖巡逻 ---------------- */

interface BearRig {
  root: THREE.Group;
  body: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  head: THREE.Group;
  shades: THREE.Group;
  bubble: THREE.Sprite | null;
  bubbleUntil: number;
  reactUntil: number;
  saluteUntil: number;
  nextAdjustAt: number;
  state: "walk" | "pause";
  target: THREE.Vector3;
  path: { x: number; z: number }[];
  timer: number;
  phase: number;
}

/* 巡逻走边线：避开工位区、休闲区、鱼鱼迎宾角和镜头正中，不挡人 */
const BEAR_WAYPOINTS: [number, number][] = [
  [5.35, 4.1], [5.0, 0.6], [3.6, 4.05], [0.7, 3.6],
  [-3.9, 1.5], [-4.95, 0.6], [2.2, 3.55],
];

function buildBear(scene: THREE.Scene): BearRig {
  const root = new THREE.Group();
  // 熊哥明显缩小、靠边站，不碍事
  root.position.set(5.35, 0, 4.1);
  root.rotation.y = -0.5;
  root.scale.setScalar(0.7);
  const body = new THREE.Group();
  root.add(body);
  const fur = std("#5b3a24", 0.85);
  const furDark = std("#452b1a", 0.88);
  const tan = std("#d9b48c", 0.8);
  // 腿 + 大脚
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.3, 8, 16), furDark);
    leg.position.set(side * 0.21, 0.34, 0);
    leg.castShadow = true;
    const foot = ball(0.17, furDark, 16, 12);
    foot.scale.set(1, 0.55, 1.45);
    foot.position.set(side * 0.21, 0.09, 0.12);
    body.add(leg, foot);
  }
  // 壮硕躯干 + 肚皮 + 黑夹克敞怀
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.44, 0.52, 10, 26), fur);
  torso.position.y = 0.92;
  torso.scale.z = 0.86;
  torso.castShadow = true;
  body.add(torso);
  const belly = ball(0.34, tan, 22, 18);
  belly.scale.set(0.92, 1.18, 0.62);
  belly.position.set(0, 0.86, 0.24);
  body.add(belly);
  for (const side of [-1, 1]) {
    const jacket = rbox(0.3, 0.78, 0.1, 0.05, std("#1d2126", 0.55));
    jacket.position.set(side * 0.36, 0.98, 0.26);
    jacket.rotation.set(0.06, side * 0.5, side * 0.1);
    body.add(jacket);
  }
  // 金链子
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.028, 10, 32), std("#e3b83c", 0.28, 0.85));
  chain.position.set(0, 1.3, 0.3);
  chain.rotation.x = 1.15;
  chain.castShadow = true;
  const pendant = ball(0.07, std("#e3b83c", 0.25, 0.9), 14, 10);
  pendant.scale.z = 0.45;
  pendant.position.set(0, 1.08, 0.44);
  body.add(chain, pendant);
  // 胳膊（肩关节组，巡逻摆臂 / 点击秀肌肉）
  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.48, 1.24, 0);
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.44, 8, 18), fur);
    limb.position.y = -0.32;
    limb.castShadow = true;
    const paw = ball(0.16, furDark, 16, 12);
    paw.position.y = -0.66;
    arm.add(limb, paw);
    arm.rotation.z = side * 0.24;
    body.add(arm);
    return arm;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  // 头 + 耳朵 + 口鼻
  const head = new THREE.Group();
  head.position.y = 1.66;
  body.add(head);
  const skull = ball(0.37, fur, 28, 22);
  skull.castShadow = true;
  head.add(skull);
  for (const side of [-1, 1]) {
    const ear = ball(0.13, fur, 16, 12);
    ear.position.set(side * 0.27, 0.3, -0.02);
    const inner = ball(0.07, tan, 12, 10);
    inner.position.set(side * 0.27, 0.3, 0.08);
    head.add(ear, inner);
  }
  const muzzle = ball(0.19, tan, 20, 16);
  muzzle.scale.set(1.05, 0.78, 0.9);
  muzzle.position.set(0, -0.13, 0.3);
  const nose = ball(0.075, std("#191210", 0.35), 14, 10);
  nose.scale.set(1.25, 0.75, 0.7);
  nose.position.set(0, -0.05, 0.46);
  const mouth = rbox(0.16, 0.025, 0.02, 0.01, std("#3a2417", 0.6));
  mouth.position.set(0, -0.24, 0.43);
  head.add(muzzle, nose, mouth);
  // 墨镜（酷酷的）：贴脸戴正，不悬空
  const shades = new THREE.Group();
  shades.position.set(0, 0.1, 0.26);
  const lensMat = new THREE.MeshStandardMaterial({ color: "#0a0c10", roughness: 0.12, metalness: 0.55 });
  for (const side of [-1, 1]) {
    const lens = rbox(0.28, 0.2, 0.05, 0.05, lensMat);
    lens.position.set(side * 0.17, 0, 0.055);
    lens.rotation.y = side * 0.16;
    const glint = box(0.04, 0.13, 0.012, new THREE.MeshBasicMaterial({ color: "#f0cf82", transparent: true, opacity: 0.85 }));
    glint.position.set(side * 0.11, 0.01, 0.085);
    glint.rotation.z = 0.5;
    const temple = box(0.03, 0.03, 0.36, lensMat);
    temple.position.set(side * 0.35, 0.05, -0.14);
    shades.add(lens, glint, temple);
  }
  const bridge = box(0.12, 0.04, 0.04, lensMat);
  bridge.position.set(0, 0.05, 0.065);
  shades.add(bridge);
  head.add(shades);
  const plate = pillSprite("熊哥 · 保镖", {
    bg: "#1d2126", fg: "#f0cf82", dot: "#e3b83c", fontPx: 32, height: 0.26,
  });
  plate.position.y = 2.32;
  root.add(plate);
  tagTap(root, "bear", BEAR_INFO.key);
  scene.add(root);
  return {
    root, body, armL, armR, head, shades, bubble: null, bubbleUntil: 0, reactUntil: 0,
    saluteUntil: 0, nextAdjustAt: 14,
    state: "pause", target: new THREE.Vector3(5.0, 0, 0.6), path: [], timer: 6, phase: 0,
  };
}

/* ---------------- 多门房间 + 二楼（董事长办公室 / 会议室） ---------------- */

interface DoorRig {
  id: string;
  label: string;
  pivot: THREE.Group;
  open: boolean;
  angle: number;
  target: number;
  openAngle: number;
  cx: number;
  cy: number;
  cz: number;
  autoOpen: boolean;
  manualHoldUntil: number;
}

interface ExtrasRefs {
  doors: DoorRig[];
  lightMats: THREE.MeshStandardMaterial[];
  pointLights: { light: THREE.PointLight; day: number; night: number }[];
}

function makeDoor(
  parent: THREE.Object3D,
  opts: {
    id: string; label: string; x: number; y: number; z: number; rotY?: number;
    width?: number; height?: number; color: string; glass?: boolean; openAngle?: number;
    signBg?: string; autoOpen?: boolean;
  },
): DoorRig {
  const w = opts.width ?? 0.92;
  const h = opts.height ?? 1.92;
  const group = new THREE.Group();
  group.position.set(opts.x, opts.y, opts.z);
  group.rotation.y = opts.rotY ?? 0;
  parent.add(group);
  const frameMat = std("#f3ead8", 0.5);
  for (const side of [-1, 1]) {
    const post = rbox(0.09, h + 0.08, 0.16, 0.02, frameMat);
    post.position.set(side * (w / 2 + 0.045), (h + 0.08) / 2, 0);
    group.add(post);
  }
  const lintel = rbox(w + 0.18, 0.09, 0.16, 0.02, frameMat);
  lintel.position.y = h + 0.045;
  group.add(lintel);
  const pivot = new THREE.Group();
  pivot.position.set(-w / 2, 0, 0);
  group.add(pivot);
  const panel = rbox(w, h, 0.055, 0.02, std(opts.color, 0.55));
  panel.position.set(w / 2, h / 2, 0);
  pivot.add(panel);
  if (opts.glass) {
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.24, h - 0.5),
      new THREE.MeshPhysicalMaterial({ color: "#dbe4ee", transparent: true, opacity: 0.38, roughness: 0.12 }),
    );
    glass.position.set(w / 2, h / 2 + 0.08, 0.035);
    glass.renderOrder = 6;
    pivot.add(glass);
  } else {
    const inset = rbox(w - 0.26, h - 0.55, 0.02, 0.015, std("#000000", 0.6));
    (inset.material as THREE.MeshStandardMaterial).color.set(opts.color).multiplyScalar(0.82);
    inset.position.set(w / 2, h / 2 + 0.05, 0.035);
    pivot.add(inset);
    const slit = rbox(0.09, 0.62, 0.02, 0.01, new THREE.MeshStandardMaterial({
      color: "#e8ecf1", emissive: new THREE.Color("#ffe9b8"), emissiveIntensity: 0.35, roughness: 0.3,
    }));
    slit.position.set(w - 0.17, h * 0.62, 0.04);
    pivot.add(slit);
  }
  const handle = ball(0.045, std("#a08c5f", 0.3, 0.8), 14, 10);
  handle.position.set(w - 0.13, 0.98, 0.075);
  pivot.add(handle);
  const sign = pillSprite(opts.label, {
    bg: opts.signBg ?? "#2e333b", fg: "#f7efdd", dot: opts.color, fontPx: 33, height: 0.24,
  });
  sign.position.set(0, h + 0.28, 0.55);
  group.add(sign);
  group.traverse((obj) => { obj.userData.doorId = opts.id; });
  return {
    id: opts.id, label: opts.label, pivot, open: false, angle: 0, target: 0,
    openAngle: opts.openAngle ?? -1.85,
    cx: opts.x, cy: opts.y, cz: opts.z,
    autoOpen: opts.autoOpen ?? true, manualHoldUntil: 0,
  };
}

function roomLight(
  refs: ExtrasRefs, scene: THREE.Scene,
  x: number, y: number, z: number, nightIntensity: number,
) {
  const mat = new THREE.MeshStandardMaterial({
    color: "#fff6dd", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.25, roughness: 0.6,
  });
  refs.lightMats.push(mat);
  const panel = rbox(0.85, 0.045, 0.4, 0.02, mat);
  panel.position.set(x, y, z);
  panel.castShadow = false;
  scene.add(panel);
  const light = new THREE.PointLight(new THREE.Color("#ffd9a0"), 0, 7.5, 1.6);
  light.position.set(x, y - 0.25, z);
  scene.add(light);
  refs.pointLights.push({ light, day: 0, night: nightIntensity });
}

function buildGroundRooms(scene: THREE.Scene, refs: ExtrasRefs) {
  const wallZ = -3.08;
  const wallMat = std("#efe6d4", 0.9);
  const doorCenters = [-4.3, -1.8, 1.4, 4.9];
  const doorW = 1.02;
  // 前墙（带门洞的分段）
  let cursor = -5.38;
  const segments: [number, number][] = [];
  for (const center of doorCenters) {
    segments.push([cursor, center - doorW / 2]);
    cursor = center + doorW / 2;
  }
  segments.push([cursor, 6.62]);
  for (const [x0, x1] of segments) {
    if (x1 - x0 < 0.05) continue;
    const seg = box(x1 - x0, FLOOR2_Y, 0.14, wallMat);
    seg.position.set((x0 + x1) / 2, FLOOR2_Y / 2, wallZ);
    seg.castShadow = false;
    scene.add(seg);
    const trim = box(x1 - x0, 0.09, 0.16, std("#3d434c", 0.7));
    trim.position.set((x0 + x1) / 2, 0.045, wallZ);
    scene.add(trim);
  }
  for (const center of doorCenters) {
    const header = box(doorW, FLOOR2_Y - 1.96, 0.14, wallMat);
    header.position.set(center, (FLOOR2_Y + 1.96) / 2, wallZ);
    header.castShadow = false;
    scene.add(header);
  }
  // 房间隔墙
  for (const px of [-3.2, -0.4, 3.2]) {
    const partition = box(0.12, FLOOR2_Y, 1.55, wallMat);
    partition.position.set(px, FLOOR2_Y / 2, -3.86);
    partition.castShadow = false;
    scene.add(partition);
  }
  // 楼板边缘吊牌：一楼各房间在全景中直接可辨认（门在下方走廊，可点开关）
  for (const [label, cx, color] of [
    ["杂物间", -4.3, "#8a6a4a"], ["卫生间", -1.8, "#4a7d9b"],
    ["茶水间", 1.4, "#2f7d52"], ["财务室", 4.9, "#7a5ba8"],
  ] as const) {
    const hanging = pillSprite(label, {
      bg: "rgba(255,253,244,0.96)", fg: "#2e333b", dot: color, fontPx: 33, height: 0.26,
    });
    hanging.position.set(cx, 1.8, 0.16);
    scene.add(hanging);
    const rod = cyl(0.012, 0.012, 0.32, std("#7d5636", 0.5), 8);
    rod.position.set(cx, 2.08, 0.1);
    scene.add(rod);
  }
  refs.doors.push(
    makeDoor(scene, { id: "storage", label: "杂物间", x: -4.3, y: 0, z: wallZ, color: "#8a6a4a" }),
    makeDoor(scene, { id: "toilet", label: "卫生间", x: -1.8, y: 0, z: wallZ, color: "#4a7d9b" }),
    makeDoor(scene, { id: "tea", label: "茶水间", x: 1.4, y: 0, z: wallZ, color: "#6b7f96" }),
    makeDoor(scene, { id: "finance", label: "财务室", x: 4.9, y: 0, z: wallZ, color: "#7a5ba8" }),
  );
  // 杂物间内景：货架 + 纸箱
  const shelfMat = std("#9aa1ab", 0.45, 0.5);
  for (const level of [0.45, 0.95, 1.45]) {
    const shelf = box(1.7, 0.05, 0.42, shelfMat);
    shelf.position.set(-4.3, level, -4.35);
    scene.add(shelf);
  }
  const boxColors = ["#c9a87c", "#b08d57", "#b7c2cf", "#c96a8a", "#7fb0dd"];
  for (let i = 0; i < 11; i++) {
    const crate = rbox(0.34, 0.3, 0.34, 0.02, std(boxColors[i % boxColors.length]!, 0.85));
    crate.position.set(-4.95 + (i % 4) * 0.44, 0.63 + Math.floor(i / 4) * 0.5, -4.35);
    crate.rotation.y = (i % 3) * 0.12;
    scene.add(crate);
  }
  roomLight(refs, scene, -4.3, 2.14, -3.85, 5);
  // 厕所内景：马桶 + 洗手台 + 镜子
  const tile = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), std("#cfe4ee", 0.35));
  tile.rotation.x = -Math.PI / 2;
  tile.position.set(-1.8, 0.012, -3.86);
  tile.receiveShadow = true;
  scene.add(tile);
  const wcTank = rbox(0.44, 0.52, 0.18, 0.04, std("#ffffff", 0.35));
  wcTank.position.set(-2.35, 0.72, -4.42);
  const wcSeat = cyl(0.24, 0.17, 0.42, std("#ffffff", 0.35), 20);
  wcSeat.position.set(-2.35, 0.21, -4.12);
  wcSeat.scale.z = 1.25;
  const wcLid = cyl(0.26, 0.26, 0.05, std("#e8f2f8", 0.35), 20);
  wcLid.position.set(-2.35, 0.45, -4.12);
  wcLid.scale.z = 1.25;
  scene.add(wcTank, wcSeat, wcLid);
  const sinkCab = rbox(0.72, 0.62, 0.44, 0.04, std("#8fa3b8", 0.6));
  sinkCab.position.set(-1.25, 0.31, -4.3);
  const sink = cyl(0.26, 0.19, 0.14, std("#ffffff", 0.3), 20);
  sink.position.set(-1.25, 0.69, -4.3);
  const mirror = rbox(0.56, 0.78, 0.04, 0.02, new THREE.MeshStandardMaterial({
    color: "#bfe0ee", roughness: 0.08, metalness: 0.65,
  }));
  mirror.position.set(-1.25, 1.45, -4.55);
  scene.add(sinkCab, sink, mirror);
  roomLight(refs, scene, -1.8, 2.14, -3.85, 5);
  // 茶水间内景：吧台 + 冰箱 + 水壶杯子
  const counter = rbox(2.5, 0.72, 0.55, 0.05, std("#f3ead8", 0.5));
  counter.position.set(1.15, 0.36, -4.3);
  const counterTop = rbox(2.6, 0.06, 0.62, 0.03, std("#7d5636", 0.55));
  counterTop.position.set(1.15, 0.75, -4.3);
  scene.add(counter, counterTop);
  const fridge = rbox(0.62, 1.55, 0.55, 0.05, std("#d7e4ea", 0.35, 0.3));
  fridge.position.set(2.72, 0.78, -4.28);
  const fridgeLine = box(0.56, 0.025, 0.02, std("#8fa8b5", 0.4));
  fridgeLine.position.set(2.72, 1.12, -3.99);
  scene.add(fridge, fridgeLine);
  const kettleBody = cyl(0.11, 0.13, 0.24, std("#26292e", 0.4, 0.4), 16);
  kettleBody.position.set(0.55, 0.9, -4.3);
  scene.add(kettleBody);
  for (let i = 0; i < 4; i++) {
    const cup = cyl(0.05, 0.04, 0.09, std(boxColors[i]!, 0.45), 12);
    cup.position.set(1.05 + i * 0.24, 0.83, -4.22);
    scene.add(cup);
  }
  const teaShelf = box(1.7, 0.05, 0.3, std("#7d5636", 0.6));
  teaShelf.position.set(1.15, 1.62, -4.42);
  scene.add(teaShelf);
  for (let i = 0; i < 5; i++) {
    const jar = cyl(0.075, 0.075, 0.2, std(boxColors[(i + 2) % boxColors.length]!, 0.5), 14);
    jar.position.set(0.5 + i * 0.33, 1.75, -4.42);
    scene.add(jar);
  }
  roomLight(refs, scene, 1.4, 2.14, -3.85, 6);
  // 财务室内景：办公桌 + 保险柜 + 文件柜
  const finDesk = rbox(1.35, 0.07, 0.62, 0.03, std("#7d5636", 0.55));
  finDesk.position.set(4.75, 0.68, -4.15);
  scene.add(finDesk);
  for (const side of [-1, 1]) {
    const finLeg = box(0.07, 0.65, 0.55, std("#5b3d26", 0.6));
    finLeg.position.set(4.75 + side * 0.58, 0.33, -4.15);
    scene.add(finLeg);
  }
  const finMonitor = rbox(0.52, 0.34, 0.04, 0.02, std("#26292e", 0.4));
  finMonitor.position.set(4.55, 1.02, -4.32);
  scene.add(finMonitor);
  const safe = rbox(0.55, 0.72, 0.5, 0.05, std("#37424a", 0.4, 0.6));
  safe.position.set(5.85, 0.36, -4.25);
  const safeDial = cyl(0.09, 0.09, 0.04, std("#a08c5f", 0.3, 0.8), 18);
  safeDial.rotation.x = Math.PI / 2;
  safeDial.position.set(5.85, 0.45, -3.98);
  scene.add(safe, safeDial);
  const cabinet = rbox(0.7, 1.5, 0.4, 0.04, std("#b4bec9", 0.5, 0.4));
  cabinet.position.set(3.85, 0.75, -4.35);
  scene.add(cabinet);
  for (let i = 0; i < 3; i++) {
    const drawer = box(0.58, 0.03, 0.02, std("#8b98a8", 0.5));
    drawer.position.set(3.85, 0.45 + i * 0.42, -4.14);
    scene.add(drawer);
  }
  roomLight(refs, scene, 4.9, 2.14, -3.85, 5);
  // 茶水间门口吧凳 + 饮水机（吧凳分列门两侧，不堵门道）
  for (const sx of [0.72, 2.08]) {
    const stool = new THREE.Group();
    stool.position.set(sx, 0, -2.62);
    const cushion = cyl(0.27, 0.28, 0.07, std("#b7c2cf", 0.95), 24);
    cushion.position.y = 0.3;
    cushion.scale.z = 0.82;
    stool.add(cushion);
    for (const [lx, lz] of [[-0.17, -0.14], [0.17, -0.14], [-0.17, 0.14], [0.17, 0.14]] as const) {
      const leg = box(0.045, 0.27, 0.045, std("#9c7855", 0.6));
      leg.position.set(lx, 0.135, lz);
      stool.add(leg);
    }
    scene.add(stool);
  }
  const cooler = new THREE.Group();
  cooler.position.set(2.62, 0, -2.78);
  const coolerBody = rbox(0.4, 0.9, 0.4, 0.05, std("#f3ead8", 0.5));
  coolerBody.position.y = 0.45;
  const bottle = cyl(0.15, 0.17, 0.38, new THREE.MeshPhysicalMaterial({
    color: "#7dd3fc", transparent: true, opacity: 0.55, roughness: 0.15,
  }), 18);
  bottle.position.y = 1.1;
  cooler.add(coolerBody, bottle);
  scene.add(cooler);
}

function buildStairs(scene: THREE.Scene) {
  const steps = 12;
  const rise = FLOOR2_Y / steps;
  const run = 0.305;
  const topZ = -2.42;
  for (let i = 0; i < steps; i++) {
    const z = topZ + (steps - i - 0.5) * run;
    const step = rbox(1.12, rise * (i + 1), run + 0.03, 0.015, i % 2 ? std("#c2a37c", 0.6) : std("#b28f66", 0.6));
    step.position.set(STAIR_X, (rise * (i + 1)) / 2, z);
    scene.add(step);
    const nosing = box(1.14, 0.025, 0.04, std("#a08c5f", 0.4, 0.5));
    nosing.position.set(STAIR_X, rise * (i + 1) - 0.012, z + run / 2);
    scene.add(nosing);
  }
  // 扶手（东侧斜杆 + 立柱 + 新el柱）
  const railFrom = new THREE.Vector3(STAIR_X + 0.58, 0.92, 1.32);
  const railTo = new THREE.Vector3(STAIR_X + 0.58, FLOOR2_Y + 0.92, -2.5);
  const railDir = railTo.clone().sub(railFrom);
  const rail = cyl(0.035, 0.035, railDir.length(), std("#7d5636", 0.45), 12);
  rail.position.copy(railFrom.clone().add(railTo).multiplyScalar(0.5));
  rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), railDir.normalize());
  scene.add(rail);
  for (let i = 0; i < 6; i++) {
    const f = i / 5;
    const z = 1.2 - f * 3.55;
    const baseY = FLOOR2_Y * (1 - (z + 2.42) / (steps * run));
    const post = cyl(0.024, 0.024, 0.92, std("#3d434c", 0.45, 0.4), 10);
    post.position.set(STAIR_X + 0.58, Math.max(0.1, baseY) + 0.46, z);
    scene.add(post);
  }
  const newel = cyl(0.055, 0.065, 1.0, std("#3d434c", 0.5), 14);
  newel.position.set(STAIR_X + 0.58, 0.5, 1.42);
  const newelBall = ball(0.085, std("#a08c5f", 0.3, 0.8), 16, 12);
  newelBall.position.set(STAIR_X + 0.58, 1.06, 1.42);
  scene.add(newel, newelBall);
  const sign = pillSprite("楼梯间 · 上二楼 ↑", {
    bg: "#2e333b", fg: "#f0cf82", fontPx: 30, height: 0.22,
  });
  sign.position.set(STAIR_X + 0.35, 1.62, 1.55);
  scene.add(sign);
}

function buildSecondFloor(scene: THREE.Scene, refs: ExtrasRefs) {
  const y = FLOOR2_Y;
  // 二楼一半：楼板占后半（俯瞰一楼大厅），左侧留楼梯井开口
  const slab = rbox(12.05, 0.18, 4.72, 0.04, std("#2e333b", 0.55));
  slab.position.set(0.675, y - 0.09, -2.36);
  scene.add(slab);
  const slabLeft = rbox(1.35, 0.18, 2.34, 0.04, std("#2e333b", 0.55));
  slabLeft.position.set(-6.02, y - 0.09, -3.55);
  scene.add(slabLeft);
  const deck = box(12.0, 0.03, 4.68, std("#b78e63", 0.6));
  deck.position.set(0.675, y + 0.005, -2.36);
  deck.castShadow = false;
  scene.add(deck);
  const deckLeft = box(1.32, 0.03, 2.3, std("#b78e63", 0.6));
  deckLeft.position.set(-6.02, y + 0.005, -3.55);
  deckLeft.castShadow = false;
  scene.add(deckLeft);
  const fasciaTrim = box(12.05, 0.045, 0.05, std("#a08c5f", 0.4, 0.5));
  fasciaTrim.position.set(0.675, y - 0.05, 0.02);
  scene.add(fasciaTrim);
  const stairwellTrim = box(0.05, 0.045, 2.4, std("#a08c5f", 0.4, 0.5));
  stairwellTrim.position.set(-5.35, y - 0.05, -1.2);
  scene.add(stairwellTrim);
  // 楼梯井东侧栏杆
  const wellRail = rbox(0.07, 0.07, 2.42, 0.03, std("#7d5636", 0.45));
  wellRail.position.set(-5.35, y + 0.92, -1.2);
  scene.add(wellRail);
  const wellGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(2.42, 0.72),
    new THREE.MeshPhysicalMaterial({ color: "#dbe4ee", transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide }),
  );
  wellGlass.rotation.y = Math.PI / 2;
  wellGlass.position.set(-5.35, y + 0.48, -1.2);
  wellGlass.renderOrder = 6;
  scene.add(wellGlass);
  for (const cx of [-5.35, -1.15, 1.15, 5.75]) {
    const column = cyl(0.07, 0.08, y, std("#3d434c", 0.5, 0.3), 14);
    column.position.set(cx, y / 2, -0.05);
    const collar = cyl(0.095, 0.095, 0.07, std("#a08c5f", 0.4, 0.5), 14);
    collar.position.set(cx, y - 0.22, -0.05);
    scene.add(column, collar);
  }
  // 董事长办公室一侧栏杆（楼梯口留缺口）
  const railMat = std("#7d5636", 0.45);
  const topRail = rbox(5.75, 0.07, 0.09, 0.03, railMat);
  topRail.position.set(-2.48, y + 0.92, 0.02);
  scene.add(topRail);
  const glassRail = new THREE.Mesh(
    new THREE.PlaneGeometry(5.75, 0.72),
    new THREE.MeshPhysicalMaterial({ color: "#dbe4ee", transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide }),
  );
  glassRail.position.set(-2.48, y + 0.48, 0.02);
  glassRail.renderOrder = 6;
  scene.add(glassRail);
  for (let i = 0; i <= 5; i++) {
    const post = cyl(0.028, 0.028, 0.92, std("#3d434c", 0.45, 0.4), 10);
    post.position.set(-5.35 + i * 1.15, y + 0.46, 0.02);
    scene.add(post);
  }
  // 办公室 / 会议室隔墙 + 连接门（隔墙留真门洞 z -1.58..-0.72，不穿墙）
  for (const [z0, z1] of [[-4.71, -1.58], [-0.72, -0.01]] as const) {
    const partition = box(0.13, 2.35, z1 - z0, std("#f1eadd", 0.9));
    partition.position.set(0.42, y + 1.17, (z0 + z1) / 2);
    partition.castShadow = false;
    scene.add(partition);
  }
  const partitionHeader = box(0.13, 0.42, 0.86, std("#f1eadd", 0.9));
  partitionHeader.position.set(0.42, y + 2.14, -1.15);
  partitionHeader.castShadow = false;
  scene.add(partitionHeader);
  refs.doors.push(makeDoor(scene, {
    id: "office-meeting", label: "会议室", x: 0.42, y, z: -1.15, rotY: Math.PI / 2,
    width: 0.85, height: 1.85, color: "#8b98a8", openAngle: 1.7,
  }));
  // 会议室玻璃前墙 + 玻璃门
  const glassWallMat = new THREE.MeshPhysicalMaterial({
    color: "#dbe4ee", transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide,
  });
  for (const [gx, gw] of [[2.55, 1.9]] as const) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(gw, 1.95), glassWallMat);
    pane.position.set(gx, y + 1.02, 0.02);
    pane.renderOrder = 6;
    scene.add(pane);
  }
  const glassTop = rbox(3.25, 0.09, 0.1, 0.03, std("#3d434c", 0.45, 0.4));
  glassTop.position.set(2.05, y + 2.04, 0.02);
  scene.add(glassTop);
  for (const px of [0.48, 1.62, 3.62]) {
    const post = box(0.07, 2.05, 0.09, std("#3d434c", 0.45, 0.4));
    post.position.set(px, y + 1.02, 0.02);
    scene.add(post);
  }
  refs.doors.push(makeDoor(scene, {
    id: "meeting", label: "会议室", x: 1.05, y, z: 0.02,
    width: 0.95, height: 1.92, color: "#6d7787", glass: true, openAngle: 1.75, autoOpen: false,
  }));
  // 门楣招牌
  const officeSign = pillSprite("董事长办公室", {
    bg: "#2e333b", fg: "#f0cf82", dot: "#a08c5f", fontPx: 33, height: 0.26,
  });
  officeSign.position.set(-2.45, y - 0.02, 0.12);
  scene.add(officeSign);
  const meetingSign = pillSprite("会议室", {
    bg: "#2e333b", fg: "#f7efdd", dot: "#57c8e8", fontPx: 33, height: 0.26,
  });
  meetingSign.position.set(2.05, y - 0.02, 0.12);
  scene.add(meetingSign);
  /* 董事长办公室陈设：休息榻（住楼上）+ 书柜 + 落地灯 + 绿植 */
  const daybed = new THREE.Group();
  daybed.position.set(-5.45, y, -4.08);
  const bedBase = rbox(1.95, 0.34, 0.88, 0.08, std("#7d5636", 0.6));
  bedBase.position.y = 0.2;
  const mattress = rbox(1.85, 0.18, 0.8, 0.07, std("#fffaf0", 0.9));
  mattress.position.y = 0.45;
  const blanket = rbox(1.15, 0.09, 0.84, 0.05, std("#3d434c", 0.95));
  blanket.position.set(0.32, 0.55, 0);
  const pillow = rbox(0.48, 0.15, 0.6, 0.07, std("#f7efdd", 0.95));
  pillow.position.set(-0.62, 0.58, 0);
  const headboard = rbox(0.12, 0.85, 0.88, 0.05, std("#5b3d26", 0.6));
  headboard.position.set(-1.0, 0.55, 0);
  daybed.add(bedBase, mattress, blanket, pillow, headboard);
  scene.add(daybed);
  const shelf = bookshelf(1.5, 1.95);
  shelf.position.set(-0.62, y + 0.98, -4.38);
  scene.add(shelf);
  const officePlant = plant(0.85);
  officePlant.position.set(-4.15, y, -4.25);
  scene.add(officePlant);
  roomLight(refs, scene, -2.45, y + 2.35, -2.4, 14);
  // 办公室前区会客沙发（俯瞰大厅）
  const officeSofa = armchair("#3d434c");
  officeSofa.position.set(-3.7, y, -0.95);
  officeSofa.rotation.y = 0.18;
  scene.add(officeSofa);
  const officeSofa2 = armchair("#c9a87c");
  officeSofa2.position.set(-2.45, y, -0.85);
  officeSofa2.rotation.y = -0.12;
  scene.add(officeSofa2);
  const officeRug = rbox(2.6, 0.03, 1.5, 0.06, std("#ece2cd", 0.95));
  officeRug.position.set(-3.05, y + 0.03, -1.15);
  officeRug.castShadow = false;
  scene.add(officeRug);
  /* 会议室陈设：长桌 + 六椅 + 大屏 + 吊灯 */
  const table = new THREE.Group();
  table.position.set(2.05, y, -2.55);
  const tableTop = rbox(3.0, 0.08, 1.18, 0.04, std("#7d5636", 0.5));
  tableTop.position.y = 0.72;
  table.add(tableTop);
  for (const side of [-1, 1]) {
    const legPanel = rbox(0.09, 0.68, 0.95, 0.03, std("#3d434c", 0.55));
    legPanel.position.set(side * 1.32, 0.36, 0);
    table.add(legPanel);
  }
  const tablePlant = plant(0.32);
  tablePlant.position.y = 0.76;
  table.add(tablePlant);
  for (let i = 0; i < 4; i++) {
    const cup = cyl(0.045, 0.037, 0.085, std("#ffffff", 0.4), 12);
    cup.position.set(-1.05 + i * 0.7, 0.8, i % 2 ? 0.34 : -0.34);
    table.add(cup);
    const pad = rbox(0.34, 0.018, 0.26, 0.01, std(["#e3e9f0", "#fef3c7", "#fde8e0", "#e6e2f2"][i]!, 0.85));
    pad.position.set(-1.05 + i * 0.7, 0.77, i % 2 ? 0.34 : -0.34);
    table.add(pad);
  }
  scene.add(table);
  for (const cx of [1.25, 2.05, 2.85]) {
    for (const side of [-1, 1]) {
      const chair = new THREE.Group();
      chair.position.set(cx, y, -2.55 + side * 0.92);
      chair.rotation.y = side < 0 ? 0 : Math.PI;
      const seat = rbox(0.5, 0.09, 0.48, 0.04, std("#6d7787", 0.9));
      seat.position.y = 0.42;
      const back = rbox(0.5, 0.58, 0.09, 0.04, std("#6d7787", 0.9));
      back.position.set(0, 0.78, -0.24);
      back.rotation.x = -0.08;
      const pole = cyl(0.03, 0.03, 0.38, std("#c3c9d1", 0.35, 0.6), 10);
      pole.position.y = 0.2;
      chair.add(seat, back, pole);
      scene.add(chair);
    }
  }
  const screenTex = canvasTexture(512, 288, (c, w, h) => {
    c.fillStyle = "#12211b"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#f0cf82"; c.font = '600 36px "PingFang SC", sans-serif';
    c.fillText("AI 团队周会", 30, 58);
    const bars = [0.5, 0.78, 0.42, 0.92, 0.66, 0.84];
    bars.forEach((v, i) => {
      c.fillStyle = ["#7c5cff", "#38bdf8", "#22c55e", "#d9b44a", "#c96a8a", "#e08a3c"][i]!;
      c.beginPath(); c.roundRect(36 + i * 76, 238 - v * 130, 48, v * 130, 8); c.fill();
    });
    c.fillStyle = "#eef1f5"; c.font = '600 25px "PingFang SC", sans-serif';
    c.fillText("派活 · 验收 · 复盘", 30, h - 18);
  });
  const screenFrame = rbox(2.15, 1.25, 0.07, 0.03, std("#26292e", 0.4));
  screenFrame.position.set(2.05, y + 1.72, -4.56);
  scene.add(screenFrame);
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex.texture, emissive: new THREE.Color("#ffffff"),
    emissiveMap: screenTex.texture, emissiveIntensity: 0.5, roughness: 0.35,
  });
  refs.lightMats.push(screenMat);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.12), screenMat);
  screen.position.set(2.05, y + 1.72, -4.51);
  scene.add(screen);
  const meetingPlant = plant(0.8);
  meetingPlant.position.set(3.28, y, -4.25);
  scene.add(meetingPlant);
  roomLight(refs, scene, 2.05, y + 2.4, -2.55, 15);

  /* 屋顶露台（2F 右侧）：栏杆 + 桌椅 + 遮阳伞 + 花箱 */
  const terraceRail = rbox(3.0, 0.07, 0.09, 0.03, railMat);
  terraceRail.position.set(5.12, y + 0.92, 0.02);
  scene.add(terraceRail);
  const terraceGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 0.72),
    new THREE.MeshPhysicalMaterial({ color: "#dbe4ee", transparent: true, opacity: 0.3, roughness: 0.12, side: THREE.DoubleSide }),
  );
  terraceGlass.position.set(5.12, y + 0.48, 0.02);
  terraceGlass.renderOrder = 6;
  scene.add(terraceGlass);
  for (const px of [3.62, 4.62, 5.62, 6.58]) {
    const post = cyl(0.028, 0.028, 0.92, std("#3d434c", 0.45, 0.4), 10);
    post.position.set(px, y + 0.46, 0.02);
    scene.add(post);
  }
  // 会议室与露台隔墙 + 露台门
  const terraceWall = box(0.12, 2.05, 3.6, std("#f1eadd", 0.9));
  terraceWall.position.set(3.62, y + 1.02, -2.85);
  terraceWall.castShadow = false;
  scene.add(terraceWall);
  refs.doors.push(makeDoor(scene, {
    id: "terrace", label: "屋顶露台", x: 3.62, y, z: -0.62, rotY: Math.PI / 2,
    width: 0.9, height: 1.92, color: "#6d7787", glass: true, openAngle: -1.75,
  }));
  const terraceTable = cyl(0.42, 0.42, 0.05, std("#f3ead8", 0.45), 28);
  terraceTable.position.set(5.35, y + 0.62, -1.55);
  const terraceLeg = cyl(0.04, 0.16, 0.6, std("#7d8896", 0.5, 0.4), 14);
  terraceLeg.position.set(5.35, y + 0.3, -1.55);
  scene.add(terraceTable, terraceLeg);
  for (const [cx, cz, ry] of [[4.65, -1.55, Math.PI / 2], [6.05, -1.55, -Math.PI / 2]] as const) {
    const chair = armchair("#b7c2cf");
    chair.position.set(cx, y, cz);
    chair.rotation.y = ry;
    chair.scale.setScalar(0.88);
    scene.add(chair);
  }
  const umbrellaPole = cyl(0.025, 0.025, 1.85, std("#7d5636", 0.5), 10);
  umbrellaPole.position.set(5.35, y + 0.95, -1.55);
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.42, 10), std("#93a7ba", 0.8));
  umbrella.position.set(5.35, y + 1.95, -1.55);
  umbrella.castShadow = true;
  scene.add(umbrellaPole, umbrella);
  for (const px of [4.25, 6.15]) {
    const planterBox = rbox(0.85, 0.34, 0.4, 0.05, std("#f3ead8", 0.6));
    planterBox.position.set(px, y + 0.17, -0.42);
    scene.add(planterBox);
    for (let i = 0; i < 3; i++) {
      const leaf = ball(0.15, std(["#2f7d52", "#43a56b", "#37935f"][i]!, 0.85), 14, 10);
      leaf.scale.y = 1.25;
      leaf.position.set(px - 0.26 + i * 0.26, y + 0.48, -0.42);
      scene.add(leaf);
    }
  }
  const terraceSign = pillSprite("屋顶露台", {
    bg: "#2e333b", fg: "#f7efdd", dot: "#43a56b", fontPx: 33, height: 0.26,
  });
  terraceSign.position.set(5.12, y - 0.02, 0.12);
  scene.add(terraceSign);
  // 楼层面积牌（按建模图 2F 150㎡ / 1F 300㎡）
  const sign2f = pillSprite("2F · 150㎡", { bg: "#2e333b", fg: "#f0cf82", fontPx: 32, height: 0.24 });
  sign2f.position.set(-6.15, y + 1.55, 4.55);
  scene.add(sign2f);
  const sign1f = pillSprite("1F · 300㎡", { bg: "#2e333b", fg: "#f7efdd", fontPx: 32, height: 0.24 });
  sign1f.position.set(-6.15, 1.35, 4.55);
  scene.add(sign1f);
  const openOfficeSign = pillSprite("开放办公区", {
    bg: "rgba(46,51,59,0.92)", fg: "#fffdf4", fontPx: 30, height: 0.22,
  });
  openOfficeSign.position.set(0, 1.92, 0.14);
  scene.add(openOfficeSign);
}

function buildLobby(scene: THREE.Scene) {
  // 一楼大厅前台（鱼鱼小队右侧）
  const desk = new THREE.Group();
  desk.position.set(0.95, 0, 4.32);
  const counter = rbox(1.9, 0.82, 0.55, 0.06, std("#2e333b", 0.55));
  counter.position.y = 0.41;
  const counterTop = rbox(2.02, 0.07, 0.66, 0.03, std("#f3ead8", 0.45));
  counterTop.position.y = 0.86;
  const stripe = box(1.9, 0.07, 0.03, std("#a08c5f", 0.4, 0.5));
  stripe.position.set(0, 0.62, 0.29);
  desk.add(counter, counterTop, stripe);
  const deskPlant = plant(0.34);
  deskPlant.position.set(-0.68, 0.9, 0);
  desk.add(deskPlant);
  const bell = ball(0.07, std("#e3b83c", 0.25, 0.9), 16, 12);
  bell.scale.y = 0.65;
  bell.position.set(0.25, 0.94, 0.08);
  desk.add(bell);
  scene.add(desk);
  const sign = pillSprite("前台接待", {
    bg: "#2e333b", fg: "#f0cf82", dot: "#a08c5f", fontPx: 32, height: 0.24,
  });
  sign.position.set(0.95, 1.42, 4.32);
  scene.add(sign);
}

function buildExtras(scene: THREE.Scene): ExtrasRefs {
  const refs: ExtrasRefs = { doors: [], lightMats: [], pointLights: [] };
  buildGroundRooms(scene, refs);
  buildStairs(scene);
  buildSecondFloor(scene, refs);
  buildLobby(scene);
  // 一楼中央吊灯（暗黑自动亮灯）
  roomLight(refs, scene, 0, 3.05, 0.6, 16);
  roomLight(refs, scene, -3.6, 2.9, 2.9, 9);
  roomLight(refs, scene, 4.4, 2.9, 2.9, 9);
  return refs;
}

/* ---------------- 房间 ---------------- */

interface ScreenRig {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  material: THREE.MeshStandardMaterial;
  color: string;
}
interface RoomRefs {
  screens: ScreenRig[];
  beltTexture: THREE.CanvasTexture;
  clockHour: THREE.Mesh;
  clockMinute: THREE.Mesh;
  clockSecond: THREE.Mesh;
  pendantMats: THREE.MeshStandardMaterial[];
  glowMats: THREE.MeshBasicMaterial[];
  windowMats: THREE.MeshBasicMaterial[];
  signMat: THREE.MeshBasicMaterial;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fill: THREE.DirectionalLight;
}

function skylineTexture(night: boolean) {
  return canvasTexture(1024, 768, (c, w, h) => {
    c.scale(2, 2); w = 512; h = 384;
    const grad = c.createLinearGradient(0, 0, 0, h);
    if (night) { grad.addColorStop(0, "#0b1e3f"); grad.addColorStop(0.65, "#1d3a6b"); grad.addColorStop(1, "#3b2f63"); }
    else { grad.addColorStop(0, "#8fd3f7"); grad.addColorStop(0.6, "#cdeffb"); grad.addColorStop(1, "#fef3c7"); }
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);
    c.beginPath();
    c.arc(w * 0.78, h * 0.22, night ? 26 : 34, 0, Math.PI * 2);
    c.fillStyle = night ? "#f8fafc" : "#fde047";
    c.fill();
    if (night) {
      c.beginPath(); c.arc(w * 0.78 + 14, h * 0.22 - 8, 22, 0, Math.PI * 2);
      c.fillStyle = "#12294f"; c.fill();
      c.fillStyle = "rgba(255,255,255,0.9)";
      for (let i = 0; i < 70; i++) c.fillRect((i * 67) % w, (i * 41) % (h * 0.55), 2, 2);
    } else {
      c.fillStyle = "rgba(255,255,255,0.92)";
      for (const [cx, cy, s] of [[90, 70, 1], [300, 48, 0.8], [430, 110, 0.65]] as const) {
        for (const [ox, oy, r] of [[0, 0, 26], [26, 4, 20], [-26, 5, 18]] as const) {
          c.beginPath(); c.arc(cx + ox * s, cy + oy * s, r * s, 0, Math.PI * 2); c.fill();
        }
      }
    }
    const layer = (base: number, color: string, seed: number, lit: boolean) => {
      c.fillStyle = color;
      let x = -10;
      let i = 0;
      while (x < w + 20) {
        const bw = 34 + ((seed + i * 37) % 46);
        const bh = 70 + ((seed * 3 + i * 53) % 150);
        c.fillRect(x, base - bh, bw, bh);
        if (lit) {
          for (let wy = base - bh + 12; wy < base - 14; wy += 18) {
            for (let wx = x + 7; wx < x + bw - 8; wx += 14) {
              if ((wx * 7 + wy * 13 + seed) % 5 < 2) {
                c.fillStyle = "rgba(253,224,71,0.95)";
                c.fillRect(wx, wy, 6, 8);
                c.fillStyle = color;
              }
            }
          }
        } else {
          c.fillStyle = "rgba(255,255,255,0.5)";
          for (let wy = base - bh + 12; wy < base - 14; wy += 18) {
            for (let wx = x + 7; wx < x + bw - 8; wx += 14) c.fillRect(wx, wy, 6, 8);
          }
          c.fillStyle = color;
        }
        x += bw + 6;
        i++;
      }
    };
    layer(h, night ? "#16294d" : "#a8c8e8", 11, night);
    layer(h, night ? "#0a1830" : "#7fb0dd", 29, night);
  }).texture;
}

function plant(scale = 1, potColor = "#b4653f") {
  const group = new THREE.Group();
  const pot = cyl(0.22, 0.165, 0.34, std(potColor, 0.7), 20);
  pot.position.y = 0.17;
  const soil = cyl(0.195, 0.195, 0.04, std("#4a3525", 0.95), 20);
  soil.position.y = 0.35;
  group.add(pot, soil);
  const trunk = cyl(0.028, 0.042, 0.52, std("#7a5230", 0.85), 10);
  trunk.position.y = 0.58;
  group.add(trunk);
  const greens = ["#2f7d52", "#37935f", "#276b46", "#43a56b"];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const leaf = ball(0.19, std(greens[i % greens.length]!, 0.85), 16, 12);
    leaf.scale.set(0.55, 1.25, 0.55);
    leaf.position.set(Math.cos(angle) * 0.19, 0.95 + (i % 3) * 0.13, Math.sin(angle) * 0.19);
    leaf.rotation.set(Math.sin(angle) * 0.55, 0, -Math.cos(angle) * 0.55);
    group.add(leaf);
  }
  const top = ball(0.23, std("#37935f", 0.85), 18, 14);
  top.position.y = 1.26;
  group.add(top);
  // 近景细节：盆沿 + 托盘 + 茎 + 小叶层
  const rim = cyl(0.235, 0.225, 0.07, std(potColor, 0.65), 20);
  rim.position.y = 0.35;
  const saucer = cyl(0.26, 0.2, 0.035, std(potColor, 0.7), 20);
  saucer.position.y = 0.018;
  group.add(rim, saucer);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.26;
    const stem = cyl(0.008, 0.011, 0.42, std("#3d6b4a", 0.85), 6);
    stem.position.set(Math.cos(angle) * 0.13, 0.72, Math.sin(angle) * 0.13);
    stem.rotation.set(Math.sin(angle) * 0.5, 0, -Math.cos(angle) * 0.5);
    const leaf = ball(0.105, std(greens[(i + 1) % greens.length]!, 0.85), 12, 9);
    leaf.scale.set(0.5, 1.3, 0.5);
    leaf.position.set(Math.cos(angle) * 0.3, 0.92 + (i % 3) * 0.1, Math.sin(angle) * 0.3);
    leaf.rotation.set(Math.sin(angle) * 0.7, 0, -Math.cos(angle) * 0.7);
    group.add(stem, leaf);
  }
  group.scale.setScalar(scale);
  return group;
}

function bookshelf(w: number, h: number) {
  const group = new THREE.Group();
  const frame = std("#7d5636", 0.7);
  const back = box(w, h, 0.06, std("#5f4028", 0.8));
  back.position.z = -0.16;
  group.add(back);
  for (const side of [-1, 1]) {
    const panel = box(0.07, h, 0.38, frame);
    panel.position.set((w / 2 - 0.035) * side, 0, 0);
    group.add(panel);
  }
  const colors = ["#c8553d", "#e08a3c", "#d9b44a", "#4a7d5c", "#2f7d6e", "#4a6fa5", "#6d5ba8", "#c96a8a", "#f3ead8"];
  const rows = 4;
  for (let row = 0; row < rows; row++) {
    const y = -h / 2 + (row + 0.5) * (h / rows);
    const shelf = box(w, 0.06, 0.38, frame);
    shelf.position.y = y - h / rows / 2 + 0.03;
    group.add(shelf);
    let x = -w / 2 + 0.14;
    let i = row * 7;
    while (x < w / 2 - 0.2) {
      if ((i * 13) % 11 === 0) { x += 0.16; i++; continue; }
      const bw = 0.055 + ((i * 7) % 4) * 0.016;
      const bh = h / rows - 0.16 - ((i * 5) % 3) * 0.035;
      const book = rbox(bw, bh, 0.26, 0.012, std(colors[i % colors.length]!, 0.7));
      book.position.set(x + bw / 2, y - h / rows / 2 + 0.06 + bh / 2, 0.01);
      if ((i * 17) % 13 === 0) book.rotation.z = 0.14;
      group.add(book);
      // 书脊烫金带 + 书名线（近景看书有细节）
      if (i % 2 === 0) {
        const band = box(bw * 0.92, 0.018, 0.006, std("#e8c877", 0.35, 0.6));
        band.position.set(book.position.x, book.position.y + bh * 0.32, 0.145);
        band.rotation.z = book.rotation.z;
        const titleLine = box(bw * 0.6, bh * 0.34, 0.006, std("rgba(255,253,244,0.75)", 0.7));
        titleLine.position.set(book.position.x, book.position.y - bh * 0.08, 0.145);
        titleLine.rotation.z = book.rotation.z;
        group.add(band, titleLine);
      }
      x += bw + 0.012;
      i++;
    }
  }
  const topPanel = box(w + 0.06, 0.07, 0.42, frame);
  topPanel.position.y = h / 2 + 0.02;
  group.add(topPanel);
  return group;
}

function armchair(color: string) {
  const group = new THREE.Group();
  const fabric = std(color, 0.92);
  const seat = rbox(0.76, 0.2, 0.7, 0.09, fabric);
  seat.position.y = 0.26;
  const back = rbox(0.76, 0.68, 0.19, 0.09, fabric);
  back.position.set(0, 0.62, -0.31);
  back.rotation.x = -0.1;
  group.add(seat, back);
  for (const side of [-1, 1]) {
    const arm = rbox(0.17, 0.3, 0.68, 0.08, fabric);
    arm.position.set(0.43 * side, 0.48, 0);
    group.add(arm);
    for (const zz of [-0.25, 0.25]) {
      const leg = cyl(0.028, 0.023, 0.18, std("#7d5636", 0.6), 10);
      leg.position.set(0.33 * side, 0.09, zz);
      group.add(leg);
    }
  }
  const pillow = rbox(0.38, 0.38, 0.12, 0.06, std("#f7efdd", 0.95));
  pillow.position.set(0.08, 0.55, -0.19);
  pillow.rotation.set(-0.18, 0, 0.12);
  group.add(pillow);
  return group;
}

/* 近景细节层：放大很多倍后看的桌面小物/书本/茶具/绿植/奖杯，
   小件不投影（castShadow 关）保远景帧率，稳定性优先。 */
function buildCloseUpDetails(scene: THREE.Scene, members: OfficeMember[]) {
  const g = new THREE.Group();
  const sticky = ["#fef3c7", "#fde8e0", "#e3e9f0", "#dcfce7"];
  for (const member of members) {
    const x = DESK_X[member.key] ?? 0;
    const topW = member.key === "muse" ? 2.0 : 1.72;
    // 显示器背面便利贴（镜头正面看工位时细节满满）
    for (let i = 0; i < 3; i++) {
      const note = rbox(0.13, 0.13, 0.008, 0.004, std(sticky[(i + x) % 4 < 0 ? i : (i + Math.abs(x)) % 4]!, 0.85));
      note.position.set(x - 0.32 + i * 0.3, 0.98 - (i % 2) * 0.17, DESK_Z + 0.215);
      note.rotation.z = (i - 1) * 0.09;
      g.add(note);
      const line = box(0.09, 0.014, 0.004, std("rgba(38,42,48,0.55)", 0.8));
      line.position.set(note.position.x, note.position.y + 0.02, DESK_Z + 0.222);
      line.rotation.z = note.rotation.z;
      g.add(line);
    }
    // 笔筒 + 三支笔
    const penCup = cyl(0.045, 0.04, 0.11, std(member.color, 0.5), 14);
    penCup.position.set(x - topW / 2 + 0.42, 0.56, DESK_Z - 0.3);
    g.add(penCup);
    for (let i = 0; i < 3; i++) {
      const pen = cyl(0.007, 0.007, 0.17, std(["#c8553d", "#2e333b", "#4a6fa5"][i]!, 0.45), 8);
      pen.position.set(penCup.position.x - 0.018 + i * 0.018, 0.65, penCup.position.z);
      pen.rotation.z = (i - 1) * 0.16;
      g.add(pen);
    }
    // 手机（亮屏）+ 文件堆 + 桌面小日历
    const phone = rbox(0.11, 0.016, 0.22, 0.008, std("#26292e", 0.35));
    phone.position.set(x + 0.28, 0.515, DESK_Z - 0.32);
    phone.rotation.y = -0.3;
    const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.095, 0.2),
      new THREE.MeshBasicMaterial({ color: member.color }));
    phoneScreen.rotation.x = -Math.PI / 2;
    phoneScreen.rotation.z = 0.3;
    phoneScreen.position.set(phone.position.x, 0.525, phone.position.z);
    g.add(phone, phoneScreen);
    for (let i = 0; i < 3; i++) {
      const paper = rbox(0.3, 0.008, 0.42, 0.003, std(i === 2 ? "#ffffff" : "#eef1f5", 0.9));
      paper.position.set(x - topW / 2 + 0.3, 0.512 + i * 0.009, DESK_Z + 0.18);
      paper.rotation.y = (i - 1) * 0.07;
      g.add(paper);
    }
    const cal = rbox(0.2, 0.16, 0.02, 0.006, std("#fffdf6", 0.7));
    cal.position.set(x + topW / 2 - 0.52, 0.59, DESK_Z + 0.28);
    cal.rotation.x = -0.18;
    const calBand = box(0.2, 0.045, 0.006, std(member.color, 0.6));
    calBand.position.set(cal.position.x, 0.645, DESK_Z + 0.263);
    calBand.rotation.x = -0.18;
    g.add(cal, calBand);
    // 耳机挂架 + 耳机（头梁 + 耳罩）
    const standPole = cyl(0.012, 0.012, 0.34, std("#3d434c", 0.4, 0.5), 8);
    standPole.position.set(x - topW / 2 + 0.16, 0.68, DESK_Z + 0.3);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 24, Math.PI),
      std("#26292e", 0.5));
    band.position.set(standPole.position.x, 0.86, standPole.position.z);
    g.add(standPole, band);
    for (const side of [-1, 1]) {
      const cupPad = cyl(0.055, 0.055, 0.045, std(member.color, 0.65), 16);
      cupPad.rotation.z = Math.PI / 2;
      cupPad.position.set(standPole.position.x + side * 0.11, 0.85, standPole.position.z);
      g.add(cupPad);
    }
  }
  // 书柜顶：横放书堆 + 小座钟 + 花瓶
  const bookCols = ["#c8553d", "#4a6fa5", "#4a7d5c", "#d9b44a"];
  bookCols.forEach((col, i) => {
    const book = rbox(0.34 - i * 0.03, 0.055, 0.26, 0.01, std(col, 0.7));
    book.position.set(-6.25, 2.46 + i * 0.057, 1.72);
    book.rotation.y = (i - 1.5) * 0.08;
    g.add(book);
  });
  const deskClock = cyl(0.11, 0.11, 0.05, std("#3d434c", 0.45), 24);
  deskClock.rotation.z = Math.PI / 2;
  deskClock.position.set(-6.25, 2.52, 2.45);
  const clockFace = cyl(0.09, 0.09, 0.052, std("#fffdf6", 0.5), 24);
  clockFace.rotation.z = Math.PI / 2;
  clockFace.position.copy(deskClock.position);
  g.add(deskClock, clockFace);
  const vase = cyl(0.055, 0.085, 0.24, std("#7fb0dd", 0.35), 16);
  vase.position.set(-6.25, 2.55, 3.15);
  g.add(vase);
  for (let i = 0; i < 5; i++) {
    const stem = cyl(0.006, 0.006, 0.3, std("#2f7d52", 0.8), 6);
    stem.position.set(-6.25 + (i - 2) * 0.02, 2.78, 3.15 + (i % 2) * 0.03);
    stem.rotation.z = (i - 2) * 0.18;
    const bloom = ball(0.04, std(["#c96a8a", "#f2b04e", "#e8e2f2"][i % 3]!, 0.7), 12, 10);
    bloom.position.set(stem.position.x + (i - 2) * 0.05, 2.95, stem.position.z);
    g.add(stem, bloom);
  }
  // 沙发茶几：咖啡杯面 + 遥控器 + 纸巾盒
  const coffeeTop = cyl(0.042, 0.042, 0.012, std("#6f4525", 0.35), 16);
  coffeeTop.position.set(-2.32, 0.47, 2.32);
  const coffeeCup = cyl(0.05, 0.04, 0.09, std("#ffffff", 0.4), 16);
  coffeeCup.position.set(-2.32, 0.43, 2.32);
  const remote = rbox(0.07, 0.02, 0.2, 0.008, std("#26292e", 0.45));
  remote.position.set(-2.85, 0.415, 2.0);
  remote.rotation.y = 0.5;
  const tissue = rbox(0.24, 0.09, 0.13, 0.02, std("#b7c2cf", 0.8));
  tissue.position.set(-2.45, 0.45, 1.92);
  const tissuePaper = ball(0.045, std("#ffffff", 0.95), 10, 8);
  tissuePaper.scale.set(1.2, 0.7, 0.7);
  tissuePaper.position.set(-2.45, 0.52, 1.92);
  g.add(coffeeTop, coffeeCup, remote, tissue, tissuePaper);
  // 圆桌：打开的笔记本电脑 + 水瓶 + 笔记本钢笔
  const lapBase = rbox(0.42, 0.025, 0.3, 0.008, std("#9aa1ab", 0.35, 0.5));
  lapBase.position.set(2.55, 0.5, 1.18);
  lapBase.rotation.y = 0.5;
  const lapScreen = rbox(0.42, 0.28, 0.018, 0.008, std("#26292e", 0.4));
  lapScreen.position.set(2.47, 0.63, 1.29);
  lapScreen.rotation.set(-0.32, 0.5, 0);
  const lapGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.24),
    new THREE.MeshBasicMaterial({ color: "#bfe3ff" }));
  lapGlow.position.set(2.485, 0.632, 1.278);
  lapGlow.rotation.set(-0.32, 0.5 + Math.PI, 0);
  g.add(lapBase, lapScreen, lapGlow);
  for (const [bx, bz] of [[3.15, 0.72], [2.35, 0.62]] as const) {
    const bottle = cyl(0.04, 0.045, 0.2, new THREE.MeshPhysicalMaterial({
      color: "#bfe3ff", roughness: 0.15, transparent: true, opacity: 0.65,
    }), 14);
    bottle.position.set(bx, 0.59, bz);
    const cap = cyl(0.022, 0.022, 0.035, std("#2f7d6e", 0.5), 10);
    cap.position.set(bx, 0.71, bz);
    g.add(bottle, cap);
  }
  // 茶水间：咖啡机 + 茶叶罐标签 + 挂杯架
  const coffeeMachine = rbox(0.42, 0.52, 0.4, 0.04, std("#26292e", 0.4));
  coffeeMachine.position.set(1.85, 1.04, -4.32);
  const machineFace = box(0.3, 0.18, 0.02, std("#7fd8c8", 0.3));
  machineFace.position.set(1.85, 1.16, -4.11);
  const dripCup = cyl(0.045, 0.037, 0.08, std("#ffffff", 0.4), 14);
  dripCup.position.set(1.85, 0.82, -4.14);
  g.add(coffeeMachine, machineFace, dripCup);
  for (let i = 0; i < 5; i++) {
    const label = box(0.09, 0.07, 0.006, std("#fffdf6", 0.8));
    label.position.set(0.5 + i * 0.33, 1.75, -4.34);
    g.add(label);
  }
  // 董事长办公室：边柜 + 奖杯 + 证书框 + 地球仪（二楼）
  const y = FLOOR2_Y;
  const sideboard = rbox(1.7, 0.62, 0.42, 0.04, std("#5b3d26", 0.55));
  sideboard.position.set(-3.6, y + 0.31, -4.32);
  g.add(sideboard);
  for (let i = 0; i < 3; i++) {
    const trophyBase = rbox(0.16, 0.05, 0.16, 0.01, std("#2e333b", 0.5));
    trophyBase.position.set(-4.15 + i * 0.42, y + 0.65, -4.32);
    const stem = cyl(0.02, 0.03, 0.12, std("#c9a355", 0.25, 0.85), 10);
    stem.position.set(trophyBase.position.x, y + 0.73, -4.32);
    const cupBowl = cyl(0.085, 0.045, 0.14, std("#e8c877", 0.22, 0.9), 18);
    cupBowl.position.set(trophyBase.position.x, y + 0.86, -4.32);
    g.add(trophyBase, stem, cupBowl);
  }
  const globeStand = cyl(0.09, 0.12, 0.06, std("#5b3d26", 0.55), 14);
  globeStand.position.set(-2.85, y + 0.65, -4.32);
  const globe = ball(0.17, std("#7fb0dd", 0.5), 24, 18);
  globe.position.set(-2.85, y + 0.88, -4.32);
  globe.rotation.z = 0.41;
  g.add(globeStand, globe);
  for (const [lx, lz, s] of [[-0.06, 0.14, 0.07], [0.08, 0.12, 0.055], [0.0, -0.15, 0.06]] as const) {
    const land = ball(s, std("#4a7d5c", 0.7), 12, 10);
    land.scale.set(1, 0.75, 0.45);
    land.position.set(globe.position.x + lx, globe.position.y + 0.04, globe.position.z + lz);
    g.add(land);
  }
  const certFrame = rbox(0.72, 0.52, 0.04, 0.015, std("#a08c5f", 0.35, 0.7));
  certFrame.position.set(-1.55, y + 1.55, -4.56);
  const certFace = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.42),
    new THREE.MeshStandardMaterial({ color: "#fffaf0", roughness: 0.7 }));
  certFace.position.set(-1.55, y + 1.55, -4.535);
  const certSeal = cyl(0.055, 0.055, 0.012, std("#c0272d", 0.5), 18);
  certSeal.rotation.x = Math.PI / 2;
  certSeal.position.set(-1.32, y + 1.42, -4.525);
  g.add(certFrame, certFace, certSeal);
  // 会议桌：笔记本电脑 + 矿泉水 + 记号笔
  const meetLap = rbox(0.44, 0.025, 0.3, 0.008, std("#9aa1ab", 0.35, 0.5));
  meetLap.position.set(1.55, y + 0.78, -2.62);
  meetLap.rotation.y = -0.25;
  const meetLapScreen = rbox(0.44, 0.29, 0.018, 0.008, std("#26292e", 0.4));
  meetLapScreen.position.set(1.5, y + 0.92, -2.74);
  meetLapScreen.rotation.set(-0.3, -0.25, 0);
  g.add(meetLap, meetLapScreen);
  for (let i = 0; i < 4; i++) {
    const wb = cyl(0.035, 0.04, 0.18, new THREE.MeshPhysicalMaterial({
      color: "#d6f0ff", roughness: 0.15, transparent: true, opacity: 0.6,
    }), 12);
    wb.position.set(1.25 + i * 0.55, y + 0.85, i % 2 ? -2.18 : -2.92);
    g.add(wb);
  }
  // 健身区：瑜伽砖 + 水壶 + 毛巾
  const yogaBlock = rbox(0.24, 0.12, 0.16, 0.03, std("#7fb0dd", 0.85));
  yogaBlock.position.set(2.55, 0.09, 3.0);
  yogaBlock.rotation.y = 0.4;
  const gymBottle = cyl(0.045, 0.05, 0.22, std("#e08a3c", 0.45), 14);
  gymBottle.position.set(5.55, 0.14, 3.35);
  const towel = rbox(0.34, 0.03, 0.2, 0.012, std("#f7efdd", 0.95));
  towel.position.set(4.35, 0.06, 3.55);
  towel.rotation.y = -0.3;
  g.add(yogaBlock, gymBottle, towel);
  g.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) { mesh.castShadow = false; mesh.receiveShadow = true; }
  });
  scene.add(g);
}

function buildRoom(scene: THREE.Scene, members: OfficeMember[]): RoomRefs {
  const refs: RoomRefs = {
    screens: [], beltTexture: null as unknown as THREE.CanvasTexture,
    clockHour: null as unknown as THREE.Mesh, clockMinute: null as unknown as THREE.Mesh,
    clockSecond: null as unknown as THREE.Mesh,
    pendantMats: [], glowMats: [], windowMats: [],
    signMat: null as unknown as THREE.MeshBasicMaterial,
    sun: null as unknown as THREE.DirectionalLight,
    hemi: null as unknown as THREE.HemisphereLight,
    fill: null as unknown as THREE.DirectionalLight,
  };

  refs.hemi = new THREE.HemisphereLight(new THREE.Color("#fffaf0"), new THREE.Color("#cbb894"), 0.95);
  scene.add(refs.hemi);
  refs.sun = new THREE.DirectionalLight(new THREE.Color("#fff1d6"), 2.1);
  refs.sun.position.set(7, 11, 6);
  refs.sun.castShadow = true;
  refs.sun.shadow.mapSize.set(768, 768);
  refs.sun.shadow.camera.left = -9;
  refs.sun.shadow.camera.right = 9;
  refs.sun.shadow.camera.top = 9;
  refs.sun.shadow.camera.bottom = -9;
  refs.sun.shadow.camera.far = 32;
  refs.sun.shadow.bias = -0.0004;
  scene.add(refs.sun);
  refs.fill = new THREE.DirectionalLight(new THREE.Color("#d7e8dd"), 0.5);
  refs.fill.position.set(-8, 6, 8);
  scene.add(refs.fill);

  // 微缩底座：深绿厚板 + 黄铜描边
  const slab = rbox(13.8, 0.5, 10.0, 0.12, std("#2e333b", 0.55));
  slab.position.set(0, -0.27, 0);
  scene.add(slab);
  const slabTrim = rbox(13.9, 0.09, 10.1, 0.04, std("#a08c5f", 0.4, 0.5));
  slabTrim.position.set(0, -0.06, 0);
  scene.add(slabTrim);

  // 人字拼木地板（参考归档 code.html 的 herringbone，现代办公室浅橡木）
  const herringbone = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#8a6544";
    g.fillRect(0, 0, w, h);
    const shades = ["#cbb086", "#bfa078", "#b29168", "#d3b891"];
    const s = 64;
    for (let y = -h; y < h * 2; y += s) {
      for (let x = -w; x < w * 2; x += s) {
        g.save();
        g.translate(x, y);
        g.rotate(((x / s + y / s) % 2 === 0 ? 1 : -1) * Math.PI / 4);
        g.fillStyle = shades[Math.abs((x * 7 + y * 13) >> 5) % shades.length]!;
        g.fillRect(0, 0, s * 1.42, s * 0.46);
        g.strokeStyle = "rgba(70,45,25,0.45)";
        g.lineWidth = 3;
        g.strokeRect(0, 0, s * 1.42, s * 0.46);
        g.restore();
      }
    }
  });
  herringbone.texture.wrapS = herringbone.texture.wrapT = THREE.RepeatWrapping;
  herringbone.texture.repeat.set(3.4, 2.5);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(13.4, 0.06, 9.6),
    new THREE.MeshStandardMaterial({ map: herringbone.texture, roughness: 0.68 }),
  );
  floor.position.y = -0.03;
  floor.receiveShadow = true;
  scene.add(floor);

  // 墙：奶油后墙 + 左墙（剖面式），深绿护墙板 + 黄铜线条
  const backWall = box(13.4, 5.55, 0.22, std("#f6f1e7", 0.95));
  backWall.position.set(0, 2.78, -4.72);
  backWall.castShadow = false;
  scene.add(backWall);
  const leftWall = box(0.22, 5.55, 9.6, std("#f1eadd", 0.95));
  leftWall.position.set(-6.62, 2.78, 0);
  leftWall.castShadow = false;
  scene.add(leftWall);
  const wainscot = box(13.4, 0.62, 0.05, std("#3d434c", 0.8));
  wainscot.position.set(0, 0.31, -4.59);
  scene.add(wainscot);
  const wainscotL = box(0.05, 0.62, 9.6, std("#3d434c", 0.8));
  wainscotL.position.set(-6.49, 0.31, 0);
  scene.add(wainscotL);
  for (const y of [0.64, 5.28]) {
    const trim = box(13.4, 0.045, 0.05, std("#a08c5f", 0.4, 0.5));
    trim.position.set(0, y, -4.59);
    scene.add(trim);
  }

  // 落地窗（城市天际线）
  const daySky = skylineTexture(false);
  const nightSky = skylineTexture(true);
  for (const wx of [-4.9, -1.65, 1.65, 4.9]) {
    const frame = rbox(2.75, 2.7, 0.1, 0.05, std("#fffdf6", 0.45));
    frame.position.set(wx, 3.68, -4.58);
    frame.castShadow = false;
    scene.add(frame);
    const paneMat = new THREE.MeshBasicMaterial({ map: daySky });
    paneMat.userData.day = daySky;
    paneMat.userData.night = nightSky;
    refs.windowMats.push(paneMat);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 2.5), paneMat);
    pane.position.set(wx, 3.68, -4.52);
    scene.add(pane);
    const mullionV = box(0.05, 2.5, 0.04, std("#3d434c", 0.5));
    mullionV.position.set(wx, 3.68, -4.5);
    const mullionH = box(2.55, 0.05, 0.04, std("#3d434c", 0.5));
    mullionH.position.set(wx, 4.18, -4.5);
    scene.add(mullionV, mullionH);
    const sill = rbox(2.9, 0.08, 0.24, 0.03, std("#fffdf6", 0.5));
    sill.position.set(wx, 2.3, -4.48);
    scene.add(sill);
  }

  // 招牌
  const signTex = canvasTexture(1024, 160, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.font = '600 76px "PingFang SC", system-ui, sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "14px"; } catch { /* 字距不支持则忽略 */ }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ffffff";
    c.fillText("宇宙无敌帅神集团", w / 2, h / 2);
  });
  refs.signMat = new THREE.MeshBasicMaterial({ map: signTex.texture, transparent: true, color: "#3d434c" });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.5), refs.signMat);
  sign.position.set(0, 5.18, -4.58);
  scene.add(sign);

  // 左墙：白板 + 海报
  const boardTex = canvasTexture(1024, 768, (c, w, h) => {
    c.scale(2, 2); w = 512; h = 384;
    c.fillStyle = "#fffdf6"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#31363f";
    c.font = '600 36px "PingFang SC", sans-serif';
    c.fillText("本周看板", 28, 56);
    const cols: [string, string][] = [["待派活", "#8fa3b8"], ["进行中", "#d97706"], ["已完成", "#2f7d52"]];
    cols.forEach(([name, color], i) => {
      const x = 28 + i * 160;
      c.fillStyle = color;
      c.beginPath(); c.roundRect(x, 84, 140, 40, 10); c.fill();
      c.fillStyle = "#ffffff"; c.font = '700 26px "PingFang SC", sans-serif';
      c.fillText(name, x + 16, 113);
      for (let j = 0; j < 3 - (i === 2 ? 1 : 0); j++) {
        c.fillStyle = ["#fef3c7", "#e3e9f0", "#fde8e0", "#e6e2f2"][(i + j) % 4]!;
        c.beginPath(); c.roundRect(x + 4, 142 + j * 74, 132, 60, 8); c.fill();
        c.fillStyle = "rgba(38,42,48,0.5)";
        c.fillRect(x + 18, 160 + j * 74, 90, 8);
        c.fillRect(x + 18, 180 + j * 74, 64, 8);
      }
    });
  });
  // 落地白板画架（中央讨论区）
  const board = rbox(1.75, 1.3, 0.08, 0.03, std("#b4bec9", 0.4, 0.4));
  board.position.set(-1.15, 1.28, 1.58);
  scene.add(board);
  const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 1.18),
    new THREE.MeshStandardMaterial({ map: boardTex.texture, roughness: 0.35 }));
  boardFace.position.set(-1.15, 1.28, 1.63);
  scene.add(boardFace);
  for (const side of [-1, 1]) {
    const easelLeg = cyl(0.028, 0.028, 0.72, std("#7d5636", 0.55), 10);
    easelLeg.position.set(-1.15 + side * 0.68, 0.34, 1.58);
    easelLeg.rotation.z = side * 0.14;
    scene.add(easelLeg);
  }
  const easelTray = rbox(1.5, 0.045, 0.14, 0.02, std("#7d5636", 0.55));
  easelTray.position.set(-1.15, 0.6, 1.66);
  scene.add(easelTray);

  const poster = (text: string, sub: string, bg: string, fg: string, z: number) => {
    const tex = canvasTexture(480, 630, (c, w, h) => {
      c.scale(1.5, 1.5); w = 320; h = 420;
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(16, 16, w - 32, h - 32);
      c.fillStyle = fg; c.textAlign = "center";
      c.font = '600 66px "PingFang SC", sans-serif';
      text.split("").forEach((ch, i) => c.fillText(ch, w / 2, 130 + i * 88));
      c.font = '600 25px "PingFang SC", sans-serif';
      c.fillText(sub, w / 2, h - 48);
    });
    const frame = rbox(0.06, 1.28, 0.98, 0.02, std("#7d5636", 0.5));
    frame.position.set(-6.48, 2.1, z);
    scene.add(frame);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.18),
      new THREE.MeshStandardMaterial({ map: tex.texture, roughness: 0.6 }));
    face.rotation.y = Math.PI / 2;
    face.position.set(-6.44, 2.1, z);
    scene.add(face);
  };
  poster("先实测", "再交付", "#2e333b", "#f0cf82", 3.55);
  poster("结果优先", "证据说话", "#f7efdd", "#9a6a2f", 4.45);

  /* 企业文化墙（左墙上部空白面）：现代排版，细字留白、大小层级 */
  const cultureTex = canvasTexture(1280, 440, (c, w, h) => {
    c.fillStyle = "#fbfaf7"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#d8d2c4"; c.lineWidth = 2; c.strokeRect(18, 18, w - 36, h - 36);
    c.textAlign = "left"; c.textBaseline = "middle";
    c.fillStyle = "#a08c5f";
    c.font = '500 25px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "10px"; } catch { /* 忽略 */ }
    c.fillText("企业文化 · CULTURE", 64, 66);
    c.fillStyle = "#2e333b";
    c.font = '600 64px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "8px"; } catch { /* 忽略 */ }
    c.fillText("宇宙无敌帅神集团", 60, 140);
    c.fillStyle = "#a08c5f"; c.fillRect(64, 192, 72, 4);
    const slogans: [string, string][] = [
      ["董事长最帅", "颜值即正义"], ["都爱董事长", "全员一条心"],
      ["听董事长的话", "指哪打哪"], ["董事长说什么都对", "先执行，再汇报"],
    ];
    slogans.forEach(([main, sub], i) => {
      const x = 64 + (i % 2) * 600;
      const y = 262 + Math.floor(i / 2) * 96;
      c.fillStyle = "#a08c5f";
      c.beginPath(); c.arc(x + 7, y - 12, 6, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#33383f";
      c.font = '600 40px "PingFang SC", sans-serif';
      try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "3px"; } catch { /* 忽略 */ }
      c.fillText(main, x + 32, y - 12);
      c.fillStyle = "#8a8f98";
      c.font = '400 25px "PingFang SC", sans-serif';
      c.fillText(sub, x + 32, y + 30);
    });
  });
  const cultureFrame = rbox(0.06, 1.72, 4.9, 0.02, std("#c9c2b2", 0.45, 0.35));
  cultureFrame.position.set(-6.5, 4.12, 0.35);
  scene.add(cultureFrame);
  const cultureFace = new THREE.Mesh(
    new THREE.PlaneGeometry(4.74, 1.58),
    new THREE.MeshStandardMaterial({
      map: cultureTex.texture, roughness: 0.55,
      emissive: new THREE.Color("#ffffff"), emissiveMap: cultureTex.texture, emissiveIntensity: 0.32,
    }),
  );
  cultureFace.rotation.y = Math.PI / 2;
  cultureFace.position.set(-6.46, 4.12, 0.35);
  scene.add(cultureFace);

  /* 外墙大招牌：转到侧面/背面也不空白，现代大楼标识排版 */
  const exteriorTex = canvasTexture(1400, 620, (c, w, h) => {
    c.fillStyle = "#2e333b"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#a08c5f"; c.lineWidth = 3; c.strokeRect(26, 26, w - 52, h - 52);
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = "#c9b98a";
    c.font = '500 34px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "16px"; } catch { /* 忽略 */ }
    c.fillText("宇 宙 无 敌 帅 神 集 团 · 总 部", w / 2, 104);
    c.fillStyle = "#f7f3ea";
    c.font = '700 138px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "10px"; } catch { /* 忽略 */ }
    c.fillText("宇宙无敌帅神集团", w / 2, 252);
    c.fillStyle = "#a08c5f"; c.fillRect(w / 2 - 60, 352, 120, 5);
    c.fillStyle = "#e8e2d2";
    c.font = '500 46px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "6px"; } catch { /* 忽略 */ }
    c.fillText("董事长最帅 · 都爱董事长", w / 2, 432);
    c.fillStyle = "#9aa1ab";
    c.font = '400 36px "PingFang SC", sans-serif';
    c.fillText("听董事长的话 · 董事长说什么都对", w / 2, 512);
  });
  const exteriorMat = new THREE.MeshStandardMaterial({
    map: exteriorTex.texture, roughness: 0.6,
    emissive: new THREE.Color("#ffffff"), emissiveMap: exteriorTex.texture, emissiveIntensity: 0.38,
  });
  const exteriorLeft = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 3.36), exteriorMat);
  exteriorLeft.rotation.y = -Math.PI / 2;
  exteriorLeft.position.set(-6.75, 3.15, 0.2);
  scene.add(exteriorLeft);
  const exteriorBack = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 3.8), exteriorMat);
  exteriorBack.rotation.y = Math.PI;
  exteriorBack.position.set(0, 3.05, -4.85);
  scene.add(exteriorBack);

  /* 欢迎横幅：二楼栏杆正面，红底金字，群友参观学习 */
  const bannerTex = canvasTexture(2048, 176, (c, w, h) => {
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#c0272d"); grad.addColorStop(0.5, "#a51f26"); grad.addColorStop(1, "#8f1a20");
    c.fillStyle = grad; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#e8c877"; c.lineWidth = 4; c.strokeRect(14, 14, w - 28, h - 28);
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = "#f6d98a";
    c.font = '700 92px "PingFang SC", sans-serif';
    try { (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "6px"; } catch { /* 忽略 */ }
    c.fillText("欢迎各位群友莅临宇宙无敌帅神集团参观学习", w / 2, h / 2 + 4);
  });
  const bannerGeo = new THREE.PlaneGeometry(8.4, 0.72, 48, 1);
  {
    const pos = bannerGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, Math.sin((pos.getX(i) / 8.4 + 0.5) * Math.PI * 6) * 0.035);
    }
    bannerGeo.computeVertexNormals();
  }
  const banner = new THREE.Mesh(bannerGeo, new THREE.MeshStandardMaterial({
    map: bannerTex.texture, roughness: 0.75, side: THREE.DoubleSide,
    emissive: new THREE.Color("#ffffff"), emissiveMap: bannerTex.texture, emissiveIntensity: 0.32,
  }));
  banner.position.set(0.55, FLOOR2_Y + 0.52, 0.16);
  scene.add(banner);
  const bannerRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 8.7, 10), std("#8a6d3b", 0.35, 0.7));
  bannerRod.rotation.z = Math.PI / 2;
  bannerRod.position.set(0.55, FLOOR2_Y + 0.9, 0.16);
  scene.add(bannerRod);

  // 时钟（真实时间）
  const clockGroup = new THREE.Group();
  const rim = cyl(0.34, 0.34, 0.07, std("#3d434c", 0.45), 36);
  rim.rotation.x = Math.PI / 2;
  const face = cyl(0.3, 0.3, 0.075, std("#fffdf6", 0.5), 36);
  face.rotation.x = Math.PI / 2;
  clockGroup.add(rim, face);
  for (let i = 0; i < 12; i++) {
    const tick = box(0.025, i % 3 === 0 ? 0.07 : 0.04, 0.02, std("#3d434c", 0.5));
    const a = (i / 12) * Math.PI * 2;
    tick.position.set(Math.sin(a) * 0.24, Math.cos(a) * 0.24, 0.045);
    tick.rotation.z = -a;
    clockGroup.add(tick);
  }
  const hand = (len: number, wdt: number, color: string) => {
    const geo = new THREE.BoxGeometry(wdt, len, 0.015);
    geo.translate(0, len / 2 - 0.03, 0);
    const mesh = new THREE.Mesh(geo, std(color, 0.5));
    mesh.position.z = 0.055;
    clockGroup.add(mesh);
    return mesh;
  };
  refs.clockHour = hand(0.15, 0.035, "#31363f");
  refs.clockMinute = hand(0.22, 0.025, "#31363f");
  refs.clockSecond = hand(0.24, 0.012, "#c8553d");
  clockGroup.position.set(6.05, 4.72, -4.55);
  scene.add(clockGroup);

  // 中央地毯 + 休闲/健身垫
  const rugTex = canvasTexture(1024, 640, (c, w, h) => {
    c.scale(2, 2); w = 512; h = 320;
    c.fillStyle = "#ece2cd"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#b08d57"; c.lineWidth = 10; c.strokeRect(18, 18, w - 36, h - 36);
    c.strokeStyle = "rgba(91,138,114,0.55)"; c.lineWidth = 3; c.strokeRect(44, 44, w - 88, h - 88);
    c.fillStyle = "rgba(91,138,114,0.4)";
    for (let i = 0; i < 7; i++) {
      c.beginPath();
      c.arc(80 + i * 60, h / 2 + ((i % 2) * 60 - 30), 13, 0, Math.PI * 2);
      c.fill();
    }
  });
  const rug = rbox(5.2, 0.035, 3.0, 0.06, new THREE.MeshStandardMaterial({ map: rugTex.texture, roughness: 0.95 }));
  rug.position.set(-0.3, 0.02, 0.75);
  rug.castShadow = false;
  scene.add(rug);
  const loungeMat = rbox(4.6, 0.03, 2.5, 0.06, std("#d9e4d8", 0.95));
  loungeMat.position.set(-3.6, 0.015, 3.15);
  loungeMat.castShadow = false;
  scene.add(loungeMat);
  const gymMat = rbox(4.3, 0.03, 2.7, 0.06, std("#3d4a42", 0.95));
  gymMat.position.set(4.35, 0.015, 3.0);
  gymMat.castShadow = false;
  scene.add(gymMat);

  /* 工位区：胡桃木桌面 + 深绿桌腿（贴合模型坐姿高度） */
  for (const member of members) {
    const x = DESK_X[member.key] ?? 0;
    const isLead = member.key === "muse";
    const desk = new THREE.Group();
    desk.position.set(x, 0, DESK_Z);
    const topW = isLead ? 2.0 : 1.72;
    const top = rbox(topW, 0.07, 0.92, 0.03, std("#b78e63", 0.5));
    top.position.y = 0.47;
    desk.add(top);
    const edge = rbox(topW, 0.035, 0.94, 0.015, std(member.color, 0.5));
    edge.position.y = 0.425;
    desk.add(edge);
    for (const side of [-1, 1]) {
      for (const zz of [-0.36, 0.36]) {
        const leg = cyl(0.032, 0.032, 0.44, std("#7d8896", 0.45, 0.3), 12);
        leg.position.set((topW / 2 - 0.12) * side, 0.22, zz);
        desk.add(leg);
      }
    }
    const glowMat = new THREE.MeshBasicMaterial({ color: member.color, transparent: true, opacity: 0 });
    refs.glowMats.push(glowMat);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(topW - 0.2, 0.03, 0.03), glowMat);
    glow.position.set(0, 0.38, 0.44);
    desk.add(glow);
    const glowFloor = new THREE.Mesh(new THREE.PlaneGeometry(topW + 0.5, 1.7),
      new THREE.MeshBasicMaterial({ color: member.color, transparent: true, opacity: 0, depthWrite: false }));
    glowFloor.rotation.x = -Math.PI / 2;
    glowFloor.position.set(0, 0.012, 0.1);
    refs.glowMats.push(glowFloor.material as THREE.MeshBasicMaterial);
    desk.add(glowFloor);

    const makeMonitor = (mx: number, rotY: number, wdt: number) => {
      const group = new THREE.Group();
      group.position.set(mx, 0, 0.18);
      group.rotation.y = rotY;
      const body = rbox(wdt, wdt * 0.62, 0.045, 0.02, std("#2c3a34", 0.35));
      body.position.y = 0.86;
      group.add(body);
      const scr = canvasTexture(512, 320, () => undefined);
      const material = new THREE.MeshStandardMaterial({
        map: scr.texture, emissive: new THREE.Color("#ffffff"),
        emissiveMap: scr.texture, emissiveIntensity: 0.55, roughness: 0.3,
      });
      refs.screens.push({ key: member.key, canvas: scr.canvas, ctx: scr.ctx, texture: scr.texture, material, color: member.color });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(wdt - 0.07, wdt * 0.62 - 0.07), material);
      screen.rotation.y = Math.PI;
      screen.position.set(0, 0.86, -0.026);
      group.add(screen);
      const backBar = new THREE.Mesh(new THREE.PlaneGeometry(wdt * 0.55, 0.04),
        new THREE.MeshBasicMaterial({ color: member.color }));
      backBar.position.set(0, 0.98, 0.026);
      group.add(backBar);
      const logoDot = ball(0.032, new THREE.MeshBasicMaterial({ color: member.color }), 14, 10);
      logoDot.scale.z = 0.4;
      logoDot.position.set(0, 0.78, 0.028);
      group.add(logoDot);
      const neck = box(0.08, 0.26, 0.045, std("#767e89", 0.4, 0.4));
      neck.position.set(0, 0.62, 0.04);
      const foot = rbox(0.4, 0.03, 0.24, 0.015, std("#767e89", 0.4, 0.4));
      foot.position.set(0, 0.52, 0.02);
      group.add(neck, foot);
      desk.add(group);
    };
    if (isLead) { makeMonitor(-0.42, 0.16, 0.8); makeMonitor(0.42, -0.16, 0.8); }
    else makeMonitor(0, 0, 0.98);

    const kbTex = canvasTexture(512, 192, (c, w, h) => {
      c.scale(2, 2); w = 256; h = 96;
      c.fillStyle = "#414c4c"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#e8eae4";
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 13; col++) {
          c.beginPath();
          c.roundRect(8 + col * 19, 8 + row * 21, 15, 16, 3);
          c.fill();
        }
      }
      c.fillStyle = member.color;
      c.beginPath(); c.roundRect(70, 72, 116, 16, 4); c.fill();
    });
    const keyboard = rbox(0.76, 0.035, 0.29, 0.015,
      new THREE.MeshStandardMaterial({ map: kbTex.texture, roughness: 0.5 }));
    keyboard.position.set(isLead ? 0 : -0.08, 0.525, -0.2);
    desk.add(keyboard);
    const mouse = ball(0.052, std("#2c3a34", 0.4), 16, 12);
    mouse.scale.set(0.85, 0.55, 1.25);
    mouse.position.set(0.5, 0.53, -0.2);
    desk.add(mouse);
    const mugMesh = cyl(0.052, 0.043, 0.1, std(member.color, 0.4), 16);
    mugMesh.position.set(-topW / 2 + 0.22, 0.555, -0.14);
    desk.add(mugMesh);
    const notebook = rbox(0.29, 0.022, 0.39, 0.01, std("#f7efdd", 0.85));
    notebook.position.set(topW / 2 - 0.27, 0.515, -0.12);
    notebook.rotation.y = 0.18;
    desk.add(notebook);
    if (member.key === "codex" || member.key === "minis") {
      const mini = plant(0.3, member.color);
      mini.position.set(topW / 2 - 0.23, 0.51, 0.26);
      desk.add(mini);
    } else {
      const lampBase = cyl(0.085, 0.105, 0.035, std("#3d434c", 0.4, 0.4), 18);
      lampBase.position.set(topW / 2 - 0.23, 0.525, 0.24);
      const lampArm = cyl(0.016, 0.016, 0.44, std("#3d434c", 0.4, 0.4), 10);
      lampArm.position.set(topW / 2 - 0.29, 0.74, 0.22);
      lampArm.rotation.z = 0.35;
      const shadeMat = new THREE.MeshStandardMaterial({
        color: member.color, emissive: new THREE.Color(member.color), emissiveIntensity: 0.25, roughness: 0.5,
      });
      refs.pendantMats.push(shadeMat);
      const shade = cyl(0.065, 0.12, 0.16, shadeMat, 20);
      shade.position.set(topW / 2 - 0.4, 0.94, 0.18);
      shade.rotation.z = 0.5;
      desk.add(lampBase, lampArm, shade);
    }
    const plate = pillSprite(member.name, { bg: member.color, fg: "#ffffff", fontPx: 30, height: 0.16 });
    plate.position.set(0, 0.66, 0.52);
    desk.add(plate);
    scene.add(desk);

    // 工学椅（座高 0.3，贴合 SitDown/Typing）
    const chair = new THREE.Group();
    chair.position.set(x, 0, CHAIR_Z);
    const chairMat = std("#8b98a8", 0.9);
    const seat = rbox(0.56, 0.1, 0.53, 0.05, chairMat);
    seat.position.y = 0.27;
    const backrest = rbox(0.52, 0.62, 0.09, 0.05, chairMat);
    backrest.position.set(0, 0.66, -0.29);
    backrest.rotation.x = -0.1;
    const headrest = rbox(0.29, 0.13, 0.075, 0.04, std(member.color, 0.7));
    headrest.position.set(0, 1.04, -0.34);
    chair.add(seat, backrest, headrest);
    for (const side of [-1, 1]) {
      const armrest = rbox(0.075, 0.045, 0.4, 0.02, chairMat);
      armrest.position.set(0.33 * side, 0.47, -0.02);
      const post = box(0.045, 0.17, 0.045, std("#9aa1ab", 0.4, 0.5));
      post.position.set(0.33 * side, 0.37, -0.14);
      chair.add(armrest, post);
    }
    const pole = cyl(0.033, 0.033, 0.22, std("#c3c9d1", 0.3, 0.7), 12);
    pole.position.y = 0.13;
    chair.add(pole);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = box(0.33, 0.038, 0.058, std("#9aa1ab", 0.4, 0.5));
      spoke.position.set(Math.cos(a) * 0.165, 0.05, Math.sin(a) * 0.165);
      spoke.rotation.y = -a;
      const caster = ball(0.043, std("#26292e", 0.5), 12, 10);
      caster.position.set(Math.cos(a) * 0.33, 0.043, Math.sin(a) * 0.33);
      chair.add(spoke, caster);
    }
    scene.add(chair);

    // 黄铜吊灯
    const pendant = new THREE.Group();
    pendant.position.set(x, 0, DESK_Z + 0.1);
    const cord = cyl(0.011, 0.011, 0.34, std("#3d434c", 0.6), 8);
    cord.position.y = 2.08;
    const shadeMat = new THREE.MeshStandardMaterial({
      color: "#2e333b", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.15, roughness: 0.45, metalness: 0.3,
    });
    refs.pendantMats.push(shadeMat);
    const shade = cyl(0.085, 0.23, 0.25, shadeMat, 24);
    shade.position.y = 1.88;
    const bulb = ball(0.065, new THREE.MeshBasicMaterial({ color: "#fff3d6" }), 16, 12);
    bulb.position.y = 1.79;
    pendant.add(cord, shade, bulb);
    scene.add(pendant);
  }

  // 绿植隔断（±3.45 两处留过道，成员绕进工位区，不穿隔断）
  for (const px of [-5.75, -1.15, 1.15, 5.75]) {
    const planter = rbox(1.05, 0.38, 0.38, 0.05, std("#f3ead8", 0.6));
    planter.position.set(px, 0.19, -0.1);
    scene.add(planter);
    for (let i = 0; i < 4; i++) {
      const leaf = ball(0.16, std(["#2f7d52", "#37935f", "#43a56b"][i % 3]!, 0.85), 14, 10);
      leaf.scale.set(1, 1.25, 0.8);
      leaf.position.set(px - 0.36 + i * 0.24, 0.52 + (i % 2) * 0.09, -0.1);
      scene.add(leaf);
    }
  }

  /* 休闲阅读区 */
  const shelf = bookshelf(2.6, 2.4);
  shelf.position.set(-6.25, 1.2, 2.5);
  shelf.rotation.y = Math.PI / 2;
  scene.add(shelf);
  const chair1 = armchair("#c97b57");
  chair1.position.set(-5.0, 0, 2.45);
  chair1.rotation.y = 0.38;
  scene.add(chair1);
  const chair2 = armchair("#8fa3b8");
  chair2.position.set(-3.62, 0, 3.22);
  chair2.rotation.y = -0.12;
  scene.add(chair2);
  // 沙发（座高贴合坐姿）
  const sofa = new THREE.Group();
  sofa.position.set(-1.95, 0, 3.55);
  const sofaMat = std("#aeb6c2", 0.92);
  const sofaBase = rbox(1.95, 0.34, 0.86, 0.1, sofaMat);
  sofaBase.position.y = 0.24;
  const sofaBack = rbox(1.95, 0.62, 0.23, 0.1, sofaMat);
  sofaBack.position.set(0, 0.62, -0.35);
  sofa.add(sofaBase, sofaBack);
  for (const side of [-1, 1]) {
    const arm = rbox(0.25, 0.34, 0.86, 0.1, sofaMat);
    arm.position.set(0.97 * side, 0.5, 0);
    sofa.add(arm);
    const cushion = rbox(0.82, 0.15, 0.7, 0.07, std("#c6ccd6", 0.92));
    cushion.position.set(0.44 * side, 0.42, 0.03);
    sofa.add(cushion);
    const pillow = rbox(0.4, 0.4, 0.13, 0.07, std(side < 0 ? "#d9b44a" : "#c96a8a", 0.95));
    pillow.position.set(0.62 * side, 0.64, -0.21);
    pillow.rotation.set(-0.2, 0, 0.15 * side);
    sofa.add(pillow);
  }
  scene.add(sofa);
  const table = new THREE.Group();
  table.position.set(-2.6, 0, 2.15);
  const tableTop = cyl(0.5, 0.5, 0.045, std("#f3ead8", 0.4), 32);
  tableTop.position.y = 0.38;
  const tableLeg = cyl(0.038, 0.15, 0.36, std("#7d5636", 0.6), 16);
  tableLeg.position.y = 0.18;
  table.add(tableTop, tableLeg);
  const mag = rbox(0.33, 0.018, 0.45, 0.008, std("#c96a8a", 0.7));
  mag.position.set(-0.08, 0.415, 0.02);
  mag.rotation.y = 0.4;
  const mag2 = rbox(0.29, 0.018, 0.41, 0.008, std("#4a6fa5", 0.7));
  mag2.position.set(0.14, 0.435, -0.06);
  mag2.rotation.y = -0.25;
  table.add(mag, mag2);
  scene.add(table);
  const floorLamp = new THREE.Group();
  floorLamp.position.set(-5.85, 0, 3.6);
  const lampBase2 = cyl(0.16, 0.19, 0.05, std("#3d434c", 0.5, 0.4), 20);
  lampBase2.position.y = 0.03;
  const lampPole = cyl(0.02, 0.02, 1.45, std("#3d434c", 0.5, 0.4), 10);
  lampPole.position.y = 0.77;
  const lampShadeMat = new THREE.MeshStandardMaterial({
    color: "#f7efdd", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.35, roughness: 0.8,
  });
  refs.pendantMats.push(lampShadeMat);
  const lampShade = cyl(0.19, 0.26, 0.34, lampShadeMat, 24);
  lampShade.position.y = 1.62;
  floorLamp.add(lampBase2, lampPole, lampShade);
  scene.add(floorLamp);

  /* 熊哥角：沙袋 + 杠铃（右侧，原咖啡角改茶水间后腾出） */
  const bagStand = new THREE.Group();
  bagStand.position.set(6.0, 0, -0.85);
  const bagPole = cyl(0.04, 0.04, 1.9, std("#3d434c", 0.45, 0.5), 12);
  bagPole.position.y = 0.95;
  const bagArm = cyl(0.032, 0.032, 0.62, std("#3d434c", 0.45, 0.5), 10);
  bagArm.rotation.z = Math.PI / 2;
  bagArm.position.set(-0.28, 1.86, 0);
  const bagBase = cyl(0.3, 0.36, 0.12, std("#26292e", 0.6), 20);
  bagBase.position.y = 0.06;
  bagStand.add(bagPole, bagArm, bagBase);
  const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.72, 8, 20), std("#c8553d", 0.65));
  bag.position.set(-0.56, 1.12, 0);
  bag.castShadow = true;
  const bagStripe = cyl(0.215, 0.215, 0.12, std("#f7efdd", 0.65), 20);
  bagStripe.position.set(-0.56, 1.32, 0);
  bagStand.add(bag, bagStripe);
  scene.add(bagStand);

  /* 圆桌讨论区 */
  const roundTable = new THREE.Group();
  roundTable.position.set(2.75, 0, 0.95);
  const rtTop = cyl(0.72, 0.72, 0.05, std("#f3ead8", 0.45), 36);
  rtTop.position.y = 0.46;
  const rtEdge = cyl(0.73, 0.73, 0.025, std("#a08c5f", 0.4, 0.5), 36);
  rtEdge.position.y = 0.43;
  const rtLeg = cyl(0.05, 0.2, 0.43, std("#7d8896", 0.45, 0.3), 16);
  rtLeg.position.y = 0.215;
  roundTable.add(rtTop, rtEdge, rtLeg);
  const rtPlant = plant(0.34);
  rtPlant.position.y = 0.49;
  roundTable.add(rtPlant);
  for (const [cx, cz] of [[-0.4, 0.25], [0.38, -0.3]] as const) {
    const cup = cyl(0.05, 0.04, 0.09, std("#ffffff", 0.4), 14);
    cup.position.set(cx, 0.53, cz);
    roundTable.add(cup);
  }
  scene.add(roundTable);
  for (const [sx, sz, ry] of [[2.05, 1.5, -2.35], [3.45, 0.45, 2.2]] as const) {
    const stool = new THREE.Group();
    stool.position.set(sx, 0, sz);
    stool.rotation.y = ry;
    const cushion = cyl(0.26, 0.27, 0.07, std("#c9a87c", 0.95), 28);
    cushion.position.y = 0.3;
    stool.add(cushion);
    for (const [lx, lz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]] as const) {
      const leg = box(0.045, 0.27, 0.045, std("#9c7855", 0.6));
      leg.position.set(lx, 0.135, lz);
      stool.add(leg);
    }
    scene.add(stool);
  }

  /* 健身区 */
  const treadmill = new THREE.Group();
  treadmill.position.set(4.88, 0, 2.3);
  treadmill.rotation.y = -0.22;
  const beltTex = canvasTexture(128, 256, (c, w, h) => {
    c.fillStyle = "#26292e"; c.fillRect(0, 0, w, h);
    c.fillStyle = "rgba(255,255,255,0.16)";
    for (let y = 0; y < h; y += 32) c.fillRect(10, y, w - 20, 5);
    c.fillStyle = "#a08c5f";
    c.fillRect(4, 0, 5, h); c.fillRect(w - 9, 0, 5, h);
  });
  beltTex.texture.wrapT = THREE.RepeatWrapping;
  beltTex.texture.repeat.set(1, 2);
  refs.beltTexture = beltTex.texture;
  const belt = rbox(0.72, 0.13, 1.85, 0.05, std("#2e3d35", 0.7));
  belt.position.y = 0.085;
  const beltTop = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.7),
    new THREE.MeshStandardMaterial({ map: beltTex.texture, roughness: 0.85 }));
  beltTop.rotation.x = -Math.PI / 2;
  beltTop.position.y = 0.155;
  treadmill.add(belt, beltTop);
  for (const side of [-1, 1]) {
    const railPost = cyl(0.028, 0.028, 0.88, std("#767e89", 0.35, 0.6), 12);
    railPost.position.set(0.38 * side, 0.55, 0.78);
    railPost.rotation.x = 0.18;
    const rail = cyl(0.026, 0.026, 0.82, std("#767e89", 0.35, 0.6), 12);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(0.38 * side, 0.97, 0.42);
    treadmill.add(railPost, rail);
  }
  const console_ = rbox(0.82, 0.4, 0.09, 0.04, std("#26292e", 0.4));
  console_.position.set(0, 1.13, 0.92);
  console_.rotation.x = -0.28;
  const consoleScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.28),
    new THREE.MeshBasicMaterial({ color: "#7fd8c8" }));
  consoleScreen.position.set(0, 1.145, 0.87);
  consoleScreen.rotation.set(-0.28, Math.PI, 0);
  treadmill.add(console_, consoleScreen);
  scene.add(treadmill);

  const yogaMat = rbox(0.78, 0.035, 1.9, 0.05, std("#6d5ba8", 0.9));
  yogaMat.position.set(3.02, 0.045, 3.42);
  yogaMat.rotation.y = -0.18;
  scene.add(yogaMat);
  const rolledMat = cyl(0.105, 0.105, 0.76, std("#c96a8a", 0.9), 18);
  rolledMat.rotation.z = Math.PI / 2;
  rolledMat.position.set(2.25, 0.115, 4.25);
  scene.add(rolledMat);
  const ballMesh = ball(0.4, std("#93a7ba", 0.55), 28, 22);
  ballMesh.position.set(6.0, 0.4, 0.95);
  scene.add(ballMesh);
  const rack = new THREE.Group();
  rack.position.set(6.05, 0, 3.55);
  rack.rotation.y = -Math.PI / 2;
  for (const level of [0.26, 0.56]) {
    const bar = rbox(1.5, 0.055, 0.3, 0.02, std("#3d434c", 0.45, 0.5));
    bar.position.y = level;
    rack.add(bar);
  }
  for (const side of [-1, 1]) {
    const leg = box(0.07, 0.68, 0.34, std("#3d434c", 0.45, 0.5));
    leg.position.set(0.7 * side, 0.34, 0);
    rack.add(leg);
  }
  const dumbColors = ["#c8553d", "#e08a3c", "#d9b44a", "#4a7d5c", "#4a6fa5", "#6d5ba8"];
  dumbColors.forEach((color, i) => {
    const level = i < 3 ? 0.65 : 0.35;
    const x = -0.48 + (i % 3) * 0.48;
    const bar = cyl(0.02, 0.02, 0.3, std("#c3c9d1", 0.3, 0.7), 10);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, level, 0);
    rack.add(bar);
    for (const side of [-1, 1]) {
      const plate = cyl(0.095 - (i % 3) * 0.012, 0.095 - (i % 3) * 0.012, 0.055, std(color, 0.55), 18);
      plate.rotation.x = Math.PI / 2;
      plate.position.set(x, level, 0.12 * side);
      rack.add(plate);
    }
  });
  scene.add(rack);
  const kettle = new THREE.Group();
  kettle.position.set(4.35, 0, 4.15);
  const kettleBody = ball(0.16, std("#e08a3c", 0.5), 20, 16);
  kettleBody.position.y = 0.15;
  const kettleHandle = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.026, 10, 24, Math.PI), std("#3d434c", 0.5));
  kettleHandle.position.y = 0.28;
  kettle.add(kettleBody, kettleHandle);
  scene.add(kettle);

  const plantSpots: [number, number, number][] = [
    [-6.05, 4.25, 0.85], [6.15, 4.3, 0.8], [0.55, 4.35, 0.65], [6.15, -1.85, 0.7],
  ];
  for (const [px, pz, s] of plantSpots) {
    const p = plant(s);
    p.position.set(px, 0, pz);
    scene.add(p);
  }

  buildCloseUpDetails(scene, members);
  return refs;
}

/* 显示屏动画内容：每位成员一种 */
function drawScreen(screen: ScreenRig, t: number, active: boolean) {
  const c = screen.ctx;
  if (!c) return;
  const w = 320;
  const h = 200;
  c.save();
  c.scale(screen.canvas.width / w, screen.canvas.height / h); // 高清画布，近景屏幕字清晰
  c.fillStyle = "#12211b";
  c.fillRect(0, 0, w, h);
  c.fillStyle = screen.color;
  c.fillRect(0, 0, w, 26);
  c.fillStyle = "rgba(255,255,255,0.92)";
  for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(16 + i * 18, 13, 5, 0, Math.PI * 2); c.fill(); }
  const speed = active ? 1 : 0.25;
  if (screen.key === "codex" || screen.key === "xiaohong") {
    const lines = ["$ run task --verify", "✓ build passed", "→ dispatching…", "✓ tests 128/128", "→ sync memory", "✓ deploy ready", "$ check status", "✓ all green"];
    c.font = '600 17px "SF Mono", Menlo, monospace';
    for (let i = 0; i < 7; i++) {
      const idx = Math.floor(t * speed * 1.4 + i) % lines.length;
      c.fillStyle = lines[idx]!.startsWith("✓") ? "#4ade80" : lines[idx]!.startsWith("$") ? "#f0cf82" : "#93c5fd";
      c.fillText(lines[idx]!, 16, 58 + i * 20);
    }
    if (Math.floor(t * 2) % 2 === 0) { c.fillStyle = "#eef1f5"; c.fillRect(16, h - 16, 10, 14); }
  } else if (screen.key === "xiaohei") {
    c.strokeStyle = "rgba(168,188,153,0.35)";
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(14, 40 + i * 38); c.lineTo(w - 14, 40 + i * 38); c.stroke(); }
    c.strokeStyle = screen.color;
    c.lineWidth = 4;
    c.beginPath();
    for (let x = 0; x <= w - 28; x += 8) {
      const y = 118 - Math.sin(x * 0.03 + t * speed * 2.2) * 34 - Math.sin(x * 0.011 + t) * 18;
      if (x === 0) c.moveTo(14 + x, y); else c.lineTo(14 + x, y);
    }
    c.stroke();
    c.fillStyle = "#eef1f5";
    c.font = '700 19px "PingFang SC", sans-serif';
    c.fillText("深度分析中…", 16, h - 14);
  } else if (screen.key === "minis") {
    const msgs = ["收到，马上处理", "状态已同步 ✓", "派活已确认", "主控端在线"];
    for (let i = 0; i < 4; i++) {
      const mine = i % 2 === 1;
      const bw = 150 + ((i * 47) % 60);
      const x = mine ? w - bw - 16 : 16;
      const y = 42 + i * 38 + Math.sin(t * speed + i) * 1.5;
      c.fillStyle = mine ? screen.color : "#23272e";
      c.beginPath(); c.roundRect(x, y, bw, 30, 12); c.fill();
      c.fillStyle = "#ffffff";
      c.font = '600 16px "PingFang SC", sans-serif';
      c.fillText(msgs[(i + Math.floor(t * speed * 0.5)) % msgs.length]!, x + 12, y + 21);
    }
  } else {
    const bars = [0.55, 0.8, 0.42, 0.92, 0.66, 0.74];
    bars.forEach((v, i) => {
      const bh = (v + Math.sin(t * speed * 1.8 + i * 1.3) * 0.1) * 105;
      c.fillStyle = ["#7c5cff", "#38bdf8", "#22c55e", "#d9b44a", "#c96a8a", "#e08a3c"][i]!;
      c.beginPath(); c.roundRect(24 + i * 47, 160 - bh, 32, bh, 6); c.fill();
    });
    c.fillStyle = "#eef1f5";
    c.font = '700 18px "PingFang SC", sans-serif';
    c.fillText("团队调度 · 全员状态", 16, h - 12);
  }
  c.restore();
  screen.texture.needsUpdate = true;
}

/* ---------------- 行为路径 ---------------- */

/* 沙滩场景障碍物：GLB 加载后按网格包围盒提取（瞭望塔/小屋/冲浪板等实体），
 * 成员在沙滩走路同样绕行，不穿模型。 */
let beachObstacles: Obstacle[] = [];
const BEACH_BOUNDS = { minX: -6.6, maxX: 6.6, minZ: -3.4, maxZ: 3.1 };
const MEMBER_RADIUS = 0.18;
const STAIR_APPROACH = { x: -4.8, z: 1.5 }; // 楼梯口接近点：避开书柜/单人椅窄口

/**
 * 绕障路径：A* 绕开桌椅/电脑桌/白板/绿植/栏杆/楼梯等全部家具，
 * 上下二楼走左侧楼梯（楼梯口在南侧接近，不从侧面穿楼梯）。
 */
function buildPath(
  from: THREE.Vector3,
  to: { x: number; z: number; y?: number },
  flat = false,
  snapTarget = false,
): THREE.Vector3[] {
  if (flat) {
    if (beachObstacles.length === 0) return [new THREE.Vector3(to.x, to.y ?? 0, to.z)];
    return findPath(from, to, beachObstacles, BEACH_BOUNDS, MEMBER_RADIUS, { snapTarget })
      .map((p) => new THREE.Vector3(p.x, to.y ?? 0, p.z));
  }
  const toY = to.y ?? 0;
  const fromUp = from.y > 1;
  const toUp = toY > 1;
  const stairTop = new THREE.Vector3(STAIR_TOP.x, STAIR_TOP.y, STAIR_TOP.z);
  // 固定楼梯通道：楼梯口转弯对准 -> 12 级台阶逐级上行 -> 二楼落点转弯
  const stairSteps: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    stairSteps.push(new THREE.Vector3(
      STAIR_X, (FLOOR2_Y / 12) * (i + 1), -2.42 + (12 - i - 0.5) * 0.305));
  }
  const stairTurn = new THREE.Vector3(-5.78, 0, 1.72); // 东侧转弯对准楼梯，避开书柜碰撞盒
  if (fromUp && !toUp) {
    const upstairs = findPath(from, STAIR_TOP, OFFICE_OBSTACLES_F2, F2_BOUNDS, MEMBER_RADIUS)
      .map((p) => new THREE.Vector3(p.x, FLOOR2_Y, p.z));
    const downstairs = findPath(STAIR_APPROACH, to, OFFICE_OBSTACLES_F1, F1_BOUNDS, MEMBER_RADIUS, { snapTarget })
      .map((p) => new THREE.Vector3(p.x, 0, p.z));
    return [...upstairs, ...[...stairSteps].reverse(), stairTurn,
      new THREE.Vector3(STAIR_APPROACH.x, 0, STAIR_APPROACH.z), ...downstairs];
  }
  if (!fromUp && toUp) {
    const downstairs = findPath(from, STAIR_APPROACH, OFFICE_OBSTACLES_F1, F1_BOUNDS, MEMBER_RADIUS)
      .map((p) => new THREE.Vector3(p.x, 0, p.z));
    const upstairs = findPath(STAIR_TOP, to, OFFICE_OBSTACLES_F2, F2_BOUNDS, MEMBER_RADIUS, { snapTarget })
      .map((p) => new THREE.Vector3(p.x, toY, p.z));
    return [...downstairs, stairTurn, ...stairSteps, stairTop, ...upstairs];
  }
  if (fromUp && toUp) {
    return findPath(from, to, OFFICE_OBSTACLES_F2, F2_BOUNDS, MEMBER_RADIUS, { snapTarget })
      .map((p) => new THREE.Vector3(p.x, toY, p.z));
  }
  return findPath(from, to, OFFICE_OBSTACLES_F1, F1_BOUNDS, MEMBER_RADIUS, { snapTarget })
    .map((p) => new THREE.Vector3(p.x, 0, p.z));
}

export type ZoomAction = "in" | "out" | "reset" | "focusSelected";

export function Office3D({
  members, selectedKey, viewMode, sceneTheme, sceneId, dispatchEvent, onSelect, onActivities, onTapCharacter, summonEvent,
  bubbleEvent, zoomEvent, onGuide, onZoomLevel,
}: {
  members: OfficeMember[];
  selectedKey: string;
  viewMode: "panorama" | "patrol";
  sceneTheme: SceneTheme;
  sceneId: SceneId;
  dispatchEvent: { key: string; task: string; via: "direct" | "manager"; nonce: number } | null;
  onSelect: (key: string) => void;
  onActivities: (activities: Record<string, string>) => void;
  onTapCharacter: (target: TapTarget) => void;
  summonEvent: { key: string; nonce: number } | null;
  /** 对话卡回复 → 人物头顶气泡（key: 成员/chairman/鱼鱼/bear） */
  bubbleEvent: { key: string; text: string; nonce: number } | null;
  zoomEvent: { action: ZoomAction; nonce: number } | null;
  onGuide: (text: string) => void;
  onZoomLevel: (level: number) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ members, selectedKey, viewMode, sceneTheme, sceneId, dispatchEvent, summonEvent, bubbleEvent, zoomEvent });
  stateRef.current = { members, selectedKey, viewMode, sceneTheme, sceneId, dispatchEvent, summonEvent, bubbleEvent, zoomEvent };
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const tapRef = useRef(onTapCharacter);
  tapRef.current = onTapCharacter;
  const activitiesRef = useRef(onActivities);
  activitiesRef.current = onActivities;
  const guideRef = useRef(onGuide);
  guideRef.current = onGuide;
  const zoomLevelRef = useRef(onZoomLevel);
  zoomLevelRef.current = onZoomLevel;
  const [loadedCount, setLoadedCount] = useState(0);
  const [sceneLoad, setSceneLoad] = useState("");

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "")
      : "";
    const lowPower = /swiftshader|llvmpipe|software|angle \(google/i.test(rendererName);
    renderer.setPixelRatio(lowPower ? 0.8 : Math.min(window.devicePixelRatio, 1.25)); // 降内存防 WebView 被系统回收重载
    renderer.shadowMap.enabled = !lowPower;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    // WebGL 上下文丢失自动恢复，不整页刷新
    renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); });
    renderer.domElement.addEventListener("webglcontextrestored", () => { resize(); });
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (!lowPower) {
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    }
    scene.environmentIntensity = 0.32;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80); // 近平面收小，放大到脸前不裁切

    const room = buildRoom(scene, stateRef.current.members);
    if (lowPower) room.sun.castShadow = false;
    const rigs = new Map<string, Rig>();
    for (const member of stateRef.current.members) {
      const rig = buildRig(member);
      rigs.set(member.key, rig);
      scene.add(rig.root);
    }
    const chairman = buildChairman(scene);
    chairman.root.traverse((obj) => { obj.userData.memberKey = "chairman"; });
    for (const rig of rigs.values()) {
      rig.root.traverse((obj) => { obj.userData.memberKey = rig.key; });
    }
    const extras = buildExtras(scene);
    const fishCrew = buildFishCrew(scene);
    const bear = buildBear(scene);
    /* 场景切换：办公室环境物件（不含灯光/角色/董事长）整体显隐；
       度假等外接场景的 GLB 装进独立 group，按注册表懒加载一次后缓存。 */
    const rigRoots = new Set<THREE.Object3D>([...rigs.values()].map((r) => r.root));
    const officeObjects = scene.children.filter(
      (c) => !(c instanceof THREE.Light) && c !== chairman.root && !rigRoots.has(c),
    );
    const beachGroup = new THREE.Group();
    beachGroup.visible = false;
    scene.add(beachGroup);
    let beachState: "idle" | "loading" | "ready" | "error" = "idle";
    let activeScene: SceneDef = sceneById("office");
    let disposed = false;
    let loaded = 0;
    const bumpLoaded = () => { loaded += 1; if (!disposed) setLoadedCount(loaded); };
    for (const rig of rigs.values()) {
      const url = MODEL_URL[rig.key];
      if (url) loadModelInto(rig, url).then(bumpLoaded).catch(bumpLoaded);
    }
    bumpLoaded(); // 董事长为程序化蜡笔小新，无需加载模型
    let lastDispatchNonce = 0;
    let lastSummonNonce = 0;
    let lastBubbleNonce = 0;
    let lastZoomNonce = 0;
    let elapsed = 0;
    let nextPraiseAt = 34;

    /* 活动点占用表 */
    const claimed = new Map<string, string>();
    const claim = (rig: Rig, spot: Spot | null) => {
      for (const [id, key] of claimed) if (key === rig.key) claimed.delete(id);
      if (spot) claimed.set(spot.id, rig.key);
    };
    const freeSpots = (rig: Rig) =>
      activeScene.leisureSpots.filter((s) => !claimed.has(s.id) || claimed.get(s.id) === rig.key);

    let lastActivitiesJson = "";
    let chairmanLabel = "二楼办公室喝茶中";
    const publishActivities = () => {
      const record: Record<string, string> = { chairman: chairmanLabel };
      for (const rig of rigs.values()) record[rig.key] = rig.label;
      const json = JSON.stringify(record);
      if (json !== lastActivitiesJson) {
        lastActivitiesJson = json;
        activitiesRef.current(record);
      }
    };
    /* 气泡：短状态=深色小药丸，长台词=白底对话气泡（带尾巴）；
       对话气泡展示期内状态气泡先排队，到期再恢复，不抢话。 */
    const setBubble = (rig: Rig, text: string, force = false) => {
      if (!force && elapsed < rig.bubbleHoldUntil) {
        rig.pendingBubble = text;
        return;
      }
      if (rig.bubbleText === text && rig.bubble) return;
      rig.bubbleText = text;
      if (rig.bubble) {
        rig.root.remove(rig.bubble);
        (rig.bubble.material as THREE.SpriteMaterial).map?.dispose();
        (rig.bubble.material as THREE.SpriteMaterial).dispose();
        rig.bubble = null;
      }
      if (text) {
        rig.bubble = [...text].length >= 9
          ? speechBubbleSprite(text, rig.color)
          : pillSprite(text, {
            bg: "rgba(46,51,59,0.92)", fg: "#fffdf4", fontPx: 30, height: 0.22,
          });
        rig.bubble.position.y = 2.3;
        rig.root.add(rig.bubble);
      }
    };
    /** 对话台词气泡：展示几秒，期间不被状态气泡覆盖 */
    const sayBubble = (rig: Rig, text: string, seconds = 4.2) => {
      rig.bubbleHoldUntil = elapsed + seconds;
      rig.pendingBubble = rig.targetSpot?.bubble ?? "";
      setBubble(rig, text, true);
      rig.reactUntil = Math.max(rig.reactUntil, elapsed + Math.min(seconds, 2.6));
    };
    /* 董事长自主进化状态机：喝茶/雪茄/伸展/二楼踱步/下楼视察/回座，
       决策带精力值与历史权重、时长台词路线每次随机，不机械定时重复。 */
    interface ChairmanStop {
      x: number; z: number; y: number; heading: number; label: string;
      lines: string[]; dwell: [number, number]; faceKey?: string;
      activity?: "tea" | "cigar";
    }
    type ChairmanMode = "seated" | "standUp" | "stretch" | "walk" | "pause" | "sitDown";
    let chairmanMode: ChairmanMode = "seated";
    let chairmanActivity: "tea" | "cigar" = "tea";
    let chairmanStand = 0;
    let chairmanStandTarget = 0;
    let chairmanNextDecision = 12 + Math.random() * 7; // 开场不久就动起来，不死坐
    let chairmanModeUntil = 0;
    let chairmanPath: THREE.Vector3[] = [];
    let chairmanStops: ChairmanStop[] = [];
    let chairmanStop: ChairmanStop | null = null;
    let chairmanWalkPurpose: "stroll" | "inspect" | "return" | "beach" = "stroll";
    let chairmanEnergy = 0.55 + Math.random() * 0.35;
    let chairmanLastKind = "tea";
    let chairmanDecisions = 0;
    let chairmanLastInspectAt = -35;
    let chairmanLastCigarAt = -15;
    let chairmanBubbleUntil = 0;
    let chairmanPauseUntil = 0;
    let chairmanWalkPhase = 0;
    let chairmanStuckTimer = 0;
    let chairmanStuckCount = 0;
    let chairmanStuckAnchor = { x: CHAIRMAN_POS.x, z: CHAIRMAN_POS.z };
    let pendingChairmanLine: { text: string; at: number } | null = null;
    const chairmanGreetCooldown = new Map<string, number>();
    let lastChairmanGreetAt = -9;
    const setChairmanLabel = (label: string) => {
      if (chairmanLabel === label) return;
      chairmanLabel = label;
      publishActivities();
    };
    const clearChairmanBubble = () => {
      if (!chairman.bubble) return;
      chairman.root.remove(chairman.bubble);
      (chairman.bubble.material as THREE.SpriteMaterial).map?.dispose();
      (chairman.bubble.material as THREE.SpriteMaterial).dispose();
      chairman.bubble = null;
      chairmanBubbleUntil = 0;
    };
    const sayChairman = (text: string, seconds = 4.2) => {
      clearChairmanBubble();
      chairman.bubble = speechBubbleSprite(text, "#c9a355");
      chairman.bubble.position.y = 2.34 + chairmanStand * 0.22;
      chairman.root.add(chairman.bubble);
      chairmanBubbleUntil = elapsed + seconds;
    };
    const applyPoseClip = (rig: Rig, status: MemberStatus) => {
      const { clip, loop, timeScale } = poseClip(rig.targetPose, status);
      setClip(rig, clip, { loop, timeScale: timeScale * (reduced ? 0.7 : 1) });
    };

    /* 点击反馈：气泡 / 粒子 / 涟漪 / 轻音效 */
    const setPetBubble = (
      holder: { root: THREE.Group; bubble: THREE.Sprite | null; bubbleUntil: number },
      text: string, y: number, until: number,
    ) => {
      if (holder.bubble) {
        holder.root.remove(holder.bubble);
        (holder.bubble.material as THREE.SpriteMaterial).map?.dispose();
        (holder.bubble.material as THREE.SpriteMaterial).dispose();
      }
      holder.bubble = [...text].length >= 9
        ? speechBubbleSprite(text, "#7fb0dd")
        : pillSprite(text, {
          bg: "rgba(255,253,244,0.97)", fg: "#2e333b", fontPx: 30, height: 0.24,
        });
      holder.bubble.position.y = y;
      holder.root.add(holder.bubble);
      holder.bubbleUntil = until;
    };
    const clearPetBubble = (holder: { root: THREE.Group; bubble: THREE.Sprite | null }) => {
      if (!holder.bubble) return;
      holder.root.remove(holder.bubble);
      (holder.bubble.material as THREE.SpriteMaterial).map?.dispose();
      (holder.bubble.material as THREE.SpriteMaterial).dispose();
      holder.bubble = null;
    };
    interface Particle {
      mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number; spin: number;
    }
    const particles: Particle[] = [];
    const heartTex = canvasTexture(96, 96, (c) => {
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.moveTo(48, 84);
      c.bezierCurveTo(8, 52, 14, 14, 36, 14);
      c.bezierCurveTo(45, 14, 48, 22, 48, 28);
      c.bezierCurveTo(48, 22, 51, 14, 60, 14);
      c.bezierCurveTo(82, 14, 88, 52, 48, 84);
      c.fill();
    }).texture;
    const spawnBurst = (pos: THREE.Vector3, colors: string[], count = 14, hearts = false) => {
      if (reduced) count = Math.min(count, 5);
      for (let i = 0; i < count; i++) {
        const color = colors[i % colors.length]!;
        const mesh = hearts && i % 2 === 0
          ? new THREE.Mesh(
            new THREE.PlaneGeometry(0.17, 0.17),
            new THREE.MeshBasicMaterial({
              map: heartTex, color, transparent: true, depthWrite: false, side: THREE.DoubleSide,
            }),
          )
          : ball(0.035 + Math.random() * 0.03, new THREE.MeshBasicMaterial({ color, transparent: true }), 10, 8);
        mesh.position.copy(pos);
        mesh.renderOrder = 30;
        scene.add(mesh);
        const angle = Math.random() * Math.PI * 2;
        particles.push({
          mesh,
          vel: new THREE.Vector3(
            Math.cos(angle) * (0.35 + Math.random() * 0.75),
            1.15 + Math.random() * 0.95,
            Math.sin(angle) * (0.35 + Math.random() * 0.75),
          ),
          life: 0, maxLife: 0.85 + Math.random() * 0.5, spin: (Math.random() - 0.5) * 9,
        });
      }
    };
    interface Ripple { mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; life: number }
    const ripples: Ripple[] = [];
    const spawnRipple = (pos: THREE.Vector3, color: string) => {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.022, 8, 40),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }),
      );
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(pos.x, pos.y + 0.035, pos.z);
      mesh.renderOrder = 25;
      scene.add(mesh);
      ripples.push({ mesh, life: 0 });
    };
    let audioCtx: AudioContext | null = null;
    const playTone = (kind: TapTarget["kind"] | "door" | "floor") => {
      try {
        audioCtx ??= new AudioContext();
        if (audioCtx.state === "suspended") void audioCtx.resume();
        const t0 = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain).connect(audioCtx.destination);
        const [f0, f1, dur, type, vol] =
          kind === "fish" ? [620, 240, 0.16, "sine", 0.05]
          : kind === "bear" ? [150, 82, 0.28, "sawtooth", 0.035]
          : kind === "chairman" ? [880, 1320, 0.18, "sine", 0.04]
          : kind === "door" ? [320, 210, 0.12, "triangle", 0.04]
          : kind === "floor" ? [440, 330, 0.1, "sine", 0.03]
          : [540, 760, 0.13, "sine", 0.045];
        osc.type = type as OscillatorType;
        osc.frequency.setValueAtTime(f0 as number, t0);
        osc.frequency.exponentialRampToValueAtTime(f1 as number, t0 + (dur as number));
        gain.gain.setValueAtTime(vol as number, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur as number));
        osc.start(t0);
        osc.stop(t0 + (dur as number) + 0.02);
      } catch {
        // 音效失败不影响点击
      }
    };

    const goTo = (rig: Rig, spot: Spot, category: Rig["category"], instant = false) => {
      claim(rig, category === "leisure" || category === "rest" ? spot : null);
      rig.category = category;
      rig.stuckTimer = 0; rig.stuckCount = 0;
      rig.stuckAnchor = { x: rig.root.position.x, z: rig.root.position.z };
      rig.targetSpot = spot;
      rig.targetPose = spot.pose;
      rig.finalHeading = spot.heading;
      if (instant) {
        rig.root.position.set(spot.x, spot.y ?? 0, spot.z);
        rig.root.rotation.y = spot.heading;
        rig.path = [];
        rig.phaseState = "acting";
        rig.actTimer = 10 + Math.random() * 14;
        rig.label = spot.label;
        setBubble(rig, spot.bubble);
        applyPoseClip(rig, "working");
      } else {
        rig.path = buildPath(rig.root.position.clone(), spot, activeScene.id !== "office",
          spot.id.startsWith("social-") || spot.id.startsWith("guide-"));
        rig.phaseState = "walking";
        rig.label = category === "desk" ? "去工位路上"
          : category === "summon" ? ((spot.y ?? 0) > 1 ? "上楼见董事长路上" : "去董事长面前路上")
          : category === "guide" ? "去董事长指的地方"
          : `${spot.walkLabel}路上`;
        setBubble(rig, category === "desk" ? "💼 收到任务"
          : category === "summon" ? "🫡 马上到！"
          : category === "guide" ? "👉 这就过去" : "🚶 散步");
        setClip(rig, "Walk", { loop: true, timeScale: category === "leisure" ? 0.95 : category === "summon" ? 1.75 : category === "guide" ? 1.5 : 1.35 });
      }
      publishActivities();
    };
    const deskSpot = (rig: Rig, status: MemberStatus): Spot => ({
      id: `desk-${rig.key}`, x: activeScene.deskX[rig.key] ?? 0, z: activeScene.deskZ, heading: 0,
      pose: "desk",
      label: status === "thinking" ? `${activeScene.workLabel}思考中` : `${activeScene.workLabel}工作中`,
      bubble: status === "thinking" ? "💭 思考" : "💻 工作中",
      walkLabel: "去工位", weight: 1,
    });
    const chooseLeisure = (rig: Rig, instant = false) => {
      const spots = freeSpots(rig);
      const wanderWeight = 2.2;
      const total = spots.reduce((sum, s) => sum + s.weight, 0) + wanderWeight;
      let roll = Math.random() * total;
      for (const spot of spots) {
        roll -= spot.weight;
        if (roll <= 0) { goTo(rig, spot, "leisure", instant); return; }
      }
      claim(rig, null);
      rig.category = "leisure";
      rig.targetSpot = null;
      rig.targetPose = "stand";
      rig.wanderLeft = 2 + Math.floor(Math.random() * 2);
      const [wx, wz] = activeScene.wanderPoints[Math.floor(Math.random() * activeScene.wanderPoints.length)]!;
      if (instant) {
        rig.root.position.set(wx, 0, wz);
        rig.root.rotation.y = Math.random() * Math.PI * 2;
        rig.phaseState = "acting";
        rig.actTimer = 3 + Math.random() * 3;
        rig.label = "散步中";
        setBubble(rig, "🚶 散步");
        applyPoseClip(rig, "idle");
      } else {
        rig.path = buildPath(rig.root.position.clone(), { x: wx, z: wz }, activeScene.id !== "office", true);
        rig.phaseState = "walking";
        rig.label = "散步中";
        setBubble(rig, "🚶 散步");
        setClip(rig, "Walk", { loop: true, timeScale: 0.95 });
      }
      publishActivities();
    };

    /* ---------------- 自主进化：真实见面互动 ----------------
       走近先停下、转身面向对方、打招呼（挥手/点头/恭敬行礼按身份），
       迎面相遇侧身让路、同向保持距离，绝不穿人盖过去。
       同一对人 50 秒冷却防刷屏；忙碌干活的人只简短点头不打断。 */
    interface GreetLine { rig: Rig; text: string; at: number; done: boolean }
    interface ActiveGreet { parts: Rig[]; until: number; lines: GreetLine[] }
    const activeGreets: ActiveGreet[] = [];
    const pairCooldown = new Map<string, number>();
    const pairKeyOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const faceHeading = (from: Rig, toPos: THREE.Vector3) =>
      Math.atan2(toPos.x - from.root.position.x, toPos.z - from.root.position.z);
    const restoreAfterGreet = (rig: Rig) => {
      rig.greetUntil = 0;
      rig.bubbleLift = 0.36;
      const status = stateRef.current.members.find((m) => m.key === rig.key)?.status ?? "idle";
      // 招呼结束恢复真实活动文案，不留「打招呼中」假状态
      rig.label = rig.phaseState === "walking"
        ? rig.category === "desk" ? "去工位路上"
          : rig.category === "summon" ? "去董事长面前路上"
          : rig.category === "guide" ? "去董事长指的地方"
          : rig.targetSpot ? `${rig.targetSpot.walkLabel}路上` : "散步中"
        : rig.targetSpot?.label ?? rig.label;
      if (rig.phaseState === "walking") {
        setClip(rig, "Walk", { loop: true, timeScale: rig.category === "leisure" ? 0.95 : 1.35 });
        setBubble(rig, rig.category === "desk" ? "💼 收到任务"
          : rig.category === "summon" ? "🫡 马上到！" : "🚶 散步");
      } else {
        applyPoseClip(rig, status);
        if (rig.targetSpot) {
          rig.finalHeading = rig.targetSpot.heading;
          setBubble(rig, rig.targetSpot.bubble);
        }
      }
      publishActivities();
    };
    const startGreet = (
      parts: Rig[], lines: { rig: Rig; text: string; delay: number }[],
      duration: number, now: number,
    ) => {
      const greet: ActiveGreet = {
        parts, until: now + duration,
        lines: lines.map((l) => ({ rig: l.rig, text: l.text, at: now + l.delay, done: false })),
      };
      parts.forEach((rig, i) => {
        rig.greetUntil = greet.until;
        if (parts.length > 1) {
          const other = parts.find((x) => x !== rig);
          if (other && rig.category === "leisure") rig.label = `和 ${other.name} 打招呼中`;
        }
        rig.bubbleLift = 0.36 + i * 0.32;
        const other = parts.find((p) => p !== rig);
        if (other) rig.greetHeading = faceHeading(rig, other.root.position);
        else rig.greetHeading = rig.root.rotation.y;
        if (!rig.seated || rig.phaseState === "walking") {
          setClip(rig, i === 0 ? "Wave" : "Talk", { loop: true, timeScale: 0.95 });
        }
      });
      activeGreets.push(greet);
      publishActivities();
    };
    const GREET_PAIRS: [string, string][] = [
      ["👋 嗨，{b}！", "👋 嗨！忙啥呢？"],
      ["☕ 咖啡续上了？", "续上了，干劲拉满"],
      ["✨ 状态不错啊", "你也是，一起加油"],
      ["📋 刚复盘完", "👍 辛苦了"],
      ["🚶 活动活动筋骨", "久坐伤身，同意"],
      ["👋 路过打个招呼", "👋 好嘞，回头聊"],
    ];
    const greetLinesFor = (a: Rig, b: Rig): { rig: Rig; text: string; delay: number }[] => {
      if (a.key === "muse") {
        return [
          { rig: a, text: `👋 ${b.name}，进度咋样？`, delay: 0 },
          { rig: b, text: "🫡 一切正常", delay: 1.15 },
        ];
      }
      if (b.key === "muse") {
        return [
          { rig: a, text: "🫡 总经理好", delay: 0 },
          { rig: b, text: `👋 ${a.name}，辛苦了`, delay: 1.15 },
        ];
      }
      const pair = GREET_PAIRS[Math.floor(Math.random() * GREET_PAIRS.length)]!;
      return [
        { rig: a, text: pair[0].replace("{b}", b.name), delay: 0 },
        { rig: b, text: pair[1], delay: 1.15 },
      ];
    };
    /* 主动串门：闲时走过去找同事碰头（递咖啡/请教/庆祝），到了再真实招呼 */
    interface PendingSocial { aKey: string; bKey: string; kind: number; expires: number }
    let pendingSocial: PendingSocial | null = null;
    let nextSocialAt = 9;
    let nextSelfCheckAt = 17;
    const SOCIAL_KINDS: { label: string; lines: (a: Rig, b: Rig) => { rig: Rig; text: string; delay: number }[] }[] = [
      {
        label: "递咖啡",
        lines: (a, b) => [
          { rig: a, text: `☕ ${b.name}，给你带了咖啡`, delay: 0 },
          { rig: b, text: "谢谢！正需要", delay: 1.3 },
          { rig: a, text: "✨ 继续加油", delay: 2.6 },
        ],
      },
      {
        label: "请教问题",
        lines: (a, b) => [
          { rig: a, text: `🙋 ${b.name}，请教个问题`, delay: 0 },
          { rig: b, text: "说，我听着呢", delay: 1.3 },
          { rig: a, text: "👍 懂了，谢啦", delay: 2.8 },
        ],
      },
      {
        label: "庆祝一下",
        lines: (a, b) => [
          { rig: a, text: "🎉 刚搞定一单！", delay: 0 },
          { rig: b, text: "🎉 太强了！", delay: 1.2 },
          { rig: a, text: "✨ 一起进化", delay: 2.5 },
        ],
      },
      {
        label: "对齐进度",
        lines: (a, b) => [
          { rig: a, text: `📋 ${b.name}，对齐下进度`, delay: 0 },
          { rig: b, text: "好，我这边顺利", delay: 1.3 },
          { rig: a, text: "👌 那就稳了", delay: 2.6 },
        ],
      },
    ];
    /* 见到董事长主动打招呼：每人台词带性格，董事长回一句；
       忙真实派单的简短招呼不打断，闲逛的停下转身挥手/行礼。 */
    const CHAIRMAN_GREET_LINES: Record<string, string[]> = {
      muse: [
        "🫡 董事长好！全员状态我盯着呢，请检阅！",
        "🫡 董事长亲临！我汇报：一切按计划推进。",
        "✨ 董事长今天墨镜更帅了！有指令我立刻安排。",
        "🫡 董事长好，需要我陪您巡视一圈吗？",
      ],
      xiaohong: [
        "⚡ 董事长好！我手快，您指哪我打哪！",
        "🫡 董事长！Mac 四大金刚我刚巡检完，全绿！",
        "👋 董事长好！要查状态吗？十秒给您结果！",
        "😎 董事长这气场，我开机速度都变快了！",
      ],
      xiaohei: [
        "🫡 董事长好。复杂问题交给我，稳稳拿下。",
        "👋 董事长亲临，我把根因都挖透了，请检阅。",
        "🫡 董事长好，不急不躁，一次搞定不返工。",
        "✨ 董事长好，我这边深度排查中，进展顺利。",
      ],
      codex: [
        "💻 董事长好！代码我写，测试我跑，您放心。",
        "🫡 董事长！仓库刚整理完，请检阅成果。",
        "👋 董事长好，要改哪儿？指个目录我立刻动手。",
        "😎 董事长帅气逼人，我写代码都有灵感了！",
      ],
      minis: [
        "📱 董事长好！手机端主控在线，随时听令！",
        "🫡 董事长！心跳正常，我在 iPhone 上盯着呢。",
        "👋 董事长好，出门在外有事随时喊我！",
        "✨ 董事长亲临，我信号都满格了！",
      ],
    };
    const CHAIRMAN_BUSY_LINES: Record<string, string[]> = {
      muse: ["🫡 董事长好！我正调度派单，马上汇报。"],
      xiaohong: ["⚡ 董事长好！手头活马上完！"],
      xiaohei: ["🫡 董事长好，深挖中，不敢停。"],
      codex: ["💻 董事长好，代码编译中，马上好！"],
      minis: ["📱 董事长好，主控处理中！"],
    };
    const CHAIRMAN_REPLIES = [
      "👍 嗯，干得不错，继续保持。",
      "😎 好，精神面貌不错。",
      "👌 辛苦了，有事直接说。",
      "✨ 不错，这状态我喜欢。",
      "🫡 嗯，我就是下来看看你们。",
      "👍 好好干，年底有惊喜。",
    ];
    const FISH_CHAIRMAN_LINES: Record<string, string[]> = {
      "fish-beige": ["……董事长好。（慢半拍但真心）", "🫡 董事长，我守门呢。"],
      "fish-yellow": ["🎉 董事长来啦！Happy EveryDay！", "✨ 董事长好帅！气氛组尖叫！"],
      "fish-orange": ["🫡 队长阿橙报到！鱼鱼小队全员敬礼！", "👋 董事长，迎宾角一切正常！"],
      "fish-blue": ["👀 董事长好，谁摸鱼我都看见了。", "🫡 董事长，观察员汇报：全员认真。"],
      "fish-brown": ["🍵 董事长喝茶吗？我这杯刚泡好！", "👋 董事长，茶水间随时为您服务！"],
    };
    const BEAR_CHAIRMAN_LINES = [
      "🐻 董事长好！熊哥敬礼，办公室绝对安全！",
      "🫡 董事长亲临，我护驾！谁敢捣乱？",
      "😎 董事长墨镜比我帅，我认输。",
    ];
    const pickLine = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)]!;
    const queueChairmanReply = (now: number, lines: string[] = CHAIRMAN_REPLIES) => {
      if (pendingChairmanLine || now < chairmanBubbleUntil) return;
      if (Math.random() < 0.22) return; // 不是每次都回，更自然
      pendingChairmanLine = { text: pickLine(lines), at: now + 1.25 };
    };
    const updateEncounters = (now: number) => {
      const rigList = [...rigs.values()];
      // 进行中的招呼：到点说话 / 结束恢复 / 状态被派活打断则立刻散场
      for (let i = activeGreets.length - 1; i >= 0; i--) {
        const greet = activeGreets[i]!;
        const interrupted = greet.parts.some((rig) =>
          rig.category === "desk" || rig.category === "rest" || rig.category === "summon");
        for (const line of greet.lines) {
          if (!line.done && now >= line.at && !interrupted) {
            line.done = true;
            setBubble(line.rig, line.text);
          }
        }
        if (interrupted || now >= greet.until) {
          for (const rig of greet.parts) {
            if (rig.greetUntil <= greet.until) restoreAfterGreet(rig);
          }
          activeGreets.splice(i, 1);
        }
      }
      // 董事长回话（排队延迟一拍，像真人接话）
      if (pendingChairmanLine && now >= pendingChairmanLine.at) {
        if (now >= chairmanBubbleUntil && now >= chairman.pointUntil) {
          sayChairman(pendingChairmanLine.text, 3.6);
        }
        pendingChairmanLine = null;
      }
      /* 见到董事长：全员主动打招呼（错峰触发，气泡不叠成一团） */
      if (now - lastChairmanGreetAt > 1.15) {
        const nearChairman = rigList
          .filter((rig) => now >= rig.greetUntil
            && Math.abs(rig.root.position.y - chairman.root.position.y) < 0.6
            && now >= (chairmanGreetCooldown.get(rig.key) ?? 0))
          .map((rig) => ({
            rig,
            dist: Math.hypot(
              rig.root.position.x - chairman.root.position.x,
              rig.root.position.z - chairman.root.position.z),
          }))
          .filter((entry) => entry.dist < 2.35)
          .sort((a, b) => a.dist - b.dist);
        const entry = nearChairman[0];
        if (entry) {
          const rig = entry.rig;
          chairmanGreetCooldown.set(rig.key, now + 55 + Math.random() * 30);
          lastChairmanGreetAt = now;
          const status = stateRef.current.members.find((m) => m.key === rig.key)?.status ?? "idle";
          if (status === "working" || status === "thinking" || rig.category === "desk") {
            // 忙真实派单：简短招呼，绝不打断干活
            sayBubble(rig, pickLine(CHAIRMAN_BUSY_LINES[rig.key] ?? ["🫡 董事长好！"]), 3.4);
            rig.reactUntil = Math.max(rig.reactUntil, now + 1.6);
          } else if (status === "rest" || rig.category === "rest") {
            sayBubble(rig, "💤 董事长好…我眯一会儿就起来。", 3.4);
          } else if (rig.targetPose === "treadmill" && rig.phaseState === "acting") {
            sayBubble(rig, `🏃 董事长好！我运动完马上汇报！`, 3.6);
            rig.reactUntil = Math.max(rig.reactUntil, now + 1.6);
          } else {
            startGreet([rig], [], 2.7, now);
            rig.greetHeading = faceHeading(rig, chairman.root.position);
            rig.label = "向董事长打招呼中";
            if (!rig.seated && rig.key === "muse") {
              setClip(rig, "Talk", { loop: true, timeScale: 0.95 }); // 总经理恭敬汇报姿态
            }
            sayBubble(rig, pickLine(CHAIRMAN_GREET_LINES[rig.key] ?? ["🫡 董事长好！"]), 4.4);
            publishActivities();
          }
          queueChairmanReply(now);
        } else if (activeScene.id === "office" && chairman.root.position.y < 0.6) {
          // 鱼鱼小队见董事长：逐个错峰招呼，不一窝蜂刷屏
          const fish = fishCrew.find((f) =>
            now >= (chairmanGreetCooldown.get(f.spec.key) ?? 0)
            && Math.hypot(f.root.position.x - chairman.root.position.x,
              f.root.position.z - chairman.root.position.z) < 2.7);
          if (fish) {
            chairmanGreetCooldown.set(fish.spec.key, now + 75 + Math.random() * 30);
            lastChairmanGreetAt = now;
            fish.reactUntil = now + 1.1;
            setPetBubble(fish,
              pickLine(FISH_CHAIRMAN_LINES[fish.spec.key] ?? ["👋 董事长好！"]),
              fish.spec.height + 0.85, now + 3.6);
            queueChairmanReply(now, ["👋 鱼鱼小队，精神不错。", "😎 嗯，迎宾工作做得好。", "👍 好，继续 Happy EveryDay。"]);
          } else if (now >= (chairmanGreetCooldown.get(BEAR_INFO.key) ?? 0)
            && Math.hypot(bear.root.position.x - chairman.root.position.x,
              bear.root.position.z - chairman.root.position.z) < 2.3) {
            chairmanGreetCooldown.set(BEAR_INFO.key, now + 70 + Math.random() * 30);
            lastChairmanGreetAt = now;
            bear.state = "pause";
            bear.timer = Math.max(bear.timer, 2.6);
            bear.saluteUntil = now + 2;
            bear.root.rotation.y = Math.atan2(
              chairman.root.position.x - bear.root.position.x,
              chairman.root.position.z - bear.root.position.z);
            setPetBubble(bear, pickLine(BEAR_CHAIRMAN_LINES), 2.85, now + 3.8);
            queueChairmanReply(now, ["🐻 熊哥，辛苦了，继续巡逻。", "👍 安全交给你，我放心。", "😎 墨镜不错，继续保持。"]);
          }
        }
      }
      // 成员相遇：走近自动停下招呼
      if (activeGreets.length < 2) {
        outer: for (let i = 0; i < rigList.length; i++) {
          for (let j = i + 1; j < rigList.length; j++) {
            const a = rigList[i]!;
            const b = rigList[j]!;
            if (a.category !== "leisure" || b.category !== "leisure") continue;
            if (now < a.greetUntil || now < b.greetUntil) continue;
            if (a.targetPose === "treadmill" || b.targetPose === "treadmill") continue;
            if (Math.abs(a.root.position.y - b.root.position.y) > 0.4) continue;
            const dist = Math.hypot(
              a.root.position.x - b.root.position.x,
              a.root.position.z - b.root.position.z,
            );
            if (dist < 0.7 || dist > 1.55) continue;
            const bothActing = a.phaseState === "acting" && b.phaseState === "acting";
            if (bothActing && (a.seated || b.seated)) continue;
            const key = pairKeyOf(a.key, b.key);
            if (now < (pairCooldown.get(key) ?? 0)) continue;
            pairCooldown.set(key, now + 50);
            const first = a.phaseState === "walking" ? a : b;
            const second = first === a ? b : a;
            startGreet([first, second], greetLinesFor(first, second), 2.6, now);
            break outer;
          }
        }
      }
      // 串门调度
      if (pendingSocial) {
        const a = rigs.get(pendingSocial.aKey);
        const b = rigs.get(pendingSocial.bKey);
        if (!a || !b || now > pendingSocial.expires
          || a.category !== "leisure" || b.category !== "leisure") {
          pendingSocial = null;
        } else if (a.phaseState === "acting" && now >= a.greetUntil && now >= b.greetUntil) {
          const dist = Math.hypot(
            a.root.position.x - b.root.position.x,
            a.root.position.z - b.root.position.z,
          );
          if (dist < 1.7) {
            const kind = SOCIAL_KINDS[pendingSocial.kind]!;
            pairCooldown.set(pairKeyOf(a.key, b.key), now + 50);
            startGreet([a, b], kind.lines(a, b), 4.2, now);
            spawnBurst(
              a.root.position.clone().add(new THREE.Vector3(0, 1.6, 0)),
              [a.color, b.color, "#f0cf82"], 10, true,
            );
            pendingSocial = null;
          } else {
            // 对方挪窝了，这趟作罢，自己找个地方待着
            pendingSocial = null;
            chooseLeisure(a);
          }
        }
      } else if (now >= nextSocialAt && activeGreets.length < 2) {
        nextSocialAt = now + 15 + Math.random() * 9;
        const idle = rigList.filter((r) =>
          r.category === "leisure" && now >= r.greetUntil
          && r.targetPose !== "treadmill" && r.root.position.y < 0.4);
        const hosts = idle.filter((r) =>
          r.phaseState === "acting" && r.targetPose !== "stretch"
          && !rigList.some((o) => o !== r && o.label.startsWith(`去和 ${r.name}`)));
        if (idle.length >= 2 && hosts.length >= 1) {
          const b = hosts[Math.floor(Math.random() * hosts.length)]!;
          const guests = idle.filter((r) => r !== b
            && Math.hypot(r.root.position.x - b.root.position.x,
              r.root.position.z - b.root.position.z) > 2.1);
          if (guests.length > 0) {
            const a = guests[Math.floor(Math.random() * guests.length)]!;
            const kind = Math.floor(Math.random() * SOCIAL_KINDS.length);
            const dx = a.root.position.x - b.root.position.x;
            const dz = a.root.position.z - b.root.position.z;
            const len = Math.hypot(dx, dz) || 1;
            const spot: Spot = {
              id: `social-${a.key}`,
              x: clamp(b.root.position.x + (dx / len) * 0.95, -activeScene.bounds.x, activeScene.bounds.x),
              z: clamp(b.root.position.z + (dz / len) * 0.95, activeScene.bounds.zMin, activeScene.bounds.zMax),
              heading: Math.atan2(-dx, -dz), pose: "talk",
              label: `去和 ${b.name} ${SOCIAL_KINDS[kind]!.label}`,
              bubble: "🚶 串门去", walkLabel: "串门", weight: 1,
            };
            pendingSocial = { aKey: a.key, bKey: b.key, kind, expires: now + 26 };
            goTo(a, spot, "leisure");
            a.label = spot.label;
            publishActivities();
          }
        }
      }
      // 全员自检轮转：整理仪容、确认状态（自主进化，细节自己修）
      if (now >= nextSelfCheckAt) {
        nextSelfCheckAt = now + 38 + Math.random() * 16;
        const candidate = rigList.find((r) =>
          r.category === "leisure" && r.phaseState === "acting" && !r.seated
          && now >= r.greetUntil && r.targetPose !== "treadmill" && r.targetPose !== "stretch");
        if (candidate) {
          const idleLines = ["✨ 自检完成，状态拉满", "🙆 伸个懒腰，舒服", "🪟 看看窗外，放松一下", "☕ 等会儿去接杯咖啡"];
          startGreet([candidate],
            [{ rig: candidate, text: idleLines[Math.floor(Math.random() * idleLines.length)]!, delay: 0 }], 2.2, now);
        }
      }
      if (activeScene.id !== "office") return;
      // 鱼鱼迎宾：有人走近主动招呼；闲逛的成员停下回礼，忙碌的只点头气泡
      for (const rig of rigList) {
        if (rig.root.position.y > 0.4 || now < rig.greetUntil) continue;
        for (const fish of fishCrew) {
          if (now < fish.nextGreetAt) continue;
          const dist = Math.hypot(
            rig.root.position.x - fish.root.position.x,
            rig.root.position.z - fish.root.position.z,
          );
          if (dist > 1.9) continue;
          const key = pairKeyOf(rig.key, fish.spec.key);
          if (now < (pairCooldown.get(key) ?? 0)) continue;
          pairCooldown.set(key, now + 60);
          fish.nextGreetAt = now + 7;
          fish.reactUntil = now + 0.9;
          setPetBubble(fish, `👋 ${rig.name}好！`, fish.spec.height + 0.68, now + 2.6);
          if (rig.category === "leisure" && rig.phaseState === "walking") {
            startGreet([rig],
              [{ rig, text: `👋 ${fish.spec.name}好`, delay: 0.5 }], 1.9, now);
            rig.greetHeading = faceHeading(rig, fish.root.position);
          } else if (rig.category === "desk") {
            setBubble(rig, "👋");
            rig.reactUntil = now + 1.6;
          }
          break;
        }
      }
      // 熊哥巡逻见人：停下、侧身让路、敬礼；成员回个招呼
      for (const rig of rigList) {
        if (rig.root.position.y > 0.4) continue;
        const dist = Math.hypot(
          rig.root.position.x - bear.root.position.x,
          rig.root.position.z - bear.root.position.z,
        );
        if (dist > 1.55) continue;
        const key = pairKeyOf(rig.key, BEAR_INFO.key);
        if (now < (pairCooldown.get(key) ?? 0)) continue;
        pairCooldown.set(key, now + 45);
        bear.state = "pause";
        bear.timer = Math.max(bear.timer, 2.4);
        bear.saluteUntil = now + 1.8;
        // 侧身让开半步，不挡路
        const awayX = bear.root.position.x - rig.root.position.x;
        const awayZ = bear.root.position.z - rig.root.position.z;
        const len = Math.hypot(awayX, awayZ) || 1;
        const sideStep = {
          x: clamp(bear.root.position.x + (awayX / len) * 0.55, -5.2, 5.95),
          z: clamp(bear.root.position.z + (awayZ / len) * 0.55, -1.5, 4.05),
        };
        if (!segmentBlocked(bear.root.position, sideStep, OFFICE_OBSTACLES_F1, 0.3)) {
          bear.target.set(sideStep.x, 0, sideStep.z);
          bear.path = [];
        }
        bear.root.rotation.y = Math.atan2(-awayX, -awayZ);
        setPetBubble(bear, "🐻 您先请", 2.72, now + 2.4);
        if (rig.category === "leisure" && rig.phaseState === "walking" && now >= rig.greetUntil) {
          startGreet([rig], [{ rig, text: "👋 熊哥，辛苦了", delay: 0.4 }], 1.9, now);
          rig.greetHeading = faceHeading(rig, bear.root.position);
        }
        break;
      }
    };

    // 初始落位
    for (const member of stateRef.current.members) {
      const rig = rigs.get(member.key)!;
      if (member.status === "working" || member.status === "thinking") {
        goTo(rig, deskSpot(rig, member.status), "desk", true);
        applyPoseClip(rig, member.status);
      } else if (member.status === "rest") {
        goTo(rig, activeScene.restSpot, "rest", true);
      } else {
        const preferred = INITIAL_SPOT[member.key];
        const spot = activeScene.leisureSpots.find((s) => s.id === preferred && !claimed.has(s.id));
        if (spot) {
          goTo(rig, spot, "leisure", true);
        } else if (preferred === "wander") {
          rig.root.position.set(-0.6, 0, 0.9);
          rig.category = "leisure";
          rig.targetPose = "stand";
          rig.wanderLeft = 3;
          rig.path = buildPath(rig.root.position.clone(), { x: 1.9, z: 1.9 }, false, true);
          rig.phaseState = "walking";
          rig.label = "散步中";
          setBubble(rig, "🚶 散步");
        } else {
          chooseLeisure(rig, true);
        }
      }
    }
    publishActivities();

    /* 熊哥去某处：先 A* 绕开家具算路径，再沿路径巡逻，不穿桌椅绿植 */
    const setBearTarget = (x: number, z: number) => {
      bear.target.set(x, 0, z);
      bear.path = findPath(bear.root.position, { x, z },
        OFFICE_OBSTACLES_F1, F1_BOUNDS, 0.3, { snapTarget: true });
      const last = bear.path[bear.path.length - 1];
      if (last) bear.target.set(last.x, 0, last.z);
      bear.state = "walk";
    };

    /* 点任意成员：上楼/到董事长面前等指令（多人同召按序号排开不重叠） */
    const summonMember = (key: string) => {
      const rig = rigs.get(key);
      if (!rig) return;
      const idx = [...rigs.keys()].indexOf(key);
      const base = activeScene.museSpot;
      /* 董事长在一楼视察时，成员直接到董事长面前听令，不必上楼扑空；
         董事长在二楼时照旧上楼排开等指令。 */
      const chairmanDownstairs = activeScene.id === "office"
        && chairman.root.position.y < 0.6;
      const spot: Spot = chairmanDownstairs
        ? {
          ...base, id: `summon-${key}`,
          x: clamp(chairman.root.position.x + (idx - 2) * 0.55,
            -activeScene.bounds.x, activeScene.bounds.x),
          z: clamp(chairman.root.position.z + 1.05,
            activeScene.bounds.zMin, activeScene.bounds.zMax),
          y: 0,
          heading: Math.PI,
          label: "董事长面前等指令",
        }
        : { ...base, id: `summon-${key}`, x: base.x + (idx - 2) * 0.55 };
      const alreadyThere = rig.category === "summon" && rig.phaseState === "acting";
      if (alreadyThere) {
        setBubble(rig, "🫡 董事长，请下指令");
        rig.actTimer = Math.max(rig.actTimer, 120);
        return;
      }
      goTo(rig, spot, "summon");
      rig.actTimer = 150;
    };

    /* 点地面引导标记：光圈 + 下跳箭头 + 「已到达」牌（参考别人家的点地引导） */
    const guideMarker = new THREE.Group();
    const guideRingMat = new THREE.MeshBasicMaterial({ color: "#007aff", transparent: true, opacity: 0.95, depthTest: false });
    const guideRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 44), guideRingMat);
    guideRing.rotation.x = Math.PI / 2;
    guideRing.position.y = 0.04;
    const guideDiscMat = new THREE.MeshBasicMaterial({ color: "#007aff", transparent: true, opacity: 0.22, depthWrite: false, depthTest: false });
    const guideDisc = new THREE.Mesh(new THREE.CircleGeometry(0.44, 36), guideDiscMat);
    guideDisc.rotation.x = -Math.PI / 2;
    guideDisc.position.y = 0.03;
    const guideArrowMat = new THREE.MeshBasicMaterial({ color: "#007aff", depthTest: false });
    const guideArrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.52, 20), guideArrowMat);
    guideArrow.rotation.x = Math.PI;
    guideArrow.position.y = 1.0;
    const guideArrived = pillSprite("✓ 已到达", {
      bg: "rgba(46,51,59,0.94)", fg: "#ffffff", fontPx: 38, height: 0.4,
    });
    guideArrived.position.y = 0.72;
    guideArrived.visible = false;
    guideMarker.add(guideRing, guideDisc, guideArrow, guideArrived);
    guideMarker.traverse((obj) => { obj.renderOrder = 26; });
    guideMarker.visible = false;
    scene.add(guideMarker);
    let guideKey: string | null = null;
    let guideHideAt = 0;
    let guideArriveCooldownUntil = 0;

    /** 点空白地面：当前选中成员寻路绕障走过去（连续点地改向） */
    const guideWalk = (point: THREE.Vector3, floorY: number) => {
      const key = stateRef.current.selectedKey;
      const rig = rigs.get(key);
      if (!rig) return;
      const status = stateRef.current.members.find((m) => m.key === key)?.status ?? "idle";
      if (status === "working" || status === "thinking") {
        sayBubble(rig, "董事长，我手头有活，干完马上过去。");
        guideRef.current(`${rig.name} 正忙着真实派单，干完再引导走动`);
        return;
      }
      const spot: Spot = {
        id: `guide-${key}`,
        x: point.x, z: point.z, y: floorY,
        heading: Math.atan2(camera.position.x - point.x, camera.position.z - point.z),
        pose: "talk",
        label: "已到达指定位置",
        bubble: "✓ 已到达，董事长！",
        walkLabel: "去指定位置", weight: 1,
      };
      goTo(rig, spot, "guide");
      // 标记落在寻路实际落点（点中家具/封闭处贴到最近可达点，绝不穿墙）
      const last = rig.path[rig.path.length - 1];
      const dest = last ?? new THREE.Vector3(point.x, floorY, point.z);
      if (rig.targetSpot) {
        rig.targetSpot.x = dest.x;
        rig.targetSpot.z = dest.z;
        rig.targetSpot.y = dest.y;
      }
      if (Math.hypot(dest.x - point.x, dest.z - point.z) > 0.55) {
        sayBubble(rig, "董事长，那里进不去，我走到最近能到的位置。", 4.2);
        guideRef.current(`${rig.name}：指定位置不可达，已改走最近可达点（走门口/楼梯，不穿墙）`);
      }
      guideMarker.position.set(dest.x, dest.y, dest.z);
      guideRingMat.color.set(rig.color);
      guideDiscMat.color.set(rig.color);
      guideArrowMat.color.set(rig.color);
      guideArrow.visible = true;
      guideArrived.visible = false;
      guideMarker.visible = true;
      guideKey = key;
      guideHideAt = 0;
      playTone("floor");
      spawnRipple(new THREE.Vector3(dest.x, dest.y, dest.z), rig.color);
    };

    /* ---------------- 董事长自主行程：起身/踱步/视察/回座 ---------------- */
    const CHAIRMAN_FRONT = { x: -2.45, z: -3.16, y: FLOOR2_Y };
    let chairmanPendingStops: ChairmanStop[] = [];
    let chairmanPendingPurpose: "stroll" | "inspect" | "return" | "beach" = "stroll";
    let chairmanStretchFirst = false;
    let chairmanTransitionFrom = new THREE.Vector3();
    let chairmanTransitionTo = new THREE.Vector3();
    let chairmanTransitionStart = 0;
    const shuffled = <T,>(items: T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      }
      return copy;
    };
    const weightedPick = <T extends string>(options: { kind: T; weight: number }[]): T => {
      const total = options.reduce((sum, o) => sum + Math.max(0.01, o.weight), 0);
      let roll = Math.random() * total;
      for (const option of options) {
        roll -= Math.max(0.01, option.weight);
        if (roll <= 0) return option.kind;
      }
      return options[options.length - 1]!.kind;
    };
    const chairmanWalkLabel = () =>
      chairmanWalkPurpose === "inspect" ? "下楼视察工作中"
      : chairmanWalkPurpose === "return" ? "回二楼办公室路上"
      : chairmanWalkPurpose === "beach" ? "沙滩散步巡视中"
      : "二楼踱步巡视中";
    const beginChairmanStop = (now: number) => {
      const stop = chairmanStops.shift();
      if (!stop) {
        if (chairmanWalkPurpose === "return") {
          chairmanMode = "sitDown";
          chairmanStandTarget = 0;
          chairmanTransitionFrom.copy(chairman.root.position);
          chairmanTransitionTo.set(CHAIRMAN_POS.x, CHAIRMAN_POS.y, CHAIRMAN_POS.z);
          chairmanTransitionStart = now;
          chairmanModeUntil = now + 1.35;
          setChairmanLabel("回老板椅坐下中");
        } else if (activeScene.id !== "office") {
          chairmanMode = "seated";
          chairmanActivity = Math.random() < 0.45 ? "cigar" : "tea";
          chairmanLastKind = chairmanActivity;
          if (chairmanActivity === "cigar") chairmanLastCigarAt = now;
          setChairmanLabel(chairmanActivity === "cigar" ? "沙滩抽雪茄看海中" : "沙滩喝茶看海中");
          chairmanNextDecision = now + 16 + Math.random() * 20;
        } else {
          // 踱步/视察结束：自己回二楼（台词每次不一样）
          chairmanWalkPurpose = "return";
          chairmanStops = [{
            ...CHAIRMAN_FRONT, heading: chairman.homeHeading, label: "回二楼办公室路上",
            lines: [], dwell: [0, 0],
          }];
          if (Math.random() < 0.75) {
            sayChairman(pickLine([
              "👌 视察完毕，都不错，回二楼。",
              "😎 嗯，心里有数了，上楼喝茶。",
              "👍 状态都在线，我回办公室了。",
              "✨ 转一圈神清气爽，回座。",
            ]), 4);
          }
          beginChairmanStop(now);
        }
        return;
      }
      chairmanStop = stop;
      chairmanMode = "walk";
      chairmanStuckTimer = 0;
      chairmanStuckCount = 0;
      chairmanStuckAnchor = { x: chairman.root.position.x, z: chairman.root.position.z };
      chairmanPath = buildPath(
        chairman.root.position.clone(), stop, activeScene.id !== "office", true);
      setChairmanLabel(chairmanWalkLabel());
    };
    const startChairmanWalk = (
      stops: ChairmanStop[], purpose: "stroll" | "inspect" | "return" | "beach", now: number,
    ) => {
      chairmanStops = [...stops];
      chairmanWalkPurpose = purpose;
      if (purpose === "inspect") chairmanLastInspectAt = now;
      beginChairmanStop(now);
    };
    const strollStops = (): ChairmanStop[] => {
      const pool: ChairmanStop[] = [
        {
          x: -1.55, z: -0.58, y: FLOOR2_Y, heading: 0.08, label: "二楼栏杆俯瞰大厅",
          lines: ["👀 楼下都忙着呢，不错。", "😎 俯瞰全场，这就是董事长视角。", "👍 大厅秩序井然，继续保持。"],
          dwell: [4.5, 8], activity: Math.random() < 0.4 ? "cigar" : "tea",
        },
        {
          x: -4.35, z: -0.62, y: FLOOR2_Y, heading: 0.25, label: "二楼栏杆俯瞰大厅",
          lines: ["👀 鱼鱼小队站得挺精神。", "😎 从这儿看，办公室真有样。", "👌 嗯，都在状态里。"],
          dwell: [4, 7.5],
        },
        {
          x: -5.15, z: -1.35, y: FLOOR2_Y, heading: -0.72, label: "看企业文化墙",
          lines: ["✨ 董事长最帅——文化墙写得好。", "😎 都爱董事长，听董事长的话。", "👍 企业文化，入脑入心。"],
          dwell: [4.5, 8],
        },
        {
          x: -1.3, z: -3.5, y: FLOOR2_Y, heading: Math.PI, label: "书柜前翻翻书",
          lines: ["📚 偶尔翻翻书，充充电。", "🤔 这本不错，回头让 Muse 总结。", "✨ 董事长也要持续进化。"],
          dwell: [4, 7],
        },
        {
          x: -0.18, z: -1.15, y: FLOOR2_Y, heading: Math.PI / 2, label: "会议室门口看看",
          lines: ["👀 会议室整洁，下次开会在这儿。", "👌 嗯，会议纪要都跟上。", "😎 大事开小会，小事不开会。"],
          dwell: [3.5, 6.5],
        },
        {
          x: -3.55, z: -1.75, y: FLOOR2_Y, heading: 0.5, label: "会客区站站",
          lines: ["🛋️ 会客区不错，客人来了有面子。", "😎 站一会儿，活动活动筋骨。", "👀 楼下工位区一览无余。"],
          dwell: [3.5, 6.5], activity: Math.random() < 0.35 ? "cigar" : "tea",
        },
      ];
      const stops = shuffled(pool).slice(0, 1 + Math.floor(Math.random() * 3));
      if (Math.random() < 0.28) {
        stops.push({
          x: 4.75, z: -0.78, y: FLOOR2_Y, heading: 0.35, label: "露台透透气",
          lines: ["🌤️ 露台风景不错，透透气。", "😎 站高望远，心里有数。", "✨ 这露台，值了。"],
          dwell: [5, 9], activity: Math.random() < 0.5 ? "cigar" : "tea",
        });
      }
      return stops;
    };
    const inspectStops = (): ChairmanStop[] => {
      const zones: ChairmanStop[] = [
        {
          x: 0, z: 0.12, y: 0, heading: Math.PI, label: "视察工位区",
          lines: ["👀 工位区都坐满了，好。", "👍 键盘声就是生产力。", "😎 总经理居中，调度有方。"],
          dwell: [4, 7],
        },
        {
          x: 2.75, z: 2.12, y: 0, heading: Math.PI, label: "圆桌边看看",
          lines: ["💬 圆桌碰头，效率不错。", "👌 有问题当面聊，别隔夜。", "😎 这氛围，我喜欢。"],
          dwell: [3.5, 6.5],
        },
        {
          x: -3.35, z: 2.15, y: 0, heading: -0.4, label: "阅读区看看",
          lines: ["📖 看书充电，好习惯。", "✨ 学习型团队，就是不一样。", "👍 劳逸结合，继续保持。"],
          dwell: [3.5, 6.5],
        },
        {
          x: 1.4, z: -2.12, y: 0, heading: Math.PI, label: "茶水间门口看看",
          lines: ["☕ 茶水间补给跟上，别断咖啡。", "👀 喝水休息，别硬扛。", "👌 后勤保障，也是战斗力。"],
          dwell: [3.5, 6],
        },
        {
          x: -4.75, z: 3.5, y: 0, heading: 0, label: "鱼鱼迎宾角检阅",
          lines: ["🐟 鱼鱼小队，精神！", "😎 迎宾工作做得不错。", "👍 Happy EveryDay，继续。"],
          dwell: [4, 7],
        },
        {
          x: 4.15, z: 3.35, y: 0, heading: -0.5, label: "健身区看看",
          lines: ["🏃 身体是革命的本钱。", "💪 运动完干活更带劲。", "👍 久坐的都起来活动活动。"],
          dwell: [3.5, 6.5],
        },
        {
          x: 0.95, z: 3.5, y: 0, heading: 0, label: "前台接待区看看",
          lines: ["👀 前台整洁，客人来了有面子。", "👌 第一印象很重要。", "😎 嗯，像个大公司了。"],
          dwell: [3.5, 6],
        },
        {
          x: -4.3, z: -2.25, y: 0, heading: Math.PI, label: "杂物间门口看看",
          lines: ["👀 杂物间门口整齐，不错。", "👌 物资管理也要有章法。", "😎 细节见真章。"],
          dwell: [3, 5.5],
        },
      ];
      const stops = shuffled(zones).slice(0, 2 + Math.floor(Math.random() * 2));
      // 随机走到一两位成员身边停下看看（位置按当下真实位置生成）
      const members = shuffled([...rigs.values()]).slice(0, Math.random() < 0.55 ? 2 : 1);
      for (const rig of members) {
        if (rig.root.position.y > 0.4) continue;
        const south = rig.category === "desk";
        const angle = Math.random() * Math.PI * 2;
        const x = clamp(
          rig.root.position.x + (south ? (Math.random() - 0.5) * 0.7 : Math.cos(angle) * 1.2),
          -5.9, 5.9);
        const z = clamp(
          rig.root.position.z + (south ? 1.18 : Math.sin(angle) * 1.2), -2.35, 4.15);
        stops.push({
          x, z, y: 0,
          heading: Math.atan2(rig.root.position.x - x, rig.root.position.z - z),
          label: `走到 ${rig.name} 身边看看`,
          lines: [
            `👀 ${rig.name}，忙什么呢？`,
            `👍 ${rig.name}，状态不错，继续。`,
            `😎 ${rig.name}，有困难直接说。`,
            `✨ ${rig.name}，我看好你。`,
          ],
          dwell: [4, 7], faceKey: rig.key,
        });
      }
      // 路线每次不同：西→东巡一遍 / 先去东边再往回 / 完全随机
      const style = Math.random();
      if (style < 0.5) stops.sort((a, b) => a.x - b.x);
      else if (style < 0.8) stops.sort((a, b) => b.x - a.x);
      return stops;
    };
    const beachStops = (): ChairmanStop[] => {
      const points = shuffled(activeScene.wanderPoints).slice(0, 2 + Math.floor(Math.random() * 2));
      return points.map(([x, z], i) => ({
        x, z, y: 0, heading: Math.random() * Math.PI * 2 - Math.PI,
        label: i === 0 ? "沙滩散步看看海" : "沙滩巡视中",
        lines: ["🌊 海风舒服，状态拉满。", "😎 沙滩办公，别有一番滋味。", "👍 都放松点，灵感自己来。", "✨ 看看海，心里有数了。"],
        dwell: [4, 8] as [number, number],
        activity: Math.random() < 0.4 ? "cigar" as const : "tea" as const,
      }));
    };
    const decideChairman = (now: number) => {
      chairmanEnergy = clamp(chairmanEnergy + (Math.random() - 0.42) * 0.28, 0.15, 1);
      if (activeScene.id !== "office") {
        const kind = weightedPick([
          { kind: "tea", weight: chairmanActivity === "tea" ? 1.1 : 2.2 },
          { kind: "cigar", weight: chairmanLastKind === "cigar" ? 0.5 : 1.9 },
          { kind: "stroll", weight: 1.5 + chairmanEnergy * 1.8 },
        ]);
        chairmanLastKind = kind;
        if (kind === "stroll") {
          sayChairman(pickLine(["🚶 我去沙滩上转转。", "🌊 走走，看看海。", "😎 活动活动，你们继续。"]), 3.6);
          startChairmanWalk(beachStops(), "beach", now);
        } else {
          chairmanActivity = kind;
          if (kind === "cigar") chairmanLastCigarAt = now;
          setChairmanLabel(kind === "cigar" ? "沙滩抽雪茄看海中" : "沙滩喝茶看海中");
          sayChairman(kind === "cigar"
            ? pickLine(["🚬 海边来一支雪茄，舒坦。", "😎 雪茄配海风，绝了。"])
            : pickLine(["🍵 喝口茶，看会儿海。", "😎 沙滩喝茶，心旷神怡。"]), 4);
          chairmanNextDecision = now + 16 + Math.random() * 20;
        }
        return;
      }
      // 有人上楼等指令时董事长不走开，先听令
      const waiting = [...rigs.values()].some((r) =>
        r.category === "summon" && ((r.targetSpot?.y ?? 0) > 1 || r.root.position.y > 1));
      if (waiting) {
        chairmanNextDecision = now + 9 + Math.random() * 7;
        return;
      }
      chairmanDecisions += 1;
      // 开场前两次决策偏向行动：打开页面不久就看到董事长起身，不死坐
      const opening = chairmanDecisions <= 2;
      const kind = weightedPick([
        { kind: "tea", weight: opening ? 0.25 : chairmanActivity === "tea" ? 1.15 : 2.3 },
        {
          kind: "cigar",
          weight: (chairmanLastKind === "cigar" ? 0.35 : 1.8)
            + Math.min(2, (now - chairmanLastCigarAt) / 45),
        },
        { kind: "stroll", weight: (opening ? 2.4 : 1.35) + chairmanEnergy * 1.9 },
        {
          kind: "inspect",
          weight: (opening ? 2.6 : 0.85) + chairmanEnergy * 1.35
            + Math.min(3.4, (now - chairmanLastInspectAt) / 36),
        },
      ]);
      chairmanLastKind = kind;
      if (kind === "tea" || kind === "cigar") {
        chairmanActivity = kind;
        if (kind === "cigar") chairmanLastCigarAt = now;
        setChairmanLabel(kind === "cigar" ? "二楼抽雪茄中" : "二楼办公室喝茶中");
        if (Math.random() < 0.8) {
          sayChairman(kind === "cigar"
            ? pickLine([
              "🚬 来一支雪茄，慢慢品。",
              "😎 雪茄配墨镜，董事长标配。",
              "💨 抽一口，思路都通透了。",
              "✨ 不急，享受这一刻。",
            ])
            : pickLine([
              "🍵 茶香四溢，心里有数。",
              "😎 喝口茶，看看全员状态。",
              "👌 坐镇二楼，运筹帷幄。",
              "🍵 这茶不错，回甘。",
            ]), 4.2);
        }
        chairmanNextDecision = now + (kind === "cigar" ? 17 : 15) + Math.random() * 18;
        return;
      }
      // 起身：先伸展一下的概率过半，再踱步/下楼视察
      chairmanPendingStops = kind === "inspect" ? inspectStops() : strollStops();
      chairmanPendingPurpose = kind;
      chairmanStretchFirst = Math.random() < 0.6;
      chairmanMode = "standUp";
      chairmanStandTarget = 1;
      chairmanTransitionFrom.copy(chairman.root.position);
      chairmanTransitionTo.set(CHAIRMAN_FRONT.x, CHAIRMAN_FRONT.y, CHAIRMAN_FRONT.z);
      chairmanTransitionStart = now;
      chairmanModeUntil = now + 1.35;
      setChairmanLabel("起身活动活动中");
      sayChairman(kind === "inspect"
        ? pickLine([
          "🚶 坐久了，我下楼视察一圈。",
          "👀 走，去一楼看看大家。",
          "😎 董事长亲临一楼，都精神点。",
          "🚶 下楼转转，看看真实进度。",
        ])
        : pickLine([
          "🚶 起来转转，活动活动。",
          "😎 二楼踱步，看看文化墙。",
          "👀 站起来俯瞰一下大厅。",
        ]), 4.2);
    };
    const resetChairmanForScene = (def: SceneDef) => {
      chairmanMode = "seated";
      chairmanActivity = "tea";
      chairmanLastKind = "tea";
      chairmanPath = [];
      chairmanStops = [];
      chairmanStop = null;
      pendingChairmanLine = null;
      chairmanPauseUntil = 0;
      chairmanStand = def.id === "office" ? 0 : 1;
      chairmanStandTarget = chairmanStand;
      chairmanDecisions = 0;
      chairmanNextDecision = elapsed + 10 + Math.random() * 9;
      chairmanLastInspectAt = elapsed - 25;
      chairmanLastCigarAt = elapsed - 10;
      clearChairmanBubble();
      setChairmanLabel(def.id === "office" ? "二楼办公室喝茶中" : "沙滩喝茶看海中");
    };

    const tmpVec = new THREE.Vector3();
    const updateChairman = (now: number, dt: number, amp: number) => {
      const office = activeScene.id === "office";
      /* 状态机推进 */
      if (chairmanMode === "seated") {
        chairmanStandTarget = office ? 0 : 1;
        if (now >= chairmanNextDecision && now >= chairman.pointUntil
          && now >= chairman.reactUntil) {
          decideChairman(now);
        }
      } else if (chairmanMode === "standUp" || chairmanMode === "sitDown") {
        const span = Math.max(0.01, chairmanModeUntil - chairmanTransitionStart);
        const f = clamp((now - chairmanTransitionStart) / span, 0, 1);
        const ease = f * f * (3 - 2 * f);
        chairman.root.position.lerpVectors(chairmanTransitionFrom, chairmanTransitionTo, ease);
        chairman.root.rotation.y = dampAngle(
          chairman.root.rotation.y, chairman.homeHeading, 5, dt);
        if (f >= 1) {
          if (chairmanMode === "standUp") {
            if (chairmanStretchFirst) {
              chairmanMode = "stretch";
              chairmanModeUntil = now + 3.2 + Math.random() * 2;
              setChairmanLabel("起身伸展中");
              if (Math.random() < 0.7) {
                sayChairman(pickLine(["🙆 伸个懒腰，舒服。", "💪 活动活动筋骨。", "😎 站起来，气场全开。"]), 3.4);
              }
            } else {
              startChairmanWalk(chairmanPendingStops, chairmanPendingPurpose, now);
            }
          } else {
            chairmanMode = "seated";
            chairmanActivity = "tea";
            chairmanLastKind = "tea";
            setChairmanLabel("二楼办公室喝茶中");
            chairmanNextDecision = now + 17 + Math.random() * 24;
            if (Math.random() < 0.65) {
              sayChairman(pickLine([
                "🍵 回来了，喝口茶。",
                "😎 巡视完毕，坐镇二楼。",
                "👌 都不错，继续保持。",
              ]), 3.8);
            }
          }
        }
      } else if (chairmanMode === "stretch") {
        chairman.root.rotation.y = dampAngle(
          chairman.root.rotation.y, chairman.homeHeading + Math.sin(now * 0.9) * 0.12, 4, dt);
        if (now >= chairmanModeUntil) {
          startChairmanWalk(chairmanPendingStops, chairmanPendingPurpose, now);
        }
      } else if (chairmanMode === "pause") {
        const stop = chairmanStop;
        if (stop) {
          let heading = stop.heading;
          if (stop.faceKey) {
            const rig = rigs.get(stop.faceKey);
            if (rig) {
              heading = Math.atan2(
                rig.root.position.x - chairman.root.position.x,
                rig.root.position.z - chairman.root.position.z);
            }
          }
          if (now >= chairman.pointUntil) {
            chairman.root.rotation.y = dampAngle(chairman.root.rotation.y, heading, 4.5, dt);
          }
        }
        if (now >= chairmanModeUntil && now >= chairmanPauseUntil) {
          chairmanActivity = "tea";
          beginChairmanStop(now);
        }
      } else if (chairmanMode === "walk" && now >= chairmanPauseUntil) {
        const target = chairmanPath[0];
        if (!target) {
          // 到达停留点：停下看看、说一句、点头/抽口雪茄
          const stop = chairmanStop;
          if (stop && (stop.dwell[1] > 0)) {
            chairmanMode = "pause";
            chairmanModeUntil = now + stop.dwell[0]
              + Math.random() * Math.max(0.1, stop.dwell[1] - stop.dwell[0]);
            chairmanActivity = stop.activity ?? "tea";
            if (chairmanActivity === "cigar") chairmanLastCigarAt = now;
            setChairmanLabel(stop.label);
            if (stop.lines.length > 0 && now >= chairmanBubbleUntil) {
              sayChairman(pickLine(stop.lines), 4.4);
            }
            chairman.reactUntil = Math.max(chairman.reactUntil, now + 1.6);
          } else {
            beginChairmanStop(now);
          }
        } else {
          const dx = target.x - chairman.root.position.x;
          const dz = target.z - chairman.root.position.z;
          const dist = Math.hypot(dx, dz);
          const onStairs = office
            && Math.abs(chairman.root.position.x - STAIR_X) < 0.45
            && chairman.root.position.z < 1.75 && chairman.root.position.z > -2.95
            && Math.abs(target.y - chairman.root.position.y) > 0.02;
          if (dist < 0.1) {
            chairmanPath.shift();
          } else {
            let vx = dx / dist;
            let vz = dz / dist;
            let speedScale = 1;
            // 避人：成员/熊哥/鱼鱼都不穿，迎面减速侧身
            const people: { x: number; z: number; r: number }[] = [];
            for (const rig of rigs.values()) {
              if (Math.abs(rig.root.position.y - chairman.root.position.y) < 0.5) {
                // 停靠目标成员身边时缩小避让半径，能稳稳停在面前不绕圈
                const r = chairmanStop?.faceKey === rig.key ? 0.55 : 0.92;
                people.push({ x: rig.root.position.x, z: rig.root.position.z, r });
              }
            }
            if (office && chairman.root.position.y < 0.5) {
              people.push({ x: bear.root.position.x, z: bear.root.position.z, r: 0.95 });
              for (const fish of fishCrew) {
                people.push({ x: fish.root.position.x, z: fish.root.position.z, r: 0.58 });
              }
            }
            for (const person of people) {
              const ox = chairman.root.position.x - person.x;
              const oz = chairman.root.position.z - person.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.001 && od < person.r) {
                const push = onStairs ? 0 : ((person.r - od) / person.r) * 1.5;
                vx += (ox / od) * push;
                vz += (oz / od) * push;
                const ahead = (-ox / od) * (dx / dist) + (-oz / od) * (dz / dist);
                if (ahead > 0.45) {
                  speedScale = Math.min(speedScale, clamp((od - 0.42) / 0.65, 0.32, 1));
                }
              }
            }
            const vlen = Math.hypot(vx, vz) || 1;
            const wantHeading = Math.atan2(vx, vz);
            let headingDiff = Math.abs(wantHeading - chairman.root.rotation.y) % (Math.PI * 2);
            if (headingDiff > Math.PI) headingDiff = Math.PI * 2 - headingDiff;
            if (headingDiff > 1.15) speedScale = 0;
            else if (headingDiff > 0.55) speedScale *= 0.45;
            const speed = (onStairs ? 0.95
              : chairmanWalkPurpose === "return" ? 1.5
              : chairmanWalkPurpose === "inspect" ? 1.38 : 1.22) * (reduced ? 0.85 : 1);
            const step = Math.min(dist, speed * speedScale * dt);
            chairman.root.position.x += (vx / vlen) * step;
            chairman.root.position.z += (vz / vlen) * step;
            chairman.root.position.y += (target.y - chairman.root.position.y)
              * Math.min(1, step / dist);
            chairman.root.rotation.y = dampAngle(chairman.root.rotation.y, wantHeading, 8, dt);
            chairmanWalkPhase += dt * speed * speedScale * 5.4;
            // 卡住自检：重寻路，实在不行侧步绕开（侧步点先验不穿墙）
            chairmanStuckTimer += dt;
            if (chairmanStuckTimer >= 1.2) {
              const moved = Math.hypot(
                chairman.root.position.x - chairmanStuckAnchor.x,
                chairman.root.position.z - chairmanStuckAnchor.z);
              chairmanStuckTimer = 0;
              chairmanStuckAnchor = { x: chairman.root.position.x, z: chairman.root.position.z };
              if (moved < 0.05 && chairmanStop) {
                chairmanStuckCount += 1;
                chairmanPath = buildPath(
                  chairman.root.position.clone(), chairmanStop, !office, true);
                if (chairmanStuckCount >= 2) {
                  const floorObs = !office ? beachObstacles
                    : chairman.root.position.y > 1.8 ? OFFICE_OBSTACLES_F2
                    : chairman.root.position.y < 0.4 ? OFFICE_OBSTACLES_F1 : [];
                  for (const side of [1, -1]) {
                    const cand = {
                      x: clamp(chairman.root.position.x - (dz / dist) * side * 0.7,
                        -activeScene.bounds.x, activeScene.bounds.x),
                      z: clamp(chairman.root.position.z + (dx / dist) * side * 0.7,
                        activeScene.bounds.zMin, activeScene.bounds.zMax),
                    };
                    if (!segmentBlocked(chairman.root.position, cand, floorObs, 0.12)) {
                      chairmanPath.unshift(
                        new THREE.Vector3(cand.x, chairman.root.position.y, cand.z));
                      break;
                    }
                  }
                  chairmanStuckCount = 0;
                }
              } else {
                chairmanStuckCount = 0;
              }
            }
          }
          // 家具硬碰撞兜底（楼梯通道豁免，与成员同一套规则）
          const next = chairmanPath[0];
          const stairChannel = office && next && next.x < -5.3
            && next.z < 1.95 && next.z > -2.95;
          if (!stairChannel && !(next && Math.abs(next.y - chairman.root.position.y) > 0.3)) {
            if (!office) {
              if (beachObstacles.length > 0) {
                resolveCollision(chairman.root.position, beachObstacles, 0.16, chairmanStop);
              }
            } else if (chairman.root.position.y > 1.8) {
              resolveCollision(chairman.root.position, OFFICE_OBSTACLES_F2, 0.16, chairmanStop);
            } else if (chairman.root.position.y < 0.4) {
              resolveCollision(chairman.root.position, OFFICE_OBSTACLES_F1, 0.16, chairmanStop);
            }
          }
          chairman.root.position.x = clamp(
            chairman.root.position.x, -activeScene.bounds.x, activeScene.bounds.x);
          chairman.root.position.z = clamp(
            chairman.root.position.z, activeScene.bounds.zMin, activeScene.bounds.zMax);
        }
      }

      /* 主动点名表扬（坐着/停留时，间隔随机不机械） */
      if (now >= nextPraiseAt && now >= chairman.pointUntil && !chairman.bubble
        && (chairmanMode === "seated" || chairmanMode === "pause")) {
        nextPraiseAt = now + 48 + Math.random() * 36;
        const current = stateRef.current.members;
        const busy = current.filter((m) => m.status === "working" || m.status === "thinking");
        const pick = busy[Math.floor(Math.random() * busy.length)]
          ?? current[Math.floor(Math.random() * current.length)];
        if (pick) {
          chairman.pointUntil = now + 3.4;
          chairman.pointKey = pick.key;
          sayChairman(pickLine([
            `👍 ${pick.name}，干得不错`,
            `✨ ${pick.name}，状态很好`,
            `😎 ${pick.name}，继续保持`,
            `👌 ${pick.name}，我看好你`,
          ]), 3.6);
          const rig = rigs.get(pick.key);
          if (rig && now >= rig.greetUntil) {
            setBubble(rig, "🫡 谢谢董事长");
            rig.reactUntil = now + 3;
          }
        }
      }
      /* 自主进化：自己扶正墨镜自检（走路时不扶，气泡偶尔才冒） */
      if (now >= chairman.nextAdjustAt && now >= chairman.pointUntil
        && chairmanMode !== "walk" && chairman.shades.visible) {
        chairman.adjustUntil = now + 1.5;
        chairman.nextAdjustAt = now + 46 + Math.random() * 40;
        if (!chairman.bubble && Math.random() < 0.35) {
          sayChairman("😎 墨镜扶正，自检完成", 2.6);
        }
      }
      if (chairman.shades.visible) {
        const adjusting = now < chairman.adjustUntil;
        const dip = adjusting
          ? Math.sin(((chairman.adjustUntil - now) / 1.5) * Math.PI) * 0.03 : 0;
        chairman.shades.position.y = 0.03 - dip;
        chairman.shades.rotation.x = dip * 1.6;
      }
      if (chairman.bubble && now >= chairmanBubbleUntil && now >= chairman.pointUntil) {
        clearChairmanBubble();
      }

      /* 姿态动画：坐/站/走/伸展/喝茶/雪茄/指人/扶墨镜 */
      chairmanStand = damp(chairmanStand, chairmanStandTarget, 2.6, dt);
      const walking = chairmanMode === "walk" && now >= chairmanPauseUntil;
      const stretching = chairmanMode === "stretch";
      const smoking = chairmanActivity === "cigar"
        && (chairmanMode === "seated" || chairmanMode === "pause");
      const drinking = chairmanActivity === "tea"
        && (chairmanMode === "seated" || chairmanMode === "pause");
      chairman.shin.cup.visible = drinking;
      chairman.shin.cigar.visible = smoking || (now < chairman.pointUntil && chairmanActivity === "cigar");
      const bob = walking && !reduced ? Math.abs(Math.sin(chairmanWalkPhase)) * 0.035 : 0;
      chairman.shin.group.position.y = chairmanStand * 0.2 + bob
        + Math.sin(now * 1.6) * 0.008 * amp;
      const swing = walking ? Math.sin(chairmanWalkPhase) * 0.52 * amp : 0;
      const legLTarget = lerp(-1.42, swing, chairmanStand);
      const legRTarget = lerp(-1.42, -swing, chairmanStand);
      chairman.shin.legL.rotation.x = damp(chairman.shin.legL.rotation.x, legLTarget, 10, dt);
      chairman.shin.legR.rotation.x = damp(chairman.shin.legR.rotation.x, legRTarget, 10, dt);
      const kneeBend = walking ? Math.max(0, -Math.sin(chairmanWalkPhase)) * 0.55 : 0;
      const kneeBendR = walking ? Math.max(0, Math.sin(chairmanWalkPhase)) * 0.55 : 0;
      chairman.shin.kneeL.rotation.x = damp(
        chairman.shin.kneeL.rotation.x, lerp(1.32, kneeBend, chairmanStand), 10, dt);
      chairman.shin.kneeR.rotation.x = damp(
        chairman.shin.kneeR.rotation.x, lerp(1.32, kneeBendR, chairmanStand), 10, dt);
      // 雪茄节奏：抬手吸一口、放下、缓缓吐烟（周期带随机感）
      const puffCycle = (now * 0.16 + 0.3) % 1;
      const puffRaise = smoking
        ? Math.pow(Math.max(0, Math.sin(puffCycle * Math.PI * 2)), 1.6) : 0;
      const adjustingNow = now < chairman.adjustUntil;
      const pointingNow = now < chairman.pointUntil || now < chairman.reactUntil;
      const armRTargetX = adjustingNow ? -2.35
        : stretching ? -2.75
        : pointingNow && chairmanMode !== "walk" ? -1.55
        : smoking ? lerp(-0.28, -2.02, puffRaise)
        : walking ? -swing * 0.85
        : -0.08;
      chairman.shin.armR.rotation.x = damp(chairman.shin.armR.rotation.x, armRTargetX, 7, dt);
      chairman.shin.armR.rotation.z = damp(
        chairman.shin.armR.rotation.z,
        stretching ? 0.55 : smoking ? lerp(0.12, 0.52, puffRaise) : pointingNow ? -0.15 : 0.1,
        7, dt);
      const armLTargetX = stretching ? -2.75
        : walking ? swing * 0.85
        : drinking ? -0.35 + Math.sin(now * 0.9) * 0.07 * amp
        : -0.12 + Math.sin(now * 1.1) * 0.04 * amp;
      chairman.shin.armL.rotation.x = damp(chairman.shin.armL.rotation.x, armLTargetX, 6, dt);
      chairman.shin.armL.rotation.z = damp(
        chairman.shin.armL.rotation.z, stretching ? -0.55 : -0.1, 6, dt);
      // 头：走路看前方、停留环视、吸雪茄微仰、发话点头
      chairman.shin.head.rotation.x = Math.sin(now * 1.1) * 0.045 * amp
        - puffRaise * 0.14
        + (pointingNow ? Math.sin(now * 6) * 0.03 * amp : 0)
        + (chairmanMode === "pause" ? Math.abs(Math.sin(now * 2.2)) * 0.05 * amp : 0);
      chairman.shin.head.rotation.y = walking
        ? Math.sin(now * 0.7) * 0.08 * amp
        : Math.sin(now * 0.45) * 0.14 * amp;
      // 坐着时朝向：平时看大厅，指人时转身对准对方
      if (chairmanMode === "seated" || stretching) {
        let headingTarget = chairman.homeHeading + Math.sin(now * 0.22) * 0.16 * amp;
        if (!office) headingTarget = 0.25 + Math.sin(now * 0.2) * 0.2 * amp;
        if (now < chairman.pointUntil) {
          const targetRig = rigs.get(chairman.pointKey);
          if (targetRig) {
            headingTarget = Math.atan2(
              targetRig.root.position.x - chairman.root.position.x,
              targetRig.root.position.z - chairman.root.position.z);
          }
        }
        chairman.root.rotation.y = dampAngle(chairman.root.rotation.y, headingTarget, 4.5, dt);
      }
      chairman.rig.nameplate.position.y = 1.92 + chairmanStand * 0.2;
      if (chairman.bubble) {
        chairman.bubble.position.y = 2.34 + chairmanStand * 0.22
          + Math.sin(now * 2.4) * 0.03 * amp;
      }
      // 茶桌热气（家具留在二楼）
      for (const puff of chairman.steam) {
        const seed = puff.userData.seed as number;
        const cycle = (now * 0.35 + seed) % 1;
        puff.position.y = 0.68 + cycle * 0.4;
        puff.position.x = -1.02 + seed * 0.14 + Math.sin(now * 1.6 + seed * 9) * 0.03;
        const mat = puff.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.42 * (1 - cycle);
        puff.scale.setScalar(0.7 + cycle * 1.1);
      }
      /* 雪茄烟雾：贴火头升起、扩散、淡出；火头呼吸发亮 */
      const emberMat = chairman.shin.ember.material as THREE.MeshStandardMaterial;
      emberMat.emissiveIntensity = smoking ? 1.3 + puffRaise * 1.8 : 0.7;
      if (smoking) {
        chairman.shin.ember.getWorldPosition(tmpVec);
        chairman.root.worldToLocal(tmpVec);
      }
      for (const puff of chairman.shin.cigarSmoke) {
        puff.visible = smoking;
        if (!smoking) continue;
        const seed = puff.userData.seed as number;
        const cycle = (now * 0.22 + seed) % 1;
        puff.position.set(
          tmpVec.x + Math.sin(now * 1.3 + seed * 12) * 0.05 * cycle - cycle * 0.08,
          tmpVec.y + 0.05 + cycle * 0.55,
          tmpVec.z + Math.cos(now * 1.1 + seed * 9) * 0.04 * cycle,
        );
        const mat = puff.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.34 * (1 - cycle) * (0.55 + puffRaise * 0.45);
        puff.scale.setScalar(0.7 + cycle * 2.1);
      }
    };
    /* 相机（办公室/沙滩共用）：点人物只对话；点地面引导选中成员走过去；
       捏合/双击/按钮可放大很多倍到人物近景（脸部清晰），放大后一指拖动平移看细节、
       两指捏合+轻旋；全景时一指旋转；只改期望值，渲染循环阻尼跟随，无跳变 */
    const orbit = { theta: 0.42, phi: 1.14, radius: 16.5 };
    const desiredOrbit = { theta: orbit.theta, phi: orbit.phi };
    const camTarget = new THREE.Vector3(0, 1.3, 0.15);
    const desiredTarget = camTarget.clone();
    let desiredRadius = 15.5;
    let userZoomed = false;
    let lastMode = stateRef.current.viewMode;
    let focusPoint: THREE.Vector3 | null = null;
    let savedView: { target: THREE.Vector3; radius: number } | null = null;
    const vel = { theta: 0, phi: 0, radius: 0, pan: new THREE.Vector3() };
    const THETA_MIN = -1.2, THETA_MAX = 1.3, PHI_MIN = 0.38, PHI_MAX = 1.46;
    const MIN_RADIUS = 1.65; // 全景约 16 → 近景 1.65，放大近十倍到脸前
    /* 全景距离按画布宽高比连续贴合：横向装下整幅场景（25.6/aspect，
       含近距离透视放大的前景）与纵向装下整幅场景（15.8）取大者，
       场景填满画布、不裁切、不留空白带 */
    const panoramaRadius = () =>
      Math.max(25.6 / Math.max(camera.aspect, 0.5), 15.8) * activeScene.radiusScale;
    const clampTarget = (v: THREE.Vector3) => {
      const b = activeScene.bounds;
      v.x = clamp(v.x, -b.x, b.x);
      v.z = clamp(v.z, b.zMin, b.zMax);
      v.y = clamp(v.y, 0.35, 3.6);
      return v;
    };
    const clampDesired = () => {
      desiredOrbit.theta = clamp(desiredOrbit.theta, THETA_MIN, THETA_MAX);
      desiredOrbit.phi = clamp(desiredOrbit.phi, PHI_MIN, PHI_MAX);
      desiredRadius = clamp(desiredRadius, MIN_RADIUS, Math.max(panoramaRadius(), MIN_RADIUS));
      clampTarget(desiredTarget);
      if (focusPoint) clampTarget(focusPoint);
    };
    const stopInertia = () => { vel.theta = 0; vel.phi = 0; vel.radius = 0; vel.pan.set(0, 0, 0); };
    /** 平滑聚焦到某点；pullIn 时顺带把镜头拉近一点 */
    const focusOn = (point: THREE.Vector3, pullIn = false) => {
      focusPoint = clampTarget(point.clone());
      if (pullIn && desiredRadius > 11) desiredRadius = 10.5;
      userZoomed = true;
      vel.pan.set(0, 0, 0);
    };
    const resetView = () => {
      focusPoint = null;
      savedView = null;
      userZoomed = false;
      stopInertia();
    };

    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0;
    let downPos = { x: 0, y: 0 };
    let moved = 0;
    let multiTouch = false;
    let pinchDist = 0;
    let pinchMid = { x: 0, y: 0 };
    let pinchAngle = 0;
    let lastMoveAt = 0;
    let pendingTap: {
      x: number; y: number; at: number;
      preView: { target: THREE.Vector3; radius: number };
    } | null = null;
    let lastToggleAt = 0;
    const el = renderer.domElement;

    /** 屏幕位移 → 地面平移（拖哪去哪），返回世界位移供惯性采样 */
    const panBy = (dx: number, dy: number) => {
      const h = el.clientHeight || 600;
      const k = (2 * desiredRadius * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
      const sinT = Math.sin(desiredOrbit.theta);
      const cosT = Math.cos(desiredOrbit.theta);
      const move = new THREE.Vector3((-cosT * dx - sinT * dy) * k, 0, (sinT * dx - cosT * dy) * k);
      if (!focusPoint) focusPoint = desiredTarget.clone();
      focusPoint.add(move);
      desiredTarget.add(move);
      userZoomed = true;
      clampDesired();
      return move;
    };
    const rayAt = (pos: { x: number; y: number }) => {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((pos.x - rect.left) / rect.width) * 2 - 1,
        -((pos.y - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, camera);
      return raycaster;
    };
    const characterRoots = (): THREE.Object3D[] => [
      ...[...rigs.values()].map((r) => r.root),
      chairman.root,
      ...(activeScene.id === "office"
        ? [...fishCrew.map((f) => f.root), bear.root]
        : []),
    ];
    /** 点击分类：人物（成员/董事长/鱼鱼/熊哥）只对话；门开关；其他地方聚焦/放大 */
    const classifyTap = (pos: { x: number; y: number }):
      { kind: "character" | "door" | "other"; hit: THREE.Intersection | null } => {
      const raycaster = rayAt(pos);
      const pickRoots: THREE.Object3D[] = [
        ...characterRoots(),
        ...(activeScene.id === "office" ? extras.doors.map((d) => d.pivot) : []),
      ];
      const hit = raycaster.intersectObjects(pickRoots, true)
        .find((h) => (h.object as THREE.Mesh).isMesh) ?? null;
      if (!hit) return { kind: "other", hit: null };
      const ud = hit.object.userData;
      if (ud.memberKey || ud.tapKind) return { kind: "character", hit };
      if (ud.doorId) return { kind: "door", hit };
      return { kind: "other", hit };
    };
    /** 非人物点击的聚焦坐标：先家具/墙体等场景实体，再地板平面（钳在场景内） */
    const pickPoint = (pos: { x: number; y: number }): THREE.Vector3 | null => {
      const raycaster = rayAt(pos);
      const chars = new Set(characterRoots());
      const isCharacterPart = (obj: THREE.Object3D) => {
        let cur: THREE.Object3D | null = obj;
        while (cur) { if (chars.has(cur)) return true; cur = cur.parent; }
        return false;
      };
      const isVisibleChain = (obj: THREE.Object3D) => {
        let cur: THREE.Object3D | null = obj;
        while (cur) { if (!cur.visible) return false; cur = cur.parent; }
        return true;
      };
      const hit = raycaster.intersectObjects(scene.children, true).find((h) =>
        (h.object as THREE.Mesh).isMesh
        && h.object.renderOrder < 25
        && !isCharacterPart(h.object)
        && isVisibleChain(h.object));
      if (hit) return hit.point.clone();
      const floorHit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), floorHit)
        && Math.abs(floorHit.x) < 9 && floorHit.z > -6.5 && floorHit.z < 7) {
        return clampTarget(floorHit);
      }
      return null;
    };
    /** 双击空白：全景→中景→人物近景→还原，三段循环（人物双击不走这里） */
    const toggleZoom = (
      pos: { x: number; y: number },
      preView?: { target: THREE.Vector3; radius: number },
    ) => {
      lastToggleAt = performance.now();
      stopInertia();
      const pano = panoramaRadius();
      if (desiredRadius <= 2.7 && savedView) {
        desiredRadius = savedView.radius;
        if (savedView.radius >= pano * 0.95) {
          focusPoint = null;
          userZoomed = false;
        } else {
          focusPoint = savedView.target.clone();
        }
        savedView = null;
      } else {
        if (!savedView) savedView = preView ?? { target: desiredTarget.clone(), radius: desiredRadius };
        const point = pickPoint(pos);
        if (point) focusOn(point.add(new THREE.Vector3(0, 0.35, 0)));
        desiredRadius = desiredRadius > pano * 0.55
          ? clamp(pano * 0.34, 4.6, 7.5)
          : 1.95; // 近景：脸部/上半身清晰
        userZoomed = true;
      }
      clampDesired();
    };
    /** 缩放按钮/滚轮：朝当前焦点（或选中成员）步进缩放 */
    const zoomStep = (action: ZoomAction) => {
      stopInertia();
      if (action === "reset") {
        resetView();
        desiredRadius = panoramaRadius();
        desiredOrbit.theta = 0.42;
        desiredOrbit.phi = 1.14;
        clampDesired();
        return;
      }
      if (action === "focusSelected") {
        const rig = rigs.get(stateRef.current.selectedKey);
        if (rig) {
          focusOn(new THREE.Vector3(
            rig.root.position.x, rig.root.position.y + 1.05, rig.root.position.z));
          desiredRadius = 2.6;
          userZoomed = true;
          clampDesired();
        }
        return;
      }
      if (!focusPoint && stateRef.current.viewMode !== "patrol") {
        const rig = rigs.get(stateRef.current.selectedKey);
        if (rig && action === "in") {
          focusOn(new THREE.Vector3(
            rig.root.position.x, rig.root.position.y + 1.0, rig.root.position.z));
        }
      }
      desiredRadius *= action === "in" ? 0.62 : 1.6;
      userZoomed = desiredRadius < panoramaRadius() * 0.98;
      if (!userZoomed) { focusPoint = null; savedView = null; }
      clampDesired();
    };

    const onPointerDown = (e: PointerEvent) => {
      try { el.setPointerCapture(e.pointerId); } catch { /* 已释放 */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stopInertia();
      lastMoveAt = performance.now();
      if (pointers.size === 1) {
        downAt = performance.now();
        downPos = { x: e.clientX, y: e.clientY };
        moved = 0;
        multiTouch = false;
      }
      if (pointers.size === 2) {
        multiTouch = true;
        pendingTap = null;
        const pts = [...pointers.values()];
        if (pts[0] && pts[1]) {
          pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          pinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
          pinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        }
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const now = performance.now();
      const dtEvent = Math.max(8, now - lastMoveAt) / 1000;
      lastMoveAt = now;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 1) {
        if (desiredRadius < panoramaRadius() * 0.62) {
          // 放大后一指拖动平移看细节（拖哪去哪，带惯性）
          const move = panBy(dx, dy);
          vel.pan.lerp(move.multiplyScalar(1 / dtEvent), 0.45);
          vel.theta = 0;
          vel.phi = 0;
        } else {
          const dTheta = -dx * 0.0055;
          const dPhi = -dy * 0.0045;
          desiredOrbit.theta += dTheta;
          desiredOrbit.phi += dPhi;
          clampDesired();
          vel.theta = lerp(vel.theta, dTheta / dtEvent, 0.45);
          vel.phi = lerp(vel.phi, dPhi / dtEvent, 0.45);
        }
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        if (pts[0] && pts[1]) {
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
          const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
          if (pinchDist > 0 && dist > 0) {
            const before = desiredRadius;
            desiredRadius = desiredRadius * (pinchDist / dist);
            clampDesired();
            vel.radius = lerp(vel.radius, (desiredRadius - before) / dtEvent, 0.45);
            userZoomed = true;
            // 朝双指中心放大：焦点往指尖点中的地方靠
            if (desiredRadius < before) {
              const point = pickPoint(mid);
              if (point) {
                const k = clamp(1 - desiredRadius / before, 0, 0.4);
                const target = point.add(new THREE.Vector3(0, 0.3, 0));
                if (!focusPoint) focusPoint = desiredTarget.clone();
                focusPoint.lerp(clampTarget(target), k);
                desiredTarget.copy(focusPoint);
              }
            }
          }
          const move = panBy(mid.x - pinchMid.x, mid.y - pinchMid.y);
          vel.pan.lerp(move.multiplyScalar(1 / dtEvent), 0.45);
          let dAngle = angle - pinchAngle;
          if (dAngle > Math.PI) dAngle -= Math.PI * 2;
          if (dAngle < -Math.PI) dAngle += Math.PI * 2;
          desiredOrbit.theta += dAngle * 0.55;
          clampDesired();
          vel.theta = lerp(vel.theta, (dAngle * 0.55) / dtEvent, 0.35);
          pinchDist = dist;
          pinchMid = mid;
          pinchAngle = angle;
        }
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && !multiTouch && moved < 10
        && performance.now() - downAt < 500;
      pointers.delete(e.pointerId);
      if (pointers.size === 0) multiTouch = false;
      if (!wasTap) {
        // 停住再松手不滑行；甩动松手保留惯性
        if (performance.now() - lastMoveAt > 90) stopInertia();
        return;
      }
      stopInertia();
      const tapPos = { ...downPos };
      const now = performance.now();
      // 点人物：单击/双击都只打开对话+上楼听令，镜头不聚焦不缩放
      const classified = classifyTap(tapPos);
      if (classified.kind === "character" || classified.kind === "door") {
        pendingTap = null;
        handleTap(tapPos);
        return;
      }
      // 双击空白：三段缩放循环（第一下已引导走动，第二下放大，不冲突）
      if (pendingTap && now - pendingTap.at < 400
        && Math.hypot(tapPos.x - pendingTap.x, tapPos.y - pendingTap.y) < 56) {
        const preView = pendingTap.preView;
        pendingTap = null;
        toggleZoom(tapPos, preView);
        return;
      }
      // 点空白地面：立即出现箭头光圈，选中成员寻路走过去；镜头轻聚焦
      const preView = { target: desiredTarget.clone(), radius: desiredRadius };
      const point = pickPoint(tapPos);
      if (point) {
        const onSecondFloor = activeScene.id === "office" && point.y > 1.55 && point.y < 3.1;
        if (activeScene.id === "office" && point.y >= 3.1) {
          // 点墙面高处/招牌：只聚焦看细节，不引导走动
          focusOn(point, true);
        } else {
          const floorY = onSecondFloor ? FLOOR2_Y : 0;
          const dest = new THREE.Vector3(
            clamp(point.x, -activeScene.bounds.x, activeScene.bounds.x),
            floorY,
            onSecondFloor
              ? clamp(point.z, -4.3, -0.35)
              : clamp(point.z, activeScene.bounds.zMin, activeScene.bounds.zMax),
          );
          guideWalk(dest, floorY);
          focusOn(dest.clone().add(new THREE.Vector3(0, 0.75, 0)), true);
        }
      }
      pendingTap = { x: tapPos.x, y: tapPos.y, at: now, preView };
    };
    const handleTap = (tapPos: { x: number; y: number }) => {
      const raycaster = rayAt(tapPos);
      const pickRoots: THREE.Object3D[] = [
        ...[...rigs.values()].map((r) => r.root),
        chairman.root,
        ...(activeScene.id === "office"
          ? [...fishCrew.map((f) => f.root), bear.root, ...extras.doors.map((d) => d.pivot)]
          : []),
      ];
      const hits = raycaster.intersectObjects(pickRoots, true)
        .filter((hit) => (hit.object as THREE.Mesh).isMesh);
      const hit = hits[0];
      const ud = hit?.object.userData ?? {};
      const memberKey = ud.memberKey as string | undefined;
      const tapKind = ud.tapKind as TapTarget["kind"] | undefined;
      const tapKey = ud.tapKey as string | undefined;
      const doorId = ud.doorId as string | undefined;
      const pickLine = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)]!;

      if (memberKey && memberKey !== "chairman") {
        const rig = rigs.get(memberKey);
        if (!rig) return;
        selectRef.current(memberKey);
        playTone("member");
        spawnBurst(
          rig.root.position.clone().add(new THREE.Vector3(0, 1.55, 0)),
          [rig.color, "#f0cf82", "#ffffff"], 14, true,
        );
        spawnRipple(rig.root.position, rig.color);
        rig.squashUntil = elapsed + 0.45;
        const line = rig.category === "summon" && rig.phaseState === "acting"
          ? "董事长，我在您面前，请下指令。"
          : activeScene.id === "office" && chairman.root.position.y > 1
            ? "收到，我这就上楼到董事长面前听令。"
            : "收到，我这就到董事长面前听令。";
        summonMember(memberKey);
        sayBubble(rig, line, 4.6);
        tapRef.current({ kind: "member", key: memberKey, name: rig.name, line });
        return;
      }
      if (memberKey === "chairman") {
        playTone("chairman");
        chairman.reactUntil = elapsed + 2.8;
        spawnBurst(
          chairman.root.position.clone().add(new THREE.Vector3(0, 1.7, 0)),
          ["#a08c5f", "#f0cf82", "#ffffff"], 18, true,
        );
        spawnRipple(chairman.root.position, "#a08c5f");
        chairmanPauseUntil = Math.max(chairmanPauseUntil, elapsed + 2.6);
        const line = chairmanActivity === "cigar"
          && (chairmanMode === "seated" || chairmanMode === "pause")
          ? pickLine([
            "嗯，抽支雪茄放松下。说吧，派给谁、干什么？",
            "雪茄配墨镜，思路正通透。下指令吧，我安排。",
          ])
          : chairmanMode === "walk" || chairmanMode === "pause"
            ? pickLine([
              `嗯，我正${chairmanLabel}。说吧，派给谁、干什么？`,
              "巡视中也不耽误下令，直接说，我盯着办。",
              "点谁谁到我面前听令，或者在这儿下指令。",
            ])
            : activeScene.id === "office"
              ? pickLine([
                "嗯，我在二楼办公室喝茶。说吧，派给谁、干什么？",
                "点谁谁上楼听令，或者直接在这儿下指令，我安排。",
                "坐镇二楼，运筹帷幄。指令下达，我盯着办。",
              ])
              : pickLine([
                "嗯，沙滩上喝茶看海。说吧，派给谁、干什么？",
                "海风舒服，指令照下，我安排。",
              ]);
        if (elapsed >= chairman.pointUntil) sayChairman(line, 4.6);
        tapRef.current({ kind: "chairman", key: "chairman", name: "董事长 MuTu", line });
        return;
      }
      if (tapKind === "fish" && tapKey) {
        const fish = fishCrew.find((f) => f.spec.key === tapKey);
        if (!fish) return;
        playTone("fish");
        fish.reactUntil = elapsed + 0.9;
        const line = pickLine(fish.spec.lines);
        setPetBubble(fish, line, fish.spec.height + 0.85, elapsed + 4.2);
        spawnBurst(
          fish.root.position.clone().add(new THREE.Vector3(0, fish.spec.height * 0.62, 0.15)),
          [fish.spec.body, "#7dd3fc", "#ffffff"], 16, true,
        );
        spawnRipple(fish.root.position, fish.spec.body);
        tapRef.current({ kind: "fish", key: tapKey, name: fish.spec.name, line });
        return;
      }
      if (tapKind === "bear") {
        playTone("bear");
        bear.reactUntil = elapsed + 1.6;
        bear.state = "pause";
        bear.timer = Math.max(bear.timer, 2.2);
        bear.root.rotation.y = Math.atan2(
          camera.position.x - bear.root.position.x,
          camera.position.z - bear.root.position.z,
        );
        const line = pickLine(BEAR_INFO.lines);
        setPetBubble(bear, line, 2.85, elapsed + 4.2);
        spawnBurst(
          bear.root.position.clone().add(new THREE.Vector3(0, 1.5, 0)),
          ["#e3b83c", "#c8553d", "#ffffff"], 16, true,
        );
        spawnRipple(bear.root.position, "#e3b83c");
        tapRef.current({ kind: "bear", key: BEAR_INFO.key, name: BEAR_INFO.name, line });
        return;
      }
      if (doorId) {
        const door = extras.doors.find((d) => d.id === doorId);
        if (!door) return;
        if (hit) focusOn(hit.point.clone().add(new THREE.Vector3(0, 0.3, 0)));
        playTone("door");
        door.open = !door.open;
        door.target = door.open ? door.openAngle : 0;
        door.manualHoldUntil = elapsed + 6;
        if (hit) {
          spawnBurst(hit.point.clone().add(new THREE.Vector3(0, 0.25, 0)), ["#f0cf82", "#ffffff"], 8);
          spawnRipple(new THREE.Vector3(hit.point.x, hit.point.y > 1.4 ? FLOOR2_Y : 0, hit.point.z), "#a08c5f");
        }
        return;
      }
      // 点地面引导走动在 onPointerUp 处理，这里只管人物/门
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const before = desiredRadius;
      desiredRadius *= Math.exp(e.deltaY * 0.0016);
      clampDesired();
      if (desiredRadius < before) {
        const point = pickPoint({ x: e.clientX, y: e.clientY });
        if (point) {
          const k = clamp(1 - desiredRadius / before, 0, 0.45);
          if (!focusPoint) focusPoint = desiredTarget.clone();
          focusPoint.lerp(clampTarget(point.add(new THREE.Vector3(0, 0.3, 0))), k);
          desiredTarget.copy(focusPoint);
        }
      }
      userZoomed = true;
      vel.radius = 0;
    };
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    const onDblClick = (e: MouseEvent) => {
      if (performance.now() - lastToggleAt < 700) return;
      // 双击人物只对话（pointerup 已处理），绝不放大缩小
      if (classifyTap({ x: e.clientX, y: e.clientY }).kind === "character") return;
      pendingTap = null;
      toggleZoom({ x: e.clientX, y: e.clientY });
    };
    el.addEventListener("dblclick", onDblClick);

    const resize = () => {
      const w = mount.clientWidth || 360;
      const h = mount.clientHeight || 380;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (!userZoomed && stateRef.current.viewMode === "panorama") {
        desiredRadius = panoramaRadius();
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    /* 场景切换（注册表驱动）：环境显隐 + 董事长落位 + 全员按新坐标表重新落位 */
    const applyScene = (def: SceneDef) => {
      activeScene = def;
      const isOffice = def.id === "office";
      for (const obj of officeObjects) obj.visible = isOffice;
      for (const entry of extras.pointLights) entry.light.visible = isOffice;
      beachGroup.visible = !isOffice && beachState === "ready";
      chairman.root.position.set(def.chairmanPos.x, def.chairmanPos.y, def.chairmanPos.z);
      chairman.root.rotation.y = isOffice ? chairman.homeHeading : 0.25;
      resetChairmanForScene(def);
      activeGreets.length = 0;
      guideMarker.visible = false;
      guideKey = null;
      pendingSocial = null;
      for (const rig of rigs.values()) { rig.greetUntil = 0; rig.bubbleLift = 0.36; }
      claimed.clear();
      for (const rig of rigs.values()) {
        const status = stateRef.current.members.find((m) => m.key === rig.key)?.status ?? "idle";
        if (status === "working" || status === "thinking") {
          goTo(rig, deskSpot(rig, status), "desk", true);
          applyPoseClip(rig, status);
        } else if (status === "rest") {
          goTo(rig, def.restSpot, "rest", true);
        } else {
          chooseLeisure(rig, true);
        }
      }
      resetView();
      resize();
      if (!isOffice && def.glbUrl && beachState === "idle") {
        beachState = "loading";
        setSceneLoad(`${def.emoji} ${def.label}场景加载中…`);
        new GLTFLoader().loadAsync(def.glbUrl).then((gltf) => {
          const model = gltf.scene;
          model.scale.setScalar(def.glbScale);
          model.position.y = def.glbY;
          model.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
          });
          beachGroup.add(model);
          /* 提取沙滩实体障碍（瞭望塔/小屋/冲浪板/旗杆座等），走路绕行不穿模型；
             地面/海水等大面积薄片按尺寸过滤掉 */
          beachGroup.updateMatrixWorld(true);
          const extracted: Obstacle[] = [];
          const seen = new Set<string>();
          beachGroup.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            const boundsBox = new THREE.Box3().setFromObject(mesh);
            const size = boundsBox.getSize(new THREE.Vector3());
            if (size.x < 0.25 || size.z < 0.25 || size.x > 3.2 || size.z > 3.2) return;
            if (size.y < 0.28 || boundsBox.min.y > 0.55 || boundsBox.max.y < 0.35) return;
            const key = [boundsBox.min.x, boundsBox.max.x, boundsBox.min.z, boundsBox.max.z]
              .map((v) => Math.round(v * 10)).join(",");
            if (seen.has(key)) return;
            seen.add(key);
            extracted.push({
              kind: "box",
              minX: boundsBox.min.x, maxX: boundsBox.max.x,
              minZ: boundsBox.min.z, maxZ: boundsBox.max.z,
            });
          });
          beachObstacles = extracted;
          beachState = "ready";
          if (activeScene.id === def.id) {
            beachGroup.visible = true;
            setSceneLoad("");
          }
        }).catch(() => {
          beachState = "error";
          // 加载失败不留空场：办公室环境先顶上，并明说
          if (activeScene.id === def.id) {
            for (const obj of officeObjects) obj.visible = true;
            setSceneLoad("⚠️ 沙滩场景模型加载失败，已暂显办公室，点「办公室」再切回可重试");
            beachState = "idle";
          }
        });
      } else if (!isOffice && beachState === "loading") {
        setSceneLoad(`${def.emoji} ${def.label}场景加载中…`);
      } else {
        setSceneLoad("");
      }
      publishActivities();
    };

    let appliedTheme: SceneTheme | null = null;
    const applyTheme = (theme: SceneTheme) => {
      const night = theme === "night";
      room.hemi.intensity = night ? 0.34 : 0.95;
      room.hemi.color.set(night ? "#8fb4ff" : "#fffaf0");
      room.sun.intensity = night ? 0.38 : 2.1;
      room.sun.color.set(night ? "#93b8ff" : "#fff1d6");
      room.fill.intensity = night ? 0.2 : 0.5;
      scene.environmentIntensity = night ? 0.12 : 0.32;
      renderer.toneMappingExposure = night ? 1.0 : 1.05;
      for (const mat of room.windowMats) {
        mat.map = (night ? mat.userData.night : mat.userData.day) as THREE.Texture;
        mat.needsUpdate = true;
      }
      for (const mat of room.pendantMats) mat.emissiveIntensity = night ? 1.15 : 0.22;
      for (const mat of room.glowMats) mat.opacity = night ? 0.5 : 0;
      room.signMat.color.set(night ? "#f0cf82" : "#3d434c");
      // 自动暗黑亮灯：入夜各房间/办公室/会议室灯光自动亮起
      for (const mat of extras.lightMats) mat.emissiveIntensity = night ? 1.6 : 0.25;
      for (const entry of extras.pointLights) {
        entry.light.intensity = night ? entry.night : entry.day;
      }
    };

    const clock = new THREE.Clock();
    let raf = 0;
    let screenTimer = 0;
    let frameCount = 0;
    let rafParity = 0;
    let frameTimeSum = 0;
    let degraded = false;
    let lastZoomLevel = 1;
    let stageVisible = true;
    const visibilityObserver = new IntersectionObserver(
      (entries) => { stageVisible = entries[0]?.isIntersecting ?? true; },
      { threshold: 0.02 },
    );
    visibilityObserver.observe(mount);
    let lastFrameAt = 0;
    const animate = (nowMs = 0) => {
      raf = requestAnimationFrame(animate);
      if (nowMs - lastFrameAt < 33) return; // 30fps 上限，稳字当头
      lastFrameAt = nowMs;
      rafParity += 1;
      if (lowPower && rafParity % 2 === 1) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.1); // 低帧率设备也跟上真实时间
      if (!stageVisible || document.hidden) return;
      if (!degraded && frameCount < 240) {
        frameCount += 1;
        frameTimeSum += rawDt;
        if (frameCount === 120 && frameTimeSum / frameCount > 0.04) {
          degraded = true;
          renderer.setPixelRatio(1);
          room.sun.castShadow = false;
          resize();
        }
      }
      const t = clock.elapsedTime;
      elapsed = t;
      const { members: current, selectedKey: selected, viewMode: mode, sceneTheme: theme, sceneId: wantScene } = stateRef.current;
      if (theme !== appliedTheme) { appliedTheme = theme; applyTheme(theme); }
      if (wantScene !== activeScene.id) applyScene(sceneById(wantScene));
      const statusByKey = new Map(current.map((m) => [m.key, m.status]));
      const amp = reduced ? 0.3 : 1;

      /* 状态 -> 行为 */
      for (const rig of rigs.values()) {
        const status = statusByKey.get(rig.key) ?? "idle";
        const want: Rig["category"] =
          status === "working" || status === "thinking" ? "desk"
          : status === "rest" ? "rest" : "leisure";
        if (rig.category !== "summon" && rig.category !== "guide" && want !== rig.category) {
          rig.reactUntil = 0;
          if (want === "desk") goTo(rig, deskSpot(rig, status), "desk");
          else if (want === "rest") {
            const rest = activeScene.restSpot;
            const restFree = !claimed.has(rest.id) || claimed.get(rest.id) === rig.key;
            const fallback = activeScene.leisureSpots[0]!;
            goTo(rig, restFree ? rest : { ...fallback, pose: "rest" as Pose }, "rest");
          } else chooseLeisure(rig);
        } else if (want === "desk" && rig.phaseState === "acting") {
          const spot = deskSpot(rig, status);
          if (rig.label !== spot.label) {
            rig.label = spot.label;
            setBubble(rig, spot.bubble);
            applyPoseClip(rig, status);
            publishActivities();
          }
        }

        /* 移动（打招呼时先停下，转身面向对方） */
        if (t < rig.greetUntil) {
          rig.root.rotation.y = dampAngle(rig.root.rotation.y, rig.greetHeading, 7, dt);
        } else if (rig.phaseState === "walking" && rig.path.length > 0) {
          const target = rig.path[0]!;
          const dx = target.x - rig.root.position.x;
          const dz = target.z - rig.root.position.z;
          const dist = Math.hypot(dx, dz);
          const onStairs = activeScene.id === "office"
            && Math.abs(rig.root.position.x - STAIR_X) < 0.45
            && rig.root.position.z < 1.75 && rig.root.position.z > -2.95
            && Math.abs(target.y - rig.root.position.y) > 0.02;
          const speed = (onStairs ? 1.02
            : rig.category === "summon" ? 2.35
            : rig.category === "guide" ? 2.05
            : rig.category === "leisure" ? 1.3 : 1.85) * (reduced ? 0.8 : 1);
          if (dist < 0.09) {
            rig.path.shift();
            if (rig.path.length === 0) {
              rig.phaseState = "acting";
              if (rig.targetSpot) {
                rig.actTimer = rig.category === "leisure" ? 13 + Math.random() * 15
                  : rig.category === "summon" ? 150
                  : rig.category === "guide" ? 9 : 9999;
                rig.root.position.y = rig.targetSpot.y ?? 0;
                rig.label = rig.targetSpot.label;
                setBubble(rig, rig.targetSpot.bubble);
                if (rig.category === "guide" && guideKey === rig.key) {
                  // 点地引导到达：标记换「已到达」，头顶气泡汇报
                  guideArrow.visible = false;
                  guideArrived.visible = true;
                  guideHideAt = t + 2.8;
                  sayBubble(rig, "✓ 已到达，董事长！请下指令。", 4.2);
                  guideRef.current(`${rig.name} 已到达指定位置`);
                  spawnRipple(rig.root.position, rig.color);
                  // 走近某位同事：互相气泡招呼 + 弹出对方对话卡
                  if (t >= guideArriveCooldownUntil) {
                    const near = [...rigs.values()].find((other) =>
                      other !== rig
                      && Math.abs(other.root.position.y - rig.root.position.y) < 0.4
                      && Math.hypot(other.root.position.x - rig.root.position.x,
                        other.root.position.z - rig.root.position.z) < 1.9);
                    if (near) {
                      guideArriveCooldownUntil = t + 20;
                      sayBubble(near, `👋 ${rig.name}，你来啦！最近忙什么？`, 4.6);
                      tapRef.current({
                        kind: "member", key: near.key, name: near.name,
                        line: `董事长，${rig.name} 走到我身边了。有什么要交代的？`,
                      });
                    }
                  }
                }
              } else {
                rig.actTimer = 2.5 + Math.random() * 3;
                rig.label = "散步中";
              }
              applyPoseClip(rig, status);
              publishActivities();
            }
          } else {
            /* 让路避让：迎面相遇减速 + 侧身错开，同向保持距离，
               绕开同事/熊哥/鱼鱼迎宾角，绝不直接穿过去 */
            let vx = dx / dist;
            let vz = dz / dist;
            let speedScale = 1;
            const obstacles: { x: number; z: number; r: number }[] = [];
            for (const other of rigs.values()) {
              if (other !== rig && Math.abs(other.root.position.y - rig.root.position.y) < 0.4) {
                obstacles.push({ x: other.root.position.x, z: other.root.position.z, r: 1.05 });
              }
            }
            if (Math.abs(chairman.root.position.y - rig.root.position.y) < 0.5) {
              obstacles.push({ x: chairman.root.position.x, z: chairman.root.position.z, r: 1.0 });
            }
            if (activeScene.id === "office" && rig.root.position.y < 0.4) {
              obstacles.push({ x: bear.root.position.x, z: bear.root.position.z, r: 1.0 });
              for (const fish of fishCrew) {
                obstacles.push({ x: fish.root.position.x, z: fish.root.position.z, r: 0.62 });
              }
            }
            for (const ob of obstacles) {
              const ox = rig.root.position.x - ob.x;
              const oz = rig.root.position.z - ob.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.001 && od < ob.r) {
                const push = onStairs ? 0 : ((ob.r - od) / ob.r) * (rig.category === "leisure" ? 1.9 : 0.3);
                vx += (ox / od) * push;
                vz += (oz / od) * push;
                const ahead = (-ox / od) * (dx / dist) + (-oz / od) * (dz / dist);
                if (ahead > 0.45) {
                  // 正前方有人：先减速让行，闲逛的让赶路的
                  const yieldMore = rig.category === "leisure" ? 0.3 : 0.85;
                  speedScale = Math.min(speedScale,
                    clamp((od - 0.45) / 0.7, yieldMore, 1));
                }
              }
            }
            const vlen = Math.hypot(vx, vz) || 1;
            // 人性化：大转弯先转身对准再迈步，不横着漂移
            const wantHeading = Math.atan2(vx, vz);
            let headingDiff = Math.abs(wantHeading - rig.root.rotation.y) % (Math.PI * 2);
            if (headingDiff > Math.PI) headingDiff = Math.PI * 2 - headingDiff;
            if (headingDiff > 1.15) speedScale = 0;
            else if (headingDiff > 0.55) speedScale *= 0.45;
            const step = Math.min(dist, speed * speedScale * dt);
            rig.root.position.x += (vx / vlen) * step;
            rig.root.position.z += (vz / vlen) * step;
            rig.root.position.y += (target.y - rig.root.position.y) * Math.min(1, step / dist);
            rig.root.rotation.y = dampAngle(rig.root.rotation.y, Math.atan2(vx, vz), 9, dt);
            rig.stuckTimer += dt;
            if (rig.stuckTimer >= 1.1) {
              const moved = Math.hypot(
                rig.root.position.x - rig.stuckAnchor.x,
                rig.root.position.z - rig.stuckAnchor.z);
              rig.stuckTimer = 0;
              rig.stuckAnchor = { x: rig.root.position.x, z: rig.root.position.z };
              if (moved < 0.05) {
                rig.stuckCount += 1;
                if (rig.targetSpot) {
                  rig.path = buildPath(rig.root.position.clone(), rig.targetSpot,
                    activeScene.id !== "office",
                    rig.targetSpot.id.startsWith("social-") || rig.targetSpot.id.startsWith("guide-"));
                } else if (rig.path.length > 1) {
                  rig.path.shift();
                }
                if (rig.category === "summon" && rig.stuckCount >= 3 && rig.targetSpot) {
                  const rescue = activeScene.id === "office"
                    ? (rig.root.position.y < 0.4
                      ? { x: -5.78, y: 0, z: 1.72 }
                      : { x: STAIR_TOP.x, y: FLOOR2_Y, z: STAIR_TOP.z })
                    : null;
                  if (rescue) {
                    rig.root.position.set(rescue.x, rescue.y, rescue.z);
                    rig.path = buildPath(rig.root.position.clone(), rig.targetSpot,
                      activeScene.id !== "office", false);
                    rig.stuckCount = 0;
                    setBubble(rig, "🫡 马上到董事长面前！");
                  }
                } else if (rig.stuckCount >= 2) {
                  // 侧步绕开堵点再继续（左右交替）；侧步点必须不穿墙/家具才用
                  const side = rig.stuckCount % 2 === 0 ? 1 : -1;
                  const floorObs = activeScene.id !== "office" ? beachObstacles
                    : rig.root.position.y > 1.8 ? OFFICE_OBSTACLES_F2
                    : rig.root.position.y < 0.4 ? OFFICE_OBSTACLES_F1 : [];
                  for (const s of [side, -side]) {
                    const cand = {
                      x: clamp(rig.root.position.x - (dz / dist) * s * 0.75, -activeScene.bounds.x, activeScene.bounds.x),
                      z: clamp(rig.root.position.z + (dx / dist) * s * 0.75, activeScene.bounds.zMin, activeScene.bounds.zMax),
                    };
                    if (!segmentBlocked(rig.root.position, cand, floorObs, 0.12)) {
                      rig.path.unshift(new THREE.Vector3(cand.x, rig.root.position.y, cand.z));
                      break;
                    }
                  }
                  setBubble(rig, rig.category === "summon" ? "🫡 绕一下，马上到！" : "🚶 绕一下");
                }
              } else {
                rig.stuckCount = 0;
              }
            }
          }
        } else if (rig.phaseState === "acting") {
          rig.root.rotation.y = dampAngle(rig.root.rotation.y, rig.finalHeading, 5, dt);
          if (rig.reactUntil > 0 && t >= rig.reactUntil) {
            rig.reactUntil = 0;
            if (rig.targetSpot) {
              rig.finalHeading = rig.targetSpot.heading;
              setBubble(rig, rig.targetSpot.bubble);
            }
            applyPoseClip(rig, status);
          }
          if (rig.category === "summon") {
            rig.actTimer -= dt;
            if (rig.actTimer <= 0) {
              // 等太久没指令，下楼回岗位/休闲（状态机下一帧接管）
              rig.category = "none";
              setBubble(rig, activeScene.id === "office" ? "🚶 先下楼待命" : "🚶 先回沙滩待命");
            }
          }
          if (rig.category === "guide") {
            rig.actTimer -= dt;
            if (rig.actTimer <= 0) {
              // 到达后待一会儿，状态机接管回休闲/休息
              rig.category = "none";
              if (guideKey === rig.key) { guideMarker.visible = false; guideKey = null; }
            }
          }
          if (rig.category === "leisure") {
            rig.actTimer -= dt;
            if (rig.actTimer <= 0) {
              if (!rig.targetSpot && rig.wanderLeft > 0) {
                rig.wanderLeft -= 1;
                const [wx, wz] = activeScene.wanderPoints[Math.floor(Math.random() * activeScene.wanderPoints.length)]!;
                rig.path = buildPath(rig.root.position.clone(), { x: wx, z: wz }, activeScene.id !== "office", true);
                rig.phaseState = "walking";
                rig.label = "散步中";
                setBubble(rig, "🚶 散步");
                setClip(rig, "Walk", { loop: true, timeScale: 0.95 });
                publishActivities();
              } else {
                chooseLeisure(rig);
              }
            }
          }
        }
        rig.root.position.x = clamp(rig.root.position.x, -activeScene.bounds.x, activeScene.bounds.x);
        rig.root.position.z = clamp(rig.root.position.z, activeScene.bounds.zMin, activeScene.bounds.zMax);
        // 跑步机高度 / 二楼高度（走路时 y 由路径插值，不在这里拉扯）
        if (rig.phaseState === "acting") {
          const restY = rig.targetPose === "treadmill" ? 0.155 : (rig.targetSpot?.y ?? 0);
          rig.root.position.y = damp(rig.root.position.y, restY, 8, dt);
        }
        // 步态起伏：走路轻弹、上楼梯一步一级带起伏，停下回落
        if (rig.model) {
          const walkingNow = rig.phaseState === "walking" && t >= rig.greetUntil;
          const bob = walkingNow && !reduced
            ? Math.abs(Math.sin(t * (rig.category === "summon" ? 11 : 8.5) + rig.phase)) * 0.032
            : 0;
          rig.model.position.y = MODEL_GROUND_Y * MODEL_SCALE + bob;
        }
        // 点击挤压回弹
        if (rig.model) {
          if (t < rig.squashUntil && !reduced) {
            const f = Math.sin(((rig.squashUntil - t) / 0.45) * Math.PI);
            rig.model.scale.set(0.92 * (1 + f * 0.07), 0.92 * (1 - f * 0.1), 0.92 * (1 + f * 0.07));
          } else if (rig.model.scale.y !== 0.92) {
            rig.model.scale.setScalar(0.92);
          }
        }

        /* 骨骼动画 + 道具 + 铭牌高度 */
        rig.mixer?.update(dt * amp + dt * (1 - amp) * 0.4);
        const acting = rig.phaseState === "acting";
        rig.book.visible = acting && (rig.targetPose === "read" || rig.targetPose === "sofaRead" || rig.targetPose === "pod");
        const plateY = rig.seated && acting ? 1.78 : 1.95;
        rig.nameplate.position.y = damp(rig.nameplate.position.y, plateY, 6, dt);
        // 对话气泡到期：恢复排队中的状态气泡
        if (rig.bubbleHoldUntil > 0 && t >= rig.bubbleHoldUntil) {
          rig.bubbleHoldUntil = 0;
          const restore = rig.pendingBubble || rig.targetSpot?.bubble || "";
          rig.pendingBubble = "";
          if (restore) setBubble(rig, restore, true);
        }
        if (rig.bubble) {
          rig.bubble.position.y = rig.nameplate.position.y + rig.bubbleLift + Math.sin(t * 2.1 + rig.phase) * 0.03 * amp;
        }
        // 近景放大时铭牌/气泡按镜头距离缩小，不糊脸；全景保持原大小
        const spriteScale = clamp(orbit.radius / 10, 0.34, 1);
        for (const sprite of [rig.nameplate, rig.bubble]) {
          const base = sprite?.userData.baseScale as { x: number; y: number } | undefined;
          if (sprite && base) sprite.scale.set(base.x * spriteScale, base.y * spriteScale, 1);
        }
        const isSelected = rig.key === selected;
        rig.ring.material.color.set(STATUS_COLOR[status]);
        rig.disc.material.color.set(STATUS_COLOR[status]);
        rig.ring.material.opacity = isSelected ? 1 : 0.55;
        const pulse = isSelected && !reduced ? 1 + Math.sin(t * 4) * 0.1 : 1;
        rig.ring.scale.setScalar(pulse);
        rig.disc.scale.setScalar(pulse);
      }

      /* 个人空间：不重叠不穿模（坐着的人不动，走动的人绕开） */
      const rigList = [...rigs.values()];
      for (let i = 0; i < rigList.length; i++) {
        for (let j = i + 1; j < rigList.length; j++) {
          const a = rigList[i]!;
          const b = rigList[j]!;
          if (Math.abs(a.root.position.y - b.root.position.y) > 0.4) continue;
          const dx = b.root.position.x - a.root.position.x;
          const dz = b.root.position.z - a.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.001 && dist < 0.62) {
            const overlap = 0.62 - dist;
            const aMoves = a.phaseState === "walking" && t >= a.greetUntil && a.category !== "summon";
            const bMoves = b.phaseState === "walking" && t >= b.greetUntil && b.category !== "summon";
            const share = aMoves && bMoves ? 0.5 : 1;
            if (aMoves) {
              a.root.position.x -= (dx / dist) * overlap * share;
              a.root.position.z -= (dz / dist) * overlap * share;
            }
            if (bMoves) {
              b.root.position.x += (dx / dist) * overlap * share;
              b.root.position.z += (dz / dist) * overlap * share;
            }
          }
        }
      }
      /* 董事长个人空间：走动的成员绕开，绝不从董事长身上穿过去 */
      for (const rig of rigList) {
        if (Math.abs(rig.root.position.y - chairman.root.position.y) > 0.5) continue;
        if (rig.phaseState !== "walking" || t < rig.greetUntil) continue;
        const dx = rig.root.position.x - chairman.root.position.x;
        const dz = rig.root.position.z - chairman.root.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.001 && dist < 0.66) {
          rig.root.position.x += (dx / dist) * (0.66 - dist);
          rig.root.position.z += (dz / dist) * (0.66 - dist);
        }
      }
      /* 家具硬碰撞兜底：避人推偏也绝不穿桌椅/白板/绿植/栏杆 */
      for (const rig of rigList) {
        if (rig.phaseState !== "walking" || t < rig.greetUntil) continue;
        const next = rig.path[0];
        if (next && Math.abs(next.y - rig.root.position.y) > 0.3) continue; // 上下楼梯段
        // 楼梯通道豁免：转弯点/台阶航点贴书柜碰撞盒，硬推会与到达阈值死循环卡死
        if (activeScene.id === "office" && next && next.x < -5.3 && next.z < 1.95 && next.z > -2.95) continue;
        const finalTarget = rig.targetSpot ?? rig.path[rig.path.length - 1] ?? null;
        if (activeScene.id !== "office") {
          if (beachObstacles.length > 0) {
            resolveCollision(rig.root.position, beachObstacles, 0.16, finalTarget);
          }
        } else if (rig.root.position.y > 1.8) {
          resolveCollision(rig.root.position, OFFICE_OBSTACLES_F2, 0.16, finalTarget);
        } else if (rig.root.position.y < 0.4) {
          resolveCollision(rig.root.position, OFFICE_OBSTACLES_F1, 0.16, finalTarget);
        }
      }
      updateEncounters(t);

      /* 点成员卡召唤上楼 */
      {
        const summon = stateRef.current.summonEvent;
        if (summon && summon.nonce !== lastSummonNonce) {
          lastSummonNonce = summon.nonce;
          summonMember(summon.key);
          const rig = rigs.get(summon.key);
          if (rig) {
            sayBubble(rig, activeScene.id === "office" && chairman.root.position.y > 1
              ? "收到，我这就上楼到董事长面前听令。"
              : "收到，我这就到董事长面前听令。", 4.2);
          }
        }
        // 对话卡回复 → 头顶气泡
        const bubbleEv = stateRef.current.bubbleEvent;
        if (bubbleEv && bubbleEv.nonce !== lastBubbleNonce) {
          lastBubbleNonce = bubbleEv.nonce;
          const rig = rigs.get(bubbleEv.key);
          if (rig) {
            sayBubble(rig, bubbleEv.text, 5);
          } else if (bubbleEv.key === "chairman") {
            chairman.reactUntil = t + 3;
            chairmanPauseUntil = Math.max(chairmanPauseUntil, t + 2.6);
            sayChairman(bubbleEv.text, 5);
          } else if (bubbleEv.key === "bear") {
            setPetBubble(bear, bubbleEv.text, 2.85, t + 4.6);
          } else {
            const fish = fishCrew.find((f) => f.spec.key === bubbleEv.key);
            if (fish) setPetBubble(fish, bubbleEv.text, fish.spec.height + 0.85, t + 4.6);
          }
        }
        // 缩放按钮
        const zoomEv = stateRef.current.zoomEvent;
        if (zoomEv && zoomEv.nonce !== lastZoomNonce) {
          lastZoomNonce = zoomEv.nonce;
          zoomStep(zoomEv.action);
        }
        // 点地标记动画：箭头上下跳、光圈呼吸、到达后自动消失
        if (guideMarker.visible) {
          guideArrow.position.y = 1.0 + Math.abs(Math.sin(t * 4.2)) * 0.26;
          const pulse = 1 + Math.sin(t * 4.2) * 0.12;
          guideRing.scale.setScalar(pulse);
          guideDisc.scale.setScalar(pulse);
          if (guideHideAt > 0 && t >= guideHideAt) {
            guideMarker.visible = false;
            guideHideAt = 0;
          }
        }
        // 董事长/鱼鱼/熊哥铭牌气泡近景缩放
        const spriteScale = clamp(orbit.radius / 10, 0.34, 1);
        for (const sprite of [chairman.rig.nameplate, chairman.bubble, bear.bubble,
          ...fishCrew.map((f) => f.bubble)]) {
          const base = sprite?.userData.baseScale as { x: number; y: number } | undefined;
          if (sprite && base) sprite.scale.set(base.x * spriteScale, base.y * spriteScale, 1);
        }
      }

      /* 董事长：自主进化状态机（喝茶/雪茄/踱步/下楼视察/回座）；
         派指令时停下指人发话，巡视中也不耽误下令 */
      {
        const ev = stateRef.current.dispatchEvent;
        if (ev && ev.nonce !== lastDispatchNonce) {
          lastDispatchNonce = ev.nonce;
          for (const r of rigs.values()) if (r.category === "summon") r.category = "none";
          chairman.pointUntil = t + 4.6;
          chairman.pointKey = ev.via === "manager" ? "muse" : ev.key;
          chairmanPauseUntil = Math.max(chairmanPauseUntil, t + 3.2);
          const targetName = current.find((m) => m.key === ev.key)?.name ?? "";
          const shortTask = ev.task.length > 15 ? `${ev.task.slice(0, 15)}…` : ev.task;
          sayChairman(ev.via === "manager"
            ? `Muse，安排一下：${shortTask}`
            : `${targetName}，${shortTask}`, 4.6);
        }
        updateChairman(t, dt, amp);
      }

      /* 鱼鱼小队：摇摆 + 眨眼 + 点击弹跳 */
      for (const fish of fishCrew) {
        const reacting = t < fish.reactUntil;
        const bounce = reacting && !reduced
          ? Math.abs(Math.sin(((fish.reactUntil - t) / 0.9) * Math.PI * 2)) * 0.22 : 0;
        fish.body.position.y = bounce + Math.sin(t * 1.7 + fish.phase) * 0.018 * amp;
        fish.body.rotation.z = Math.sin(t * 1.45 + fish.phase) * (reacting ? 0.16 : 0.045) * amp;
        fish.body.rotation.y = Math.sin(t * 0.6 + fish.phase) * 0.14 * amp;
        const squash = reacting && !reduced ? 1 + Math.sin(((fish.reactUntil - t) / 0.9) * Math.PI) * 0.08 : 1;
        fish.body.scale.set(squash, 2 - squash > 0 ? 1 / squash : 1, squash);
        const blink = (t * 0.45 + fish.phase) % 3.4 < 0.09 ? 0.12 : 1;
        for (const eye of fish.eyes) eye.scale.y = damp(eye.scale.y, blink, 26, dt);
        if (fish.bubble && t >= fish.bubbleUntil) clearPetBubble(fish);
        if (fish.bubble) fish.bubble.position.y = fish.spec.height + 0.85 + Math.sin(t * 2.6 + fish.phase) * 0.03 * amp;
      }

      /* 熊哥巡逻：走走停停，点击秀肌肉 */
      {
        const reacting = t < bear.reactUntil;
        if (bear.state === "walk" && !reacting) {
          // 沿 A* 路径点逐个走，绕开家具；人群避让只做微调
          const waypoint = bear.path[0] ?? bear.target;
          const dx = waypoint.x - bear.root.position.x;
          const dz = waypoint.z - bear.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.14) {
            bear.path.shift();
            if (bear.path.length === 0) {
              bear.state = "pause";
              bear.timer = 3 + Math.random() * 5;
            }
          } else {
            // 巡逻避人：前方有人减速绕开，不撞人不穿人
            let vx = dx / dist;
            let vz = dz / dist;
            let speedScale = 1;
            const bearAvoid = [...rigs.values()].map((r) => r.root.position);
            if (chairman.root.position.y < 0.5) bearAvoid.push(chairman.root.position);
            for (const personPos of bearAvoid) {
              if (personPos.y > 0.4) continue;
              const ox = bear.root.position.x - personPos.x;
              const oz = bear.root.position.z - personPos.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.001 && od < 1.15) {
                const push = ((1.15 - od) / 1.15) * 2.1;
                vx += (ox / od) * push;
                vz += (oz / od) * push;
                const ahead = (-ox / od) * (dx / dist) + (-oz / od) * (dz / dist);
                if (ahead > 0.4) speedScale = Math.min(speedScale, clamp((od - 0.5) / 0.7, 0.25, 1));
              }
            }
            const vlen = Math.hypot(vx, vz) || 1;
            const speed = 0.72 * speedScale * (reduced ? 0.7 : 1);
            bear.root.position.x += (vx / vlen) * Math.min(dist, speed * dt);
            bear.root.position.z += (vz / vlen) * Math.min(dist, speed * dt);
            resolveCollision(bear.root.position, OFFICE_OBSTACLES_F1, 0.28, bear.target);
            bear.root.rotation.y = dampAngle(bear.root.rotation.y, Math.atan2(vx, vz), 5, dt);
            bear.phase += dt * 6.4 * speedScale;
          }
        } else if (!reacting) {
          // 让路侧步：敬礼期间往旁边挪开，不挡道
          if (t < bear.saluteUntil) {
            const dx = bear.target.x - bear.root.position.x;
            const dz = bear.target.z - bear.root.position.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.05) {
              const step = Math.min(dist, 0.55 * dt);
              bear.root.position.x += (dx / dist) * step;
              bear.root.position.z += (dz / dist) * step;
            }
          }
          bear.timer -= dt;
          if (bear.timer <= 0 && t >= bear.saluteUntil) {
            const [wx, wz] = BEAR_WAYPOINTS[Math.floor(Math.random() * BEAR_WAYPOINTS.length)]!;
            setBearTarget(wx, wz);
          }
        }
        const walking = bear.state === "walk" && !reacting;
        bear.body.position.y = walking && !reduced ? Math.abs(Math.sin(bear.phase)) * 0.055 : 0;
        bear.body.rotation.z = walking ? Math.sin(bear.phase) * 0.045 * amp : 0;
        const armSwing = walking ? Math.sin(bear.phase) * 0.5 * amp : Math.sin(t * 1.3) * 0.05 * amp;
        const flex = reacting ? 2.35 : 0;
        const saluting = !reacting && t < bear.saluteUntil;
        /* 自主进化：熊哥停下时自己扶正墨镜 */
        if (!reacting && bear.state === "pause" && t >= bear.nextAdjustAt && t >= bear.saluteUntil) {
          bear.saluteUntil = t + 1.3;
          bear.nextAdjustAt = t + 42 + Math.random() * 20;
          setPetBubble(bear, "😎 墨镜扶正", 2.72, t + 2);
        }
        bear.shades.position.y = damp(bear.shades.position.y, saluting ? 0.075 : 0.1, 7, dt);
        bear.armL.rotation.x = damp(bear.armL.rotation.x, reacting ? -0.4 : armSwing, 9, dt);
        bear.armR.rotation.x = damp(bear.armR.rotation.x,
          reacting ? -0.4 : saluting ? -2.35 : -armSwing, 9, dt);
        bear.armL.rotation.z = damp(bear.armL.rotation.z, reacting ? -flex : -0.24, 9, dt);
        bear.armR.rotation.z = damp(bear.armR.rotation.z,
          reacting ? flex : saluting ? 0.55 : 0.24, 9, dt);
        bear.head.rotation.y = saluting ? 0 : Math.sin(t * 0.7) * 0.16 * amp;
        bear.head.rotation.x = reacting ? -0.22 : saluting ? 0.14 : 0;
        if (bear.bubble && t >= bear.bubbleUntil) clearPetBubble(bear);
        if (bear.bubble) bear.bubble.position.y = 2.85 + Math.sin(t * 2.4) * 0.03 * amp;
      }

      /* 门开关动画：有人走近自动开门让行，走远自动关；手动点门保持 6 秒 */
      for (const door of extras.doors) {
        if (door.autoOpen && t >= door.manualHoldUntil) {
          const near = rigList.some((rig) =>
            Math.abs(rig.root.position.y - door.cy) < 0.6
            && Math.hypot(rig.root.position.x - door.cx, rig.root.position.z - door.cz) < 1.2)
            || (door.cy < 0.6 && Math.hypot(bear.root.position.x - door.cx, bear.root.position.z - door.cz) < 1.2)
            || (Math.abs(chairman.root.position.y - door.cy) < 0.6
              && Math.hypot(chairman.root.position.x - door.cx, chairman.root.position.z - door.cz) < 1.2);
          door.open = near;
          door.target = near ? door.openAngle : 0;
        }
        door.angle = damp(door.angle, door.target, 7, dt);
        door.pivot.rotation.y = door.angle;
      }

      /* 粒子 + 涟漪 */
      for (let i = particles.length - 1; i >= 0; i--) {
        const particle = particles[i]!;
        particle.life += dt;
        if (particle.life >= particle.maxLife) {
          scene.remove(particle.mesh);
          particle.mesh.geometry.dispose();
          (particle.mesh.material as THREE.Material).dispose();
          particles.splice(i, 1);
          continue;
        }
        particle.vel.y -= 2.1 * dt;
        particle.mesh.position.addScaledVector(particle.vel, dt);
        particle.mesh.rotation.z += particle.spin * dt;
        const mat = particle.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = 1 - particle.life / particle.maxLife;
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i]!;
        ripple.life += dt;
        const f = ripple.life / 0.75;
        if (f >= 1) {
          scene.remove(ripple.mesh);
          ripple.mesh.geometry.dispose();
          ripple.mesh.material.dispose();
          ripples.splice(i, 1);
          continue;
        }
        ripple.mesh.scale.setScalar(1 + f * 3.4);
        ripple.mesh.material.opacity = 0.95 * (1 - f);
      }

      /* 场景动效 */
      const now = new Date();
      const sec = now.getSeconds() + now.getMilliseconds() / 1000;
      const min = now.getMinutes() + sec / 60;
      const hr = (now.getHours() % 12) + min / 60;
      room.clockSecond.rotation.z = -(sec / 60) * Math.PI * 2;
      room.clockMinute.rotation.z = -(min / 60) * Math.PI * 2;
      room.clockHour.rotation.z = -(hr / 12) * Math.PI * 2;
      const treadmillBusy = rigList.some((r) => r.phaseState === "acting" && r.targetPose === "treadmill");
      if (treadmillBusy) room.beltTexture.offset.y -= dt * 2.4;
      screenTimer -= dt;
      if (screenTimer <= 0) {
        screenTimer = lowPower ? 1.2 : 0.45;
        for (const screen of room.screens) {
          const status = statusByKey.get(screen.key);
          const active = status === "working" || status === "thinking";
          drawScreen(screen, t, active);
          screen.material.emissiveIntensity = active ? (theme === "night" ? 1.05 : 0.65) : theme === "night" ? 0.4 : 0.22;
        }
      }

      /* 相机：全景（可聚焦/放大/平移）/ 跟随选中成员；惯性滑行 + 阻尼跟随 */
      if (mode !== lastMode) {
        lastMode = mode;
        if (mode === "patrol") {
          focusPoint = null;
          savedView = null;
          desiredRadius = 6.4;
        } else {
          resetView();
          resize();
        }
      }
      if (mode === "patrol") {
        const rig = rigs.get(selected);
        if (rig) desiredTarget.set(rig.root.position.x, rig.root.position.y + 0.95, rig.root.position.z);
      } else if (focusPoint) {
        desiredTarget.copy(focusPoint);
      } else {
        desiredTarget.set(...activeScene.camTarget);
      }
      if (pointers.size === 0 && dt > 0) {
        const sliding = Math.abs(vel.theta) > 0.002 || Math.abs(vel.phi) > 0.002
          || Math.abs(vel.radius) > 0.01 || vel.pan.lengthSq() > 0.0004;
        if (sliding) {
          desiredOrbit.theta += vel.theta * dt;
          desiredOrbit.phi += vel.phi * dt;
          desiredRadius += vel.radius * dt;
          if (vel.pan.lengthSq() > 0.0004) {
            desiredTarget.addScaledVector(vel.pan, dt);
            if (focusPoint) focusPoint.addScaledVector(vel.pan, dt);
          }
          const decay = Math.exp(-3.4 * dt);
          vel.theta *= decay;
          vel.phi *= decay;
          vel.radius *= decay;
          vel.pan.multiplyScalar(decay);
          clampDesired();
          if (desiredOrbit.theta <= THETA_MIN || desiredOrbit.theta >= THETA_MAX) vel.theta = 0;
          if (desiredOrbit.phi <= PHI_MIN || desiredOrbit.phi >= PHI_MAX) vel.phi = 0;
          if (desiredRadius <= MIN_RADIUS || desiredRadius >= panoramaRadius()) vel.radius = 0;
        }
      }
      clampDesired();
      camTarget.lerp(desiredTarget, 1 - Math.exp(-6.5 * dt));
      orbit.theta = damp(orbit.theta, desiredOrbit.theta, 11, dt);
      orbit.phi = damp(orbit.phi, desiredOrbit.phi, 11, dt);
      orbit.radius = damp(orbit.radius, desiredRadius, 7, dt);
      camera.position.set(
        camTarget.x + orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta),
        camTarget.y + orbit.radius * Math.cos(orbit.phi),
        camTarget.z + orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta),
      );
      // 镜头不穿墙不钻地：位置钳在场景外壳内
      camera.position.x = clamp(camera.position.x, -9.5, 9.5);
      camera.position.y = clamp(camera.position.y, 0.42, 7.5);
      camera.position.z = clamp(camera.position.z, -4.35, 12);
      camera.lookAt(camTarget);
      // 放大倍率上报（按钮旁显示）+ 近景提高像素比看清细节、远景降载保稳定
      const level = Math.round((panoramaRadius() / Math.max(orbit.radius, 0.1)) * 10) / 10;
      if (Math.abs(level - lastZoomLevel) >= 0.1) {
        lastZoomLevel = level;
        zoomLevelRef.current(level);
      }
      if (!lowPower && !degraded) {
        const wantRatio = orbit.radius < 6.5
          ? Math.min(window.devicePixelRatio, 1.6)
          : Math.min(window.devicePixelRatio, 1.25);
        if (Math.abs(renderer.getPixelRatio() - wantRatio) > 0.01
          && Math.abs(orbit.radius - desiredRadius) < 0.4) {
          renderer.setPixelRatio(wantRatio);
          resize();
        }
      }
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      visibilityObserver.disconnect();
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("dblclick", onDblClick);
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else if (material) material.dispose();
      });
      pmrem.dispose();
      renderer.dispose();
      mount.removeChild(el);
    };
    // 场景只建一次，状态经 stateRef 实时读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative h-full w-full">
      <div
        ref={mountRef}
        className="h-full w-full"
        role="img"
        aria-label="两层 3D 办公室：捏合或双击可放大很多倍到人物近景，放大后拖动平移看细节；点空白地面出现箭头光圈，选中成员寻路绕障走过去；点人物气泡对话并上楼听令，点门开关"
      />
      {sceneLoad && (
        <p
          role="status"
          className="absolute bottom-10 left-3 rounded-full bg-[#0e5a7a]/90 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur"
        >
          {sceneLoad}
        </p>
      )}
      {loadedCount < 6 && (
        <p
          role="status"
          className="absolute bottom-10 left-3 rounded-full bg-[#2e333b]/90 px-3 py-1.5 text-xs font-semibold text-[#fffdf4] backdrop-blur"
        >
          角色加载中 {loadedCount}/6…
        </p>
      )}
    </div>
  );
}
