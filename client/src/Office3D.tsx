import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export type MemberStatus = "idle" | "thinking" | "working" | "rest";
export type SceneTheme = "day" | "night";

export interface OfficeMember {
  key: string;
  name: string;
  color: string;
  status: MemberStatus;
}

const STATUS_COLOR: Record<MemberStatus, string> = {
  idle: "#38bdf8",
  thinking: "#f59e0b",
  working: "#22c55e",
  rest: "#a78bfa",
};

// 工位：靠窗一排，队长居中。角色坐在桌子北侧面向镜头，派活才回来。
const DESK_X: Record<string, number> = {
  xiaohong: -4.6,
  xiaohei: -2.3,
  muse: 0,
  codex: 2.3,
  minis: 4.6,
};
const DESK_Z = -2.55;
const CHAIR_Z = -3.34;

type Pose =
  | "desk" | "read" | "sofaRead" | "rest" | "treadmill" | "yoga"
  | "dumbbell" | "coffee" | "whiteboard" | "window" | "pod" | "stand";

interface Spot {
  id: string;
  x: number;
  z: number;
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
  { id: "yoga", x: 3.02, z: 3.42, heading: -0.18, pose: "yoga", label: "拉伸运动中", bubble: "🧘 拉伸", walkLabel: "去运动", weight: 3 },
  { id: "dumbbell", x: 5.52, z: 3.62, heading: 0.18, pose: "dumbbell", label: "举哑铃中", bubble: "🏋️ 力量", walkLabel: "去运动", weight: 2 },
  { id: "coffee", x: 5.08, z: -0.82, heading: -0.55, pose: "coffee", label: "喝咖啡中", bubble: "☕ 咖啡", walkLabel: "去接咖啡", weight: 2 },
  { id: "water", x: 5.42, z: -2.1, heading: 0.65, pose: "coffee", label: "喝水中", bubble: "💧 喝水", walkLabel: "去喝水", weight: 1 },
  { id: "whiteboard", x: -5.5, z: 0.18, heading: -1.25, pose: "whiteboard", label: "看白板中", bubble: "📋 复盘", walkLabel: "去看白板", weight: 2 },
  { id: "pod", x: -5.82, z: -2.98, heading: 0.1, pose: "pod", label: "专注舱思考中", bubble: "💡 专注", walkLabel: "去专注舱", weight: 2 },
  { id: "window", x: -1.15, z: -3.98, heading: Math.PI, pose: "window", label: "窗边放空", bubble: "🌆 放空", walkLabel: "去窗边", weight: 1 },
];
const REST_SPOT: Spot = {
  id: "rest", x: -1.58, z: 3.48, heading: 0.02, pose: "rest",
  label: "沙发休息中", bubble: "💤 休息", walkLabel: "回休息区", weight: 1,
};
const WANDER_POINTS: [number, number][] = [
  [-3.4, 0.4], [-1.2, 1.15], [1.1, 0.35], [3.2, 1.2], [0.2, -0.85],
  [-4.3, -0.9], [4.35, -0.55], [1.9, 1.9], [-2.1, -0.7], [0.6, 2.15],
];
const INITIAL_SPOT: Record<string, string> = {
  muse: "read1", xiaohong: "treadmill", xiaohei: "wander",
  codex: "yoga", minis: "coffee",
};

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
  texture.anisotropy = 4;
  return { canvas, ctx, texture };
}

function pillSprite(text: string, opts: { bg: string; fg: string; dot?: string; fontPx?: number; height?: number }) {
  const fontPx = opts.fontPx ?? 40;
  const pad = 24;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return new THREE.Sprite();
  measure.font = `700 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  const textW = Math.ceil(measure.measureText(text).width);
  const dotW = opts.dot ? fontPx * 0.72 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = textW + pad * 2 + dotW;
  canvas.height = fontPx + pad * 1.25;
  const c = canvas.getContext("2d");
  if (!c) return new THREE.Sprite();
  c.shadowColor = "rgba(15,23,42,0.25)";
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
  c.font = `700 ${fontPx}px "PingFang SC", system-ui, sans-serif`;
  c.fillStyle = opts.fg;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, tx, canvas.height / 2 + 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  const height = opts.height ?? 0.3;
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1);
  sprite.renderOrder = 20;
  return sprite;
}

/* ---------------- 人物 ---------------- */

interface CharStyle {
  skin: string; hair: string; shirt: string; pants: string; shoe: string;
  hairStyle: "bun" | "cap" | "glasses" | "curly" | "ponytail";
}
const CHAR_STYLE: Record<string, CharStyle> = {
  muse: { skin: "#ffd9b8", hair: "#3b2f4a", shirt: "#7c5cff", pants: "#2e2a4a", shoe: "#ffffff", hairStyle: "bun" },
  xiaohong: { skin: "#ffcf9f", hair: "#26221f", shirt: "#e5484d", pants: "#334155", shoe: "#ffffff", hairStyle: "cap" },
  xiaohei: { skin: "#f2c49b", hair: "#171a21", shirt: "#31507e", pants: "#1f2937", shoe: "#e2e8f0", hairStyle: "glasses" },
  codex: { skin: "#c68863", hair: "#171310", shirt: "#0e9f6e", pants: "#263238", shoe: "#ffffff", hairStyle: "curly" },
  minis: { skin: "#ffe0bd", hair: "#6b3f22", shirt: "#f08c1e", pants: "#5b3a5e", shoe: "#fff7ed", hairStyle: "ponytail" },
};

interface Limb { shoulder: THREE.Group; elbow: THREE.Group }
interface Leg { hip: THREE.Group; knee: THREE.Group }

interface Rig {
  key: string;
  name: string;
  color: string;
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: Limb; armR: Limb;
  legL: Leg; legR: Leg;
  eyes: THREE.Mesh[];
  book: THREE.Group;
  mug: THREE.Group;
  dumbL: THREE.Group; dumbR: THREE.Group;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  bubble: THREE.Sprite | null;
  bubbleText: string;
  phase: number;
  walkPhase: number;
  sit: number;
  // 行为状态机
  category: "desk" | "leisure" | "rest" | "none";
  phaseState: "walking" | "acting";
  path: THREE.Vector3[];
  targetSpot: Spot | null;
  targetPose: Pose;
  finalHeading: number;
  actTimer: number;
  label: string;
  wanderLeft: number;
}

function buildCharacter(member: OfficeMember): Rig {
  const style = CHAR_STYLE[member.key] ?? CHAR_STYLE.muse!;
  const accent = new THREE.Color(member.color);
  const root = new THREE.Group();
  root.scale.setScalar(0.9);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.028, 10, 48),
    new THREE.MeshBasicMaterial({ color: STATUS_COLOR[member.status], transparent: true, opacity: 0.95 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.025;
  root.add(ring);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.44, 40),
    new THREE.MeshBasicMaterial({ color: STATUS_COLOR[member.status], transparent: true, opacity: 0.14, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.015;
  root.add(disc);

  const hips = new THREE.Group();
  hips.position.y = 0.82;
  root.add(hips);

  // 腿：髋 -> 大腿 -> 膝 -> 小腿 -> 鞋
  const makeLeg = (side: number): Leg => {
    const hip = new THREE.Group();
    hip.position.set(0.115 * side, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.24, 6, 16), std(style.pants, 0.75));
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.38;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.22, 6, 16), std(style.pants, 0.75));
    shin.position.y = -0.17;
    shin.castShadow = true;
    knee.add(shin);
    const shoe = rbox(0.14, 0.075, 0.26, 0.035, std(style.shoe, 0.45));
    shoe.position.set(0, -0.365, 0.045);
    const sole = rbox(0.145, 0.03, 0.27, 0.014, std(member.color, 0.5));
    sole.position.set(0, -0.4, 0.045);
    knee.add(shoe, sole);
    hip.add(knee);
    hips.add(hip);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // 躯干：毛衣 + 领口 + 胸前条纹
  const torso = new THREE.Group();
  hips.add(torso);
  const sweater = new THREE.Mesh(new THREE.CapsuleGeometry(0.285, 0.34, 8, 24), std(style.shirt, 0.72));
  sweater.scale.set(1, 1, 0.84);
  sweater.position.y = 0.3;
  sweater.castShadow = true;
  torso.add(sweater);
  const hem = cyl(0.27, 0.29, 0.1, std(style.shirt, 0.8), 24);
  hem.scale.z = 0.84;
  hem.position.y = 0.02;
  torso.add(hem);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.038, 10, 28), std("#ffffff", 0.6));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.585;
  torso.add(collar);
  const stripe = rbox(0.3, 0.055, 0.03, 0.02, std("#ffffff", 0.55));
  stripe.position.set(0, 0.4, 0.225);
  torso.add(stripe);
  const badge = ball(0.045, new THREE.MeshStandardMaterial({
    color: accent, emissive: accent, emissiveIntensity: 0.8, roughness: 0.3,
  }), 14, 12);
  badge.position.set(0.16, 0.48, 0.21);
  torso.add(badge);

  // 手臂：肩 -> 上臂 -> 肘 -> 前臂 -> 手
  const makeArm = (side: number): Limb => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.3 * side, 0.5, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 6, 16), std(style.shirt, 0.72));
    upper.position.y = -0.15;
    upper.castShadow = true;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.18, 6, 16), std(style.skin, 0.6));
    fore.position.y = -0.13;
    fore.castShadow = true;
    elbow.add(fore);
    const cuff = cyl(0.082, 0.082, 0.07, std("#ffffff", 0.6), 16);
    cuff.position.y = -0.03;
    elbow.add(cuff);
    const hand = ball(0.075, std(style.skin, 0.6), 16, 12);
    hand.position.y = -0.28;
    elbow.add(hand);
    if (side < 0) {
      const wrist = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 20),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.65, roughness: 0.35 }));
      wrist.rotation.x = Math.PI / 2;
      wrist.position.y = -0.22;
      elbow.add(wrist);
    }
    shoulder.rotation.z = 0.14 * side;
    torso.add(shoulder);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // 头
  const head = new THREE.Group();
  head.position.y = 0.74;
  torso.add(head);
  const skull = ball(0.262, std(style.skin, 0.58), 32, 24);
  skull.scale.set(0.96, 1.04, 0.98);
  head.add(skull);
  const eyes: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const ear = ball(0.055, std(style.skin, 0.6), 14, 10);
    ear.position.set(0.252 * side, -0.02, 0);
    head.add(ear);
    // 眼睛：眼白 + 虹膜 + 高光
    const white = ball(0.047, std("#ffffff", 0.35), 16, 12);
    white.scale.set(0.85, 1.1, 0.45);
    white.position.set(0.098 * side, 0.015, 0.232);
    const iris = ball(0.026, std("#26303e", 0.3), 14, 10);
    iris.scale.z = 0.45;
    iris.position.set(0.098 * side, 0.018, 0.258);
    const spark = ball(0.009, new THREE.MeshBasicMaterial({ color: "#ffffff" }), 8, 6);
    spark.position.set(0.098 * side + 0.01, 0.032, 0.272);
    const brow = rbox(0.085, 0.018, 0.02, 0.008, std(style.hair, 0.7));
    brow.position.set(0.1 * side, 0.105, 0.24);
    brow.rotation.z = -0.12 * side;
    const blush = ball(0.045, new THREE.MeshBasicMaterial({ color: "#f9a8b8", transparent: true, opacity: 0.55 }), 14, 10);
    blush.scale.set(1, 0.55, 0.35);
    blush.position.set(0.165 * side, -0.075, 0.205);
    eyes.push(white, iris);
    head.add(white, iris, spark, brow, blush);
  }
  const nose = ball(0.022, std(style.skin, 0.55), 10, 8);
  nose.position.set(0, -0.035, 0.262);
  head.add(nose);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 8, 20, Math.PI), std("#9a4a3a", 0.6));
  mouth.position.set(0, -0.085, 0.248);
  mouth.rotation.z = Math.PI;
  head.add(mouth);

  // 发型 / 配饰
  const hairMat = std(style.hair, 0.78);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.278, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  cap.scale.set(0.98, 1.02, 1);
  cap.position.set(0, 0.045, -0.018);
  cap.rotation.x = -0.16;
  cap.castShadow = true;
  head.add(cap);
  const fringe = ball(0.19, hairMat, 24, 16);
  fringe.scale.set(1.15, 0.5, 0.75);
  fringe.position.set(0.02, 0.185, 0.13);
  head.add(fringe);
  if (style.hairStyle === "bun") {
    const bun = ball(0.115, hairMat, 20, 16);
    bun.position.set(0, 0.3, -0.14);
    head.add(bun);
    // 耳机
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.032, 10, 36, Math.PI),
      new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4 }));
    band.position.y = 0.03;
    head.add(band);
    for (const side of [-1, 1]) {
      const padMesh = cyl(0.095, 0.095, 0.07, new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4 }), 20);
      padMesh.rotation.z = Math.PI / 2;
      padMesh.position.set(0.275 * side, 0.0, 0);
      head.add(padMesh);
    }
  } else if (style.hairStyle === "cap") {
    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.29, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.42),
      std("#e5484d", 0.6));
    capTop.position.y = 0.075;
    capTop.rotation.x = 0.1;
    const brim = rbox(0.3, 0.035, 0.2, 0.016, std("#c23338", 0.6));
    brim.position.set(0, 0.16, -0.32);
    brim.rotation.x = -0.12;
    head.add(capTop, brim);
  } else if (style.hairStyle === "glasses") {
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 28), std("#1f2937", 0.35, 0.4));
      lens.position.set(0.1 * side, 0.02, 0.255);
      head.add(lens);
      const temple = box(0.02, 0.016, 0.24, std("#1f2937", 0.35, 0.4));
      temple.position.set(0.185 * side, 0.05, 0.14);
      head.add(temple);
    }
    const bridge = box(0.06, 0.016, 0.02, std("#1f2937", 0.35, 0.4));
    bridge.position.set(0, 0.035, 0.26);
    head.add(bridge);
  } else if (style.hairStyle === "curly") {
    for (const [ox, oy, oz, r] of [
      [-0.16, 0.2, 0.05, 0.11], [0, 0.27, 0.02, 0.13], [0.16, 0.2, 0.05, 0.11],
      [-0.1, 0.24, -0.14, 0.11], [0.1, 0.24, -0.14, 0.11], [0, 0.2, 0.17, 0.1],
    ] as const) {
      const curl = ball(r, hairMat, 16, 12);
      curl.position.set(ox, oy, oz);
      head.add(curl);
    }
  } else {
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.3, 6, 14), hairMat);
    tail.position.set(0.05, 0.02, -0.3);
    tail.rotation.x = 0.35;
    tail.castShadow = true;
    const bow = ball(0.06, std("#f08c1e", 0.5), 14, 10);
    bow.scale.set(1.5, 0.7, 0.7);
    bow.position.set(0.05, 0.27, -0.2);
    head.add(tail, bow);
  }

  // 道具：书 / 咖啡杯 / 哑铃（按活动显隐）
  const book = new THREE.Group();
  const cover = rbox(0.42, 0.3, 0.035, 0.015, std(member.color, 0.55));
  book.add(cover);
  for (const side of [-1, 1]) {
    const page = rbox(0.19, 0.27, 0.012, 0.006, std("#fffdf5", 0.85));
    page.position.set(0.1 * side, 0, 0.026);
    page.rotation.y = -0.16 * side;
    book.add(page);
    for (let i = 0; i < 4; i++) {
      const line = box(0.13, 0.012, 0.004, std("#cbd5e1", 0.8));
      line.position.set(0.1 * side, 0.08 - i * 0.05, 0.036);
      book.add(line);
    }
  }
  book.position.set(0, 0.3, 0.36);
  book.rotation.x = -0.42;
  book.visible = false;
  torso.add(book);

  const makeMug = () => {
    const mug = new THREE.Group();
    const cup = cyl(0.055, 0.045, 0.11, std(member.color, 0.4), 18);
    const coffeeTop = cyl(0.048, 0.048, 0.012, std("#5b3a29", 0.35), 18);
    coffeeTop.position.y = 0.052;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 20, Math.PI), std(member.color, 0.4));
    handle.position.x = 0.06;
    handle.rotation.z = -Math.PI / 2;
    mug.add(cup, coffeeTop, handle);
    mug.position.set(0, -0.32, 0.04);
    mug.visible = false;
    return mug;
  };
  const mug = makeMug();
  armR.elbow.add(mug);

  const makeDumbbell = () => {
    const group = new THREE.Group();
    const bar = cyl(0.02, 0.02, 0.3, std("#475569", 0.35, 0.7), 12);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
    for (const side of [-1, 1]) {
      const plate = cyl(0.085, 0.085, 0.05, std("#1f2937", 0.5, 0.3), 20);
      plate.rotation.z = Math.PI / 2;
      plate.position.x = 0.12 * side;
      const plate2 = cyl(0.065, 0.065, 0.04, std(member.color, 0.5), 20);
      plate2.rotation.z = Math.PI / 2;
      plate2.position.x = 0.075 * side;
      group.add(plate, plate2);
    }
    group.position.set(0, -0.3, 0.02);
    group.visible = false;
    return group;
  };
  const dumbL = makeDumbbell();
  const dumbR = makeDumbbell();
  armL.elbow.add(dumbL);
  armR.elbow.add(dumbR);

  const nameSprite = pillSprite(member.name, {
    bg: "rgba(255,255,255,0.94)", fg: "#1e293b", dot: member.color, fontPx: 38, height: 0.3,
  });
  nameSprite.position.y = 2.02;
  root.add(nameSprite);

  root.traverse((obj) => { obj.userData.memberKey = member.key; });

  return {
    key: member.key, name: member.name, color: member.color,
    root, hips, torso, head, armL, armR, legL, legR, eyes,
    book, mug, dumbL, dumbR, ring, disc,
    bubble: null, bubbleText: "",
    phase: Math.random() * Math.PI * 2,
    walkPhase: Math.random() * Math.PI * 2,
    sit: 0,
    category: "none", phaseState: "acting", path: [],
    targetSpot: null, targetPose: "stand", finalHeading: 0,
    actTimer: 0, label: "", wanderLeft: 0,
  };
}

/* ---------------- 场景 ---------------- */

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
  papers: THREE.Mesh[];
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fill: THREE.DirectionalLight;
}

function skylineTexture(night: boolean) {
  return canvasTexture(512, 384, (c, w, h) => {
    const grad = c.createLinearGradient(0, 0, 0, h);
    if (night) { grad.addColorStop(0, "#0b1e3f"); grad.addColorStop(0.65, "#1d3a6b"); grad.addColorStop(1, "#3b2f63"); }
    else { grad.addColorStop(0, "#8fd3f7"); grad.addColorStop(0.6, "#cdeffb"); grad.addColorStop(1, "#fef3c7"); }
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);
    // 太阳 / 月亮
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
    // 远近两层楼群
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

function plant(scale = 1, potColor = "#c96f4a") {
  const group = new THREE.Group();
  const pot = cyl(0.24, 0.18, 0.36, std(potColor, 0.7), 20);
  pot.position.y = 0.18;
  const soil = cyl(0.21, 0.21, 0.04, std("#4a3525", 0.95), 20);
  soil.position.y = 0.37;
  group.add(pot, soil);
  const trunk = cyl(0.03, 0.045, 0.55, std("#7a5230", 0.85), 10);
  trunk.position.y = 0.62;
  group.add(trunk);
  const greens = ["#2f9e5f", "#37b56b", "#27854e", "#46c47c"];
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const leaf = ball(0.2, std(greens[i % greens.length]!, 0.85), 16, 12);
    leaf.scale.set(0.55, 1.25, 0.55);
    leaf.position.set(Math.cos(angle) * 0.2, 1.0 + (i % 3) * 0.14, Math.sin(angle) * 0.2);
    leaf.rotation.set(Math.sin(angle) * 0.55, 0, -Math.cos(angle) * 0.55);
    group.add(leaf);
  }
  const top = ball(0.24, std("#37b56b", 0.85), 18, 14);
  top.position.y = 1.32;
  group.add(top);
  group.scale.setScalar(scale);
  return group;
}

function bookshelf(w: number, h: number) {
  const group = new THREE.Group();
  const frame = std("#8a5a3b", 0.7);
  const back = box(w, h, 0.06, std("#6f4529", 0.8));
  back.position.z = -0.16;
  group.add(back);
  for (const side of [-1, 1]) {
    const panel = box(0.07, h, 0.38, frame);
    panel.position.set((w / 2 - 0.035) * side, 0, 0);
    group.add(panel);
  }
  const colors = ["#e5484d", "#f08c1e", "#f5c542", "#37b56b", "#2f9e8f", "#3e7bfa", "#7c5cff", "#e563a8", "#f8fafc"];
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
  const seat = rbox(0.78, 0.24, 0.72, 0.09, fabric);
  seat.position.y = 0.42;
  const back = rbox(0.78, 0.78, 0.2, 0.09, fabric);
  back.position.set(0, 0.82, -0.32);
  back.rotation.x = -0.1;
  group.add(seat, back);
  for (const side of [-1, 1]) {
    const arm = rbox(0.18, 0.34, 0.7, 0.08, fabric);
    arm.position.set(0.44 * side, 0.66, 0);
    group.add(arm);
    for (const zz of [-0.26, 0.26]) {
      const leg = cyl(0.03, 0.025, 0.3, std("#8a5a3b", 0.6), 10);
      leg.position.set(0.34 * side, 0.15, zz);
      group.add(leg);
    }
  }
  const pillow = rbox(0.4, 0.4, 0.13, 0.06, std("#fdf6e9", 0.95));
  pillow.position.set(0.08, 0.72, -0.2);
  pillow.rotation.set(-0.18, 0, 0.12);
  group.add(pillow);
  return group;
}


/* ---------------- 董事长 MuTu：老板椅喝茶 ---------------- */
interface ChairmanRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: Limb;
  armR: Limb;
  legR: Leg;
  bubble: THREE.Sprite | null;
  bubbleText: string;
  steam: THREE.Mesh[];
  pointUntil: number;
  pointKey: string;
  homeHeading: number;
}

function buildChairman(scene: THREE.Scene): ChairmanRig {
  const root = new THREE.Group();
  root.position.set(0.78, 0, 3.58);
  const homeHeading = 0.32;
  root.rotation.y = homeHeading;
  root.scale.setScalar(1.04);

  // 金色光环地毯
  const rugDisc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 44),
    new THREE.MeshStandardMaterial({ color: "#14213d", roughness: 0.9 }));
  rugDisc.rotation.x = -Math.PI / 2;
  rugDisc.position.y = 0.035;
  rugDisc.receiveShadow = true;
  const rugRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.025, 10, 56),
    new THREE.MeshBasicMaterial({ color: "#f5c542" }));
  rugRing.rotation.x = Math.PI / 2;
  rugRing.position.y = 0.04;
  root.add(rugDisc, rugRing);

  // 老板椅：高背皮椅 + 金色五星脚
  const leather = std("#2e2119", 0.55);
  const leatherLight = std("#453325", 0.6);
  const chair = new THREE.Group();
  chair.position.z = -0.08;
  const seat = rbox(0.82, 0.18, 0.78, 0.07, leather);
  seat.position.y = 0.52;
  const back = rbox(0.86, 1.35, 0.2, 0.09, leather);
  back.position.set(0, 1.22, -0.38);
  back.rotation.x = -0.08;
  const backInset = rbox(0.66, 1.12, 0.08, 0.06, leatherLight);
  backInset.position.set(0, 1.22, -0.29);
  backInset.rotation.x = -0.08;
  chair.add(seat, back, backInset);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const btn = ball(0.028, std("#c9a24b", 0.35, 0.7), 10, 8);
      btn.scale.z = 0.5;
      btn.position.set(-0.2 + col * 0.2, 0.82 + row * 0.27, -0.24 + row * 0.022);
      chair.add(btn);
    }
  }
  for (const side of [-1, 1]) {
    const arm = rbox(0.16, 0.12, 0.72, 0.05, leather);
    arm.position.set(0.5 * side, 0.82, -0.02);
    const armPost = rbox(0.12, 0.3, 0.14, 0.04, leather);
    armPost.position.set(0.5 * side, 0.62, 0.24);
    const armTrim = rbox(0.17, 0.03, 0.73, 0.012, std("#c9a24b", 0.35, 0.7));
    armTrim.position.set(0.5 * side, 0.895, -0.02);
    chair.add(arm, armPost, armTrim);
  }
  const pole = cyl(0.05, 0.05, 0.42, std("#c9a24b", 0.3, 0.8), 14);
  pole.position.y = 0.24;
  chair.add(pole);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const spoke = box(0.52, 0.045, 0.08, std("#c9a24b", 0.3, 0.8));
    spoke.position.set(Math.cos(a) * 0.26, 0.06, Math.sin(a) * 0.26);
    spoke.rotation.y = -a;
    const caster = ball(0.05, std("#1a1a1a", 0.4), 12, 10);
    caster.position.set(Math.cos(a) * 0.52, 0.05, Math.sin(a) * 0.52);
    chair.add(spoke, caster);
  }
  root.add(chair);

  // 董事长本人：黑西装 + 墨镜
  const skin = "#f0c297";
  const hips = new THREE.Group();
  hips.position.set(0, 0.72, -0.02);
  root.add(hips);
  const makeLeg = (side: number): Leg => {
    const hip = new THREE.Group();
    hip.position.set(0.13 * side, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.26, 6, 16), std("#191d26", 0.7));
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.24, 6, 16), std("#191d26", 0.7));
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);
    const shoe = rbox(0.14, 0.075, 0.29, 0.03, std("#0c0d10", 0.28, 0.25));
    shoe.position.set(0, -0.39, 0.06);
    knee.add(shoe);
    hip.add(knee);
    hips.add(hip);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  // 翘腿：左腿落地，右腿搭在左膝上
  legL.hip.rotation.x = -1.35;
  legL.knee.rotation.x = 1.32;
  legR.hip.rotation.set(-1.15, -0.5, 0.35);
  legR.knee.rotation.x = 1.05;

  const torso = new THREE.Group();
  hips.add(torso);
  const suit = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.36, 8, 24), std("#171b24", 0.62));
  suit.scale.set(1.08, 1, 0.86);
  suit.position.y = 0.32;
  suit.castShadow = true;
  torso.add(suit);
  const shirt = rbox(0.2, 0.44, 0.05, 0.02, std("#ffffff", 0.55));
  shirt.position.set(0, 0.38, 0.235);
  shirt.rotation.x = 0.06;
  const tie = rbox(0.07, 0.4, 0.03, 0.012, std("#c9a24b", 0.45));
  tie.position.set(0, 0.34, 0.265);
  const pocket = rbox(0.11, 0.07, 0.03, 0.012, std("#f5c542", 0.5));
  pocket.position.set(0.17, 0.46, 0.225);
  pocket.rotation.z = 0.2;
  torso.add(shirt, tie, pocket);
  for (const side of [-1, 1]) {
    const lapel = rbox(0.13, 0.42, 0.04, 0.015, std("#232936", 0.6));
    lapel.position.set(0.15 * side, 0.4, 0.235);
    lapel.rotation.z = 0.22 * side;
    torso.add(lapel);
    const shoulderPad = ball(0.14, std("#171b24", 0.62), 16, 12);
    shoulderPad.scale.set(1, 0.75, 1);
    shoulderPad.position.set(0.32 * side, 0.55, 0);
    torso.add(shoulderPad);
  }

  const makeArm = (side: number): Limb => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.34 * side, 0.52, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 6, 16), std("#171b24", 0.62));
    upper.position.y = -0.16;
    upper.castShadow = true;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.2, 6, 16), std("#171b24", 0.62));
    fore.position.y = -0.14;
    fore.castShadow = true;
    const cuff = cyl(0.08, 0.08, 0.06, std("#ffffff", 0.55), 14);
    cuff.position.y = -0.25;
    const hand = ball(0.075, std(skin, 0.58), 16, 12);
    hand.position.y = -0.31;
    elbow.add(fore, cuff, hand);
    if (side < 0) {
      const watch = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.024, 8, 22),
        std("#c9a24b", 0.3, 0.85));
      watch.rotation.x = Math.PI / 2;
      watch.position.y = -0.24;
      elbow.add(watch);
    }
    torso.add(shoulder);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  // 左手端茶，右手搭扶手（派指令时抬起指人）
  armL.shoulder.rotation.set(-0.55, 0, -0.35);
  armL.elbow.rotation.x = -0.95;
  armR.shoulder.rotation.set(-0.28, 0, 0.42);
  armR.elbow.rotation.x = -0.55;
  const teaCup = new THREE.Group();
  const cupBody = cyl(0.062, 0.042, 0.075, std("#ffffff", 0.35), 18);
  const teaTop = cyl(0.054, 0.054, 0.012, std("#b7791f", 0.3), 18);
  teaTop.position.y = 0.036;
  const saucer = cyl(0.085, 0.06, 0.018, std("#ffffff", 0.35), 18);
  saucer.position.y = -0.045;
  teaCup.add(cupBody, teaTop, saucer);
  teaCup.position.set(0, -0.34, 0.05);
  armL.elbow.add(teaCup);

  const head = new THREE.Group();
  head.position.y = 0.78;
  torso.add(head);
  const skull = ball(0.262, std(skin, 0.56), 32, 24);
  skull.scale.set(0.94, 1.06, 0.98);
  head.add(skull);
  const jaw = ball(0.17, std(skin, 0.56), 20, 14);
  jaw.scale.set(0.9, 0.75, 0.85);
  jaw.position.set(0, -0.14, 0.05);
  head.add(jaw);
  const beard = ball(0.185, new THREE.MeshStandardMaterial({
    color: "#2a2019", roughness: 0.9, transparent: true, opacity: 0.5,
  }), 20, 14);
  beard.scale.set(0.92, 0.72, 0.88);
  beard.position.set(0, -0.17, 0.06);
  head.add(beard);
  const nose = ball(0.026, std(skin, 0.55), 10, 8);
  nose.position.set(0, -0.04, 0.26);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 20, Math.PI), std("#8a4a38", 0.6));
  mouth.position.set(0, -0.115, 0.235);
  mouth.rotation.z = Math.PI;
  head.add(nose, mouth);
  for (const side of [-1, 1]) {
    const ear = ball(0.055, std(skin, 0.6), 14, 10);
    ear.position.set(0.248 * side, -0.01, 0);
    head.add(ear);
  }
  // 油头
  const hairMat = std("#17130f", 0.55);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hair.scale.set(0.96, 1.0, 1.0);
  hair.position.set(0, 0.06, -0.025);
  hair.rotation.x = -0.22;
  hair.castShadow = true;
  const quiff = ball(0.17, hairMat, 22, 16);
  quiff.scale.set(1.2, 0.55, 0.9);
  quiff.position.set(0.02, 0.22, 0.1);
  quiff.rotation.z = -0.12;
  head.add(hair, quiff);
  // 墨镜
  const shades = new THREE.Group();
  const lensMat = new THREE.MeshStandardMaterial({
    color: "#0a0c10", roughness: 0.12, metalness: 0.55,
  });
  for (const side of [-1, 1]) {
    const lens = rbox(0.17, 0.13, 0.035, 0.03, lensMat);
    lens.position.set(0.105 * side, 0.03, 0.245);
    lens.rotation.y = 0.1 * side;
    const glint = box(0.035, 0.1, 0.01, new THREE.MeshBasicMaterial({ color: "#f5c542", transparent: true, opacity: 0.75 }));
    glint.position.set(0.075 * side, 0.035, 0.268);
    glint.rotation.z = 0.5;
    const temple = box(0.025, 0.025, 0.26, lensMat);
    temple.position.set(0.2 * side, 0.07, 0.12);
    shades.add(lens, glint, temple);
  }
  const bridge = box(0.07, 0.025, 0.03, lensMat);
  bridge.position.set(0, 0.06, 0.25);
  shades.add(bridge);
  head.add(shades);

  const nameSprite = pillSprite("董事长 MuTu", {
    bg: "#14213d", fg: "#f5c542", dot: "#f5c542", fontPx: 38, height: 0.32,
  });
  nameSprite.position.y = 2.32;
  root.add(nameSprite);

  // 茶桌：茶壶 + 茶杯 + 热气
  const teaTable = new THREE.Group();
  teaTable.position.set(-0.95, 0, 0.55);
  const tableTop = cyl(0.42, 0.42, 0.05, std("#5b3d26", 0.5), 28);
  tableTop.position.y = 0.58;
  const tableLeg = cyl(0.045, 0.2, 0.56, std("#3e2a1a", 0.6), 16);
  tableLeg.position.y = 0.28;
  teaTable.add(tableTop, tableLeg);
  const teapot = new THREE.Group();
  teapot.position.set(-0.1, 0.68, 0.02);
  const potBody = ball(0.13, std("#8a4b2a", 0.45), 22, 16);
  potBody.scale.y = 0.82;
  const potLid = ball(0.055, std("#6f3a20", 0.45), 14, 10);
  potLid.position.y = 0.1;
  const spout = cyl(0.018, 0.032, 0.16, std("#8a4b2a", 0.45), 10);
  spout.position.set(0.15, 0.04, 0);
  spout.rotation.z = -0.9;
  const potHandle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 8, 20, Math.PI), std("#6f3a20", 0.5));
  potHandle.position.set(-0.13, 0.03, 0);
  potHandle.rotation.z = Math.PI / 2;
  teapot.add(potBody, potLid, spout, potHandle);
  teaTable.add(teapot);
  for (const [cx, cz] of [[0.18, 0.14], [0.05, -0.2]] as const) {
    const miniCup = cyl(0.05, 0.034, 0.06, std("#ffffff", 0.35), 16);
    miniCup.position.set(cx, 0.64, cz);
    teaTable.add(miniCup);
  }
  root.add(teaTable);
  const steam: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = ball(0.035, new THREE.MeshBasicMaterial({
      color: "#ffffff", transparent: true, opacity: 0.4, depthWrite: false,
    }), 12, 10);
    puff.position.set(-1.05 + i * 0.05, 0.85, 0.57);
    puff.userData.seed = i * 0.37;
    steam.push(puff);
    root.add(puff);
  }

  scene.add(root);
  return {
    root, torso, head, armL, armR, legR,
    bubble: null, bubbleText: "", steam,
    pointUntil: 0, pointKey: "", homeHeading,
  };
}

function buildRoom(scene: THREE.Scene, members: OfficeMember[]): RoomRefs {
  const refs: RoomRefs = {
    screens: [], beltTexture: null as unknown as THREE.CanvasTexture,
    clockHour: null as unknown as THREE.Mesh, clockMinute: null as unknown as THREE.Mesh,
    clockSecond: null as unknown as THREE.Mesh,
    pendantMats: [], glowMats: [], windowMats: [],
    signMat: null as unknown as THREE.MeshBasicMaterial, papers: [],
    sun: null as unknown as THREE.DirectionalLight,
    hemi: null as unknown as THREE.HemisphereLight,
    fill: null as unknown as THREE.DirectionalLight,
  };

  refs.hemi = new THREE.HemisphereLight(new THREE.Color("#ffffff"), new THREE.Color("#d8c9ae"), 0.85);
  scene.add(refs.hemi);
  refs.sun = new THREE.DirectionalLight(new THREE.Color("#fff1d6"), 2.0);
  refs.sun.position.set(7, 11, 6);
  refs.sun.castShadow = true;
  refs.sun.shadow.mapSize.set(1024, 1024);
  refs.sun.shadow.camera.left = -9;
  refs.sun.shadow.camera.right = 9;
  refs.sun.shadow.camera.top = 9;
  refs.sun.shadow.camera.bottom = -9;
  refs.sun.shadow.camera.far = 32;
  refs.sun.shadow.bias = -0.0004;
  scene.add(refs.sun);
  refs.fill = new THREE.DirectionalLight(new THREE.Color("#cfe4ff"), 0.5);
  refs.fill.position.set(-8, 6, 8);
  scene.add(refs.fill);

  // 微缩底座（等距 diorama 厚板）
  const slab = rbox(13.8, 0.5, 10.0, 0.12, std("#334155", 0.55));
  slab.position.set(0, -0.27, 0);
  scene.add(slab);
  const slabTrim = rbox(13.9, 0.09, 10.1, 0.04, std("#f5c542", 0.45, 0.25));
  slabTrim.position.set(0, -0.06, 0);
  scene.add(slabTrim);

  // 木地板
  const wood = canvasTexture(512, 512, (c, w, h) => {
    c.fillStyle = "#d9b285";
    c.fillRect(0, 0, w, h);
    const plankH = 64;
    for (let row = 0; row < h / plankH; row++) {
      const shade = ["#dcb98d", "#d3a978", "#e2c094", "#cfa473"][row % 4]!;
      c.fillStyle = shade;
      c.fillRect(0, row * plankH, w, plankH);
      c.strokeStyle = "rgba(122,82,48,0.35)";
      c.lineWidth = 2;
      c.strokeRect(-2, row * plankH, w + 4, plankH);
      const joint = ((row * 197) % 380) + 60;
      c.beginPath(); c.moveTo(joint, row * plankH); c.lineTo(joint, (row + 1) * plankH); c.stroke();
      c.strokeStyle = "rgba(146,102,60,0.16)";
      c.lineWidth = 1;
      for (let g = 0; g < 5; g++) {
        const gy = row * plankH + 10 + g * 12 + ((row * 31 + g * 17) % 6);
        c.beginPath();
        c.moveTo(0, gy);
        c.bezierCurveTo(w * 0.3, gy + 3, w * 0.7, gy - 3, w, gy + 2);
        c.stroke();
      }
    }
  });
  wood.texture.wrapS = wood.texture.wrapT = THREE.RepeatWrapping;
  wood.texture.repeat.set(3.2, 2.4);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(13.4, 0.06, 9.6),
    new THREE.MeshStandardMaterial({ map: wood.texture, roughness: 0.72 }),
  );
  floor.position.y = -0.03;
  floor.receiveShadow = true;
  scene.add(floor);

  // 墙：后墙 + 左墙（剖面式）
  const wallMat = std("#f3efe7", 0.95);
  const backWall = box(13.4, 3.9, 0.22, wallMat);
  backWall.position.set(0, 1.95, -4.72);
  backWall.castShadow = false;
  scene.add(backWall);
  const leftWall = box(0.22, 3.9, 9.6, std("#ece7dc", 0.95));
  leftWall.position.set(-6.62, 1.95, 0);
  leftWall.castShadow = false;
  scene.add(leftWall);
  // 墙面木饰条 + 踢脚线
  for (const y of [0.14, 3.62]) {
    const trim = box(13.4, 0.09, 0.05, std("#c9a876", 0.6));
    trim.position.set(0, y, -4.59);
    scene.add(trim);
  }

  // 落地窗（城市天际线）
  const daySky = skylineTexture(false);
  const nightSky = skylineTexture(true);
  for (const wx of [-4.9, -1.65, 1.65, 4.9]) {
    const frame = rbox(2.75, 2.9, 0.1, 0.05, std("#ffffff", 0.45));
    frame.position.set(wx, 2.0, -4.58);
    frame.castShadow = false;
    scene.add(frame);
    const paneMat = new THREE.MeshBasicMaterial({ map: daySky });
    paneMat.userData.day = daySky;
    paneMat.userData.night = nightSky;
    refs.windowMats.push(paneMat);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 2.7), paneMat);
    pane.position.set(wx, 2.0, -4.52);
    scene.add(pane);
    const mullionV = box(0.055, 2.7, 0.04, std("#ffffff", 0.45));
    mullionV.position.set(wx, 2.0, -4.5);
    const mullionH = box(2.55, 0.055, 0.04, std("#ffffff", 0.45));
    mullionH.position.set(wx, 2.55, -4.5);
    scene.add(mullionV, mullionH);
    const sill = rbox(2.9, 0.09, 0.24, 0.03, std("#ffffff", 0.5));
    sill.position.set(wx, 0.52, -4.48);
    scene.add(sill);
  }

  // 招牌（夜间霓虹）
  const signTex = canvasTexture(1024, 160, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.font = '800 92px "PingFang SC", system-ui, sans-serif';
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ffffff";
    c.fillText("AI 团队办公室", w / 2, h / 2);
  });
  refs.signMat = new THREE.MeshBasicMaterial({ map: signTex.texture, transparent: true, color: "#334155" });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.53), refs.signMat);
  sign.position.set(0, 3.78, -4.58);
  scene.add(sign);

  // 左墙：白板 + 海报 + 时钟
  const boardTex = canvasTexture(512, 384, (c, w, h) => {
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#1e293b";
    c.font = '800 40px "PingFang SC", sans-serif';
    c.fillText("本周看板", 28, 56);
    const cols: [string, string][] = [["待派活", "#38bdf8"], ["进行中", "#f59e0b"], ["已完成", "#22c55e"]];
    cols.forEach(([name, color], i) => {
      const x = 28 + i * 160;
      c.fillStyle = color;
      c.beginPath(); c.roundRect(x, 84, 140, 40, 10); c.fill();
      c.fillStyle = "#ffffff"; c.font = '700 26px "PingFang SC", sans-serif';
      c.fillText(name, x + 16, 113);
      for (let j = 0; j < 3 - (i === 2 ? 1 : 0); j++) {
        c.fillStyle = ["#fef9c3", "#dbeafe", "#dcfce7", "#fce7f3"][(i + j) % 4]!;
        c.beginPath(); c.roundRect(x + 4, 142 + j * 74, 132, 60, 8); c.fill();
        c.fillStyle = "rgba(30,41,59,0.55)";
        c.fillRect(x + 18, 160 + j * 74, 90, 8);
        c.fillRect(x + 18, 180 + j * 74, 64, 8);
      }
    });
  });
  const board = rbox(0.08, 1.5, 2.0, 0.03, std("#94a3b8", 0.4, 0.5));
  board.position.set(-6.46, 2.05, 0.18);
  scene.add(board);
  const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 1.36),
    new THREE.MeshStandardMaterial({ map: boardTex.texture, roughness: 0.35 }));
  boardFace.rotation.y = Math.PI / 2;
  boardFace.position.set(-6.41, 2.05, 0.18);
  scene.add(boardFace);

  const poster = (text: string, sub: string, bg: string, fg: string, z: number) => {
    const tex = canvasTexture(320, 420, (c, w, h) => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(16, 16, w - 32, h - 32);
      c.fillStyle = fg; c.textAlign = "center";
      c.font = '900 74px "PingFang SC", sans-serif';
      text.split("").forEach((ch, i) => c.fillText(ch, w / 2, 130 + i * 88));
      c.font = '600 25px "PingFang SC", sans-serif';
      c.fillText(sub, w / 2, h - 48);
    });
    const frame = rbox(0.06, 1.28, 0.98, 0.02, std("#334155", 0.5));
    frame.position.set(-6.48, 2.1, z);
    scene.add(frame);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.18),
      new THREE.MeshStandardMaterial({ map: tex.texture, roughness: 0.6 }));
    face.rotation.y = Math.PI / 2;
    face.position.set(-6.44, 2.1, z);
    scene.add(face);
  };
  poster("先实测", "再交付", "#14213d", "#f5c542", 2.15);
  poster("结果优先", "证据说话", "#fdf6e9", "#b45309", 3.35);

  // 时钟（真实时间）
  const clockGroup = new THREE.Group();
  const rim = cyl(0.34, 0.34, 0.07, std("#334155", 0.45), 36);
  rim.rotation.x = Math.PI / 2;
  const face = cyl(0.3, 0.3, 0.075, std("#ffffff", 0.5), 36);
  face.rotation.x = Math.PI / 2;
  clockGroup.add(rim, face);
  for (let i = 0; i < 12; i++) {
    const tick = box(0.025, i % 3 === 0 ? 0.07 : 0.04, 0.02, std("#334155", 0.5));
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
  refs.clockHour = hand(0.15, 0.035, "#1e293b");
  refs.clockMinute = hand(0.22, 0.025, "#1e293b");
  refs.clockSecond = hand(0.24, 0.012, "#e5484d");
  clockGroup.position.set(6.05, 3.15, -4.55);
  scene.add(clockGroup);

  // 中央地毯
  const rugTex = canvasTexture(512, 320, (c, w, h) => {
    c.fillStyle = "#e8e0cf"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "#c9a876"; c.lineWidth = 10; c.strokeRect(18, 18, w - 36, h - 36);
    c.strokeStyle = "rgba(160,130,90,0.5)"; c.lineWidth = 3; c.strokeRect(44, 44, w - 88, h - 88);
    c.fillStyle = "rgba(160,130,90,0.35)";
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
  // 休闲区 / 健身区地面垫
  const loungeMat = rbox(4.6, 0.03, 2.5, 0.06, std("#dbe7dd", 0.95));
  loungeMat.position.set(-3.6, 0.015, 3.15);
  loungeMat.castShadow = false;
  scene.add(loungeMat);
  const gymMat = rbox(4.3, 0.03, 2.7, 0.06, std("#3c4657", 0.95));
  gymMat.position.set(4.35, 0.015, 3.0);
  gymMat.castShadow = false;
  scene.add(gymMat);

  /* 工位区 */
  const deskGlowColor = "#22d3ee";
  for (const member of members) {
    const x = DESK_X[member.key] ?? 0;
    const isLead = member.key === "muse";
    const desk = new THREE.Group();
    desk.position.set(x, 0, DESK_Z);
    const topW = isLead ? 2.0 : 1.72;
    const top = rbox(topW, 0.09, 0.92, 0.035, std("#ffffff", 0.35));
    top.position.y = 0.78;
    desk.add(top);
    const edge = rbox(topW, 0.045, 0.94, 0.02, std(member.color, 0.5));
    edge.position.y = 0.72;
    desk.add(edge);
    for (const side of [-1, 1]) {
      const legPanel = rbox(0.07, 0.72, 0.78, 0.03, std("#e2e8f0", 0.45));
      legPanel.position.set((topW / 2 - 0.09) * side, 0.37, 0);
      desk.add(legPanel);
    }
    // 桌下霓虹光带（夜间）
    const glowMat = new THREE.MeshBasicMaterial({ color: member.color, transparent: true, opacity: 0 });
    refs.glowMats.push(glowMat);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(topW - 0.2, 0.035, 0.035), glowMat);
    glow.position.set(0, 0.66, 0.44);
    desk.add(glow);
    const glowFloor = new THREE.Mesh(new THREE.PlaneGeometry(topW + 0.5, 1.7),
      new THREE.MeshBasicMaterial({ color: member.color, transparent: true, opacity: 0, depthWrite: false }));
    glowFloor.rotation.x = -Math.PI / 2;
    glowFloor.position.set(0, 0.012, 0.1);
    refs.glowMats.push(glowFloor.material as THREE.MeshBasicMaterial);
    desk.add(glowFloor);

    // 显示器（动画屏）
    const makeMonitor = (mx: number, rotY: number, wdt: number) => {
      const group = new THREE.Group();
      group.position.set(mx, 0, 0.2);
      group.rotation.y = rotY;
      const body = rbox(wdt, wdt * 0.62, 0.05, 0.02, std("#1e293b", 0.35));
      body.position.y = 1.24;
      group.add(body);
      const scr = canvasTexture(320, 200, () => undefined);
      const material = new THREE.MeshStandardMaterial({
        map: scr.texture, emissive: new THREE.Color("#ffffff"),
        emissiveMap: scr.texture, emissiveIntensity: 0.55, roughness: 0.3,
      });
      refs.screens.push({ key: member.key, canvas: scr.canvas, ctx: scr.ctx, texture: scr.texture, material, color: member.color });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(wdt - 0.07, wdt * 0.62 - 0.07), material);
      screen.rotation.y = Math.PI;
      screen.position.set(0, 1.24, -0.028);
      group.add(screen);
      // 背面成员色光条（朝镜头）
      const backBar = new THREE.Mesh(new THREE.PlaneGeometry(wdt * 0.55, 0.045),
        new THREE.MeshBasicMaterial({ color: member.color }));
      backBar.position.set(0, 1.38, 0.028);
      group.add(backBar);
      const logoDot = ball(0.035, new THREE.MeshBasicMaterial({ color: member.color }), 14, 10);
      logoDot.scale.z = 0.4;
      logoDot.position.set(0, 1.14, 0.03);
      group.add(logoDot);
      const neck = box(0.09, 0.34, 0.05, std("#475569", 0.4, 0.4));
      neck.position.set(0, 0.95, 0.04);
      const foot = rbox(0.42, 0.035, 0.26, 0.015, std("#475569", 0.4, 0.4));
      foot.position.set(0, 0.845, 0.02);
      group.add(neck, foot);
      desk.add(group);
    };
    if (isLead) { makeMonitor(-0.42, 0.16, 0.82); makeMonitor(0.42, -0.16, 0.82); }
    else makeMonitor(0, 0, 1.0);

    // 键盘（带键帽纹理）+ 鼠标
    const kbTex = canvasTexture(256, 96, (c, w, h) => {
      c.fillStyle = "#e8edf3"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#ffffff";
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
    const keyboard = rbox(0.78, 0.04, 0.3, 0.015,
      new THREE.MeshStandardMaterial({ map: kbTex.texture, roughness: 0.5 }));
    keyboard.position.set(isLead ? 0 : -0.08, 0.845, -0.14);
    desk.add(keyboard);
    const mouse = ball(0.055, std("#334155", 0.4), 16, 12);
    mouse.scale.set(0.85, 0.55, 1.25);
    mouse.position.set(0.52, 0.85, -0.14);
    desk.add(mouse);
    // 桌面小物：杯子 / 笔记本 / 小绿植 / 台灯（轮换）
    const mugMesh = cyl(0.055, 0.045, 0.11, std(member.color, 0.4), 16);
    mugMesh.position.set(-topW / 2 + 0.22, 0.885, -0.1);
    desk.add(mugMesh);
    const notebook = rbox(0.3, 0.025, 0.4, 0.01, std("#fdf6e9", 0.85));
    notebook.position.set(topW / 2 - 0.28, 0.84, -0.08);
    notebook.rotation.y = 0.18;
    desk.add(notebook);
    if (member.key === "codex" || member.key === "minis") {
      const mini = plant(0.32, member.color);
      mini.position.set(topW / 2 - 0.24, 0.83, 0.28);
      desk.add(mini);
    } else {
      const lampBase = cyl(0.09, 0.11, 0.04, std("#334155", 0.4, 0.4), 18);
      lampBase.position.set(topW / 2 - 0.24, 0.845, 0.26);
      const lampArm = cyl(0.018, 0.018, 0.5, std("#334155", 0.4, 0.4), 10);
      lampArm.position.set(topW / 2 - 0.3, 1.08, 0.24);
      lampArm.rotation.z = 0.35;
      const shadeMat = new THREE.MeshStandardMaterial({
        color: member.color, emissive: new THREE.Color(member.color), emissiveIntensity: 0.25, roughness: 0.5,
      });
      refs.pendantMats.push(shadeMat);
      const shade = cyl(0.07, 0.13, 0.18, shadeMat, 20);
      shade.position.set(topW / 2 - 0.42, 1.3, 0.2);
      shade.rotation.z = 0.5;
      desk.add(lampBase, lampArm, shade);
    }
    // 铭牌
    const plate = pillSprite(member.name, { bg: member.color, fg: "#ffffff", fontPx: 34, height: 0.17 });
    plate.position.set(0, 0.98, 0.52);
    desk.add(plate);
    scene.add(desk);

    // 人体工学椅
    const chair = new THREE.Group();
    chair.position.set(x, 0, CHAIR_Z);
    const chairMat = std("#3c4657", 0.85);
    const seat = rbox(0.58, 0.11, 0.55, 0.05, chairMat);
    seat.position.y = 0.5;
    const backrest = rbox(0.54, 0.72, 0.1, 0.05, chairMat);
    backrest.position.set(0, 0.95, -0.3);
    backrest.rotation.x = -0.1;
    const headrest = rbox(0.3, 0.14, 0.08, 0.04, std(member.color, 0.7));
    headrest.position.set(0, 1.38, -0.35);
    chair.add(seat, backrest, headrest);
    for (const side of [-1, 1]) {
      const armrest = rbox(0.08, 0.05, 0.42, 0.02, chairMat);
      armrest.position.set(0.34 * side, 0.72, -0.02);
      const post = box(0.05, 0.2, 0.05, std("#64748b", 0.4, 0.5));
      post.position.set(0.34 * side, 0.6, -0.14);
      chair.add(armrest, post);
    }
    const pole = cyl(0.035, 0.035, 0.42, std("#94a3b8", 0.3, 0.7), 12);
    pole.position.y = 0.26;
    chair.add(pole);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = box(0.34, 0.04, 0.06, std("#64748b", 0.4, 0.5));
      spoke.position.set(Math.cos(a) * 0.17, 0.06, Math.sin(a) * 0.17);
      spoke.rotation.y = -a;
      const caster = ball(0.045, std("#1f2937", 0.5), 12, 10);
      caster.position.set(Math.cos(a) * 0.34, 0.045, Math.sin(a) * 0.34);
      chair.add(spoke, caster);
    }
    scene.add(chair);

    // 吊灯
    const pendant = new THREE.Group();
    pendant.position.set(x, 0, DESK_Z + 0.1);
    const cord = cyl(0.012, 0.012, 1.0, std("#334155", 0.6), 8);
    cord.position.y = 3.55;
    const shadeMat = new THREE.MeshStandardMaterial({
      color: "#1f2937", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.15, roughness: 0.45, metalness: 0.3,
    });
    refs.pendantMats.push(shadeMat);
    const shade = cyl(0.09, 0.24, 0.26, shadeMat, 24);
    shade.position.y = 3.0;
    const bulbMat = new THREE.MeshBasicMaterial({ color: "#fff3d6" });
    const bulb = ball(0.07, bulbMat, 16, 12);
    bulb.position.y = 2.9;
    pendant.add(cord, shade, bulb);
    scene.add(pendant);
  }
  void deskGlowColor;

  // 工位与休闲区之间的绿植隔断（留通道）
  for (const px of [-5.75, -3.45, -1.15, 1.15, 3.45, 5.75]) {
    const planter = rbox(1.05, 0.42, 0.4, 0.05, std("#ffffff", 0.6));
    planter.position.set(px, 0.21, -1.5);
    scene.add(planter);
    for (let i = 0; i < 4; i++) {
      const leaf = ball(0.17, std(["#2f9e5f", "#37b56b", "#46c47c"][i % 3]!, 0.85), 14, 10);
      leaf.scale.set(1, 1.25, 0.8);
      leaf.position.set(px - 0.36 + i * 0.24, 0.58 + (i % 2) * 0.1, -1.5);
      scene.add(leaf);
    }
  }

  /* 休闲阅读区 */
  const shelf = bookshelf(2.6, 2.5);
  shelf.position.set(-6.25, 1.25, 2.5);
  shelf.rotation.y = Math.PI / 2;
  scene.add(shelf);
  const chair1 = armchair("#d97757");
  chair1.position.set(-5.0, 0, 2.45);
  chair1.rotation.y = 0.38;
  scene.add(chair1);
  const chair2 = armchair("#5b8a72");
  chair2.position.set(-3.62, 0, 3.22);
  chair2.rotation.y = -0.12;
  scene.add(chair2);
  // 沙发
  const sofa = new THREE.Group();
  sofa.position.set(-1.95, 0, 3.55);
  const sofaMat = std("#4a6fa5", 0.92);
  const sofaBase = rbox(1.95, 0.42, 0.88, 0.1, sofaMat);
  sofaBase.position.y = 0.36;
  const sofaBack = rbox(1.95, 0.72, 0.24, 0.1, sofaMat);
  sofaBack.position.set(0, 0.82, -0.36);
  sofa.add(sofaBase, sofaBack);
  for (const side of [-1, 1]) {
    const arm = rbox(0.26, 0.4, 0.88, 0.1, sofaMat);
    arm.position.set(0.98 * side, 0.66, 0);
    sofa.add(arm);
    const cushion = rbox(0.82, 0.18, 0.72, 0.07, std("#5b80b5", 0.92));
    cushion.position.set(0.44 * side, 0.6, 0.03);
    sofa.add(cushion);
    const pillow = rbox(0.42, 0.42, 0.14, 0.07, std(side < 0 ? "#f5c542" : "#e563a8", 0.95));
    pillow.position.set(0.62 * side, 0.82, -0.22);
    pillow.rotation.set(-0.2, 0, 0.15 * side);
    sofa.add(pillow);
  }
  scene.add(sofa);
  // 茶几 + 杂志 + 落地灯
  const table = new THREE.Group();
  table.position.set(-2.6, 0, 2.15);
  const tableTop = cyl(0.52, 0.52, 0.05, std("#ffffff", 0.4), 32);
  tableTop.position.y = 0.46;
  const tableLeg = cyl(0.04, 0.16, 0.44, std("#8a5a3b", 0.6), 16);
  tableLeg.position.y = 0.22;
  table.add(tableTop, tableLeg);
  const mag = rbox(0.34, 0.02, 0.46, 0.008, std("#e563a8", 0.7));
  mag.position.set(-0.08, 0.5, 0.02);
  mag.rotation.y = 0.4;
  const mag2 = rbox(0.3, 0.02, 0.42, 0.008, std("#3e7bfa", 0.7));
  mag2.position.set(0.14, 0.52, -0.06);
  mag2.rotation.y = -0.25;
  table.add(mag, mag2);
  scene.add(table);
  const floorLamp = new THREE.Group();
  floorLamp.position.set(-5.85, 0, 3.6);
  const lampBase2 = cyl(0.17, 0.2, 0.05, std("#334155", 0.5, 0.4), 20);
  lampBase2.position.y = 0.03;
  const lampPole = cyl(0.022, 0.022, 1.55, std("#334155", 0.5, 0.4), 10);
  lampPole.position.y = 0.82;
  const lampShadeMat = new THREE.MeshStandardMaterial({
    color: "#fdf6e9", emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.35, roughness: 0.8,
  });
  refs.pendantMats.push(lampShadeMat);
  const lampShade = cyl(0.2, 0.27, 0.36, lampShadeMat, 24);
  lampShade.position.y = 1.72;
  floorLamp.add(lampBase2, lampPole, lampShade);
  scene.add(floorLamp);

  /* 专注舱（玻璃） */
  const pod = new THREE.Group();
  pod.position.set(-5.85, 0, -3.05);
  const podFrame = std("#334155", 0.45, 0.4);
  const podRoof = rbox(1.25, 0.09, 1.25, 0.04, podFrame);
  podRoof.position.y = 2.25;
  pod.add(podRoof);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#bfe3f5", transparent: true, opacity: 0.28, roughness: 0.12, metalness: 0,
  });
  for (const [gx, gz, ry] of [[0, 0.6, 0], [0.6, 0, Math.PI / 2], [0, -0.6, 0]] as const) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 2.16), glassMat);
    glass.position.set(gx, 1.12, gz);
    glass.rotation.y = ry;
    glass.renderOrder = 5;
    pod.add(glass);
  }
  for (const [cx, cz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]] as const) {
    const post = box(0.07, 2.25, 0.07, podFrame);
    post.position.set(cx, 1.12, cz);
    pod.add(post);
  }
  const podSeat = rbox(0.62, 0.16, 0.58, 0.06, std("#7c5cff", 0.9));
  podSeat.position.y = 0.46;
  const podBack = rbox(0.62, 0.7, 0.14, 0.06, std("#7c5cff", 0.9));
  podBack.position.set(0, 0.88, -0.28);
  const podTable = rbox(0.7, 0.05, 0.34, 0.02, std("#ffffff", 0.45));
  podTable.position.set(0, 0.78, 0.38);
  pod.add(podSeat, podBack, podTable);
  scene.add(pod);

  /* 咖啡角 + 饮水机 + 打印机 */
  const coffeeBar = new THREE.Group();
  coffeeBar.position.set(6.0, 0, -0.85);
  coffeeBar.rotation.y = -Math.PI / 2;
  const counter = rbox(2.1, 0.92, 0.62, 0.05, std("#ffffff", 0.5));
  counter.position.y = 0.46;
  const counterTop = rbox(2.2, 0.07, 0.7, 0.03, std("#8a5a3b", 0.55));
  counterTop.position.y = 0.96;
  coffeeBar.add(counter, counterTop);
  const machine = rbox(0.55, 0.62, 0.5, 0.06, std("#1f2937", 0.4, 0.4));
  machine.position.set(-0.55, 1.31, -0.02);
  const machineFace = rbox(0.44, 0.3, 0.04, 0.02, std("#94a3b8", 0.3, 0.7));
  machineFace.position.set(-0.55, 1.42, 0.24);
  const spout = cyl(0.03, 0.03, 0.14, std("#475569", 0.35, 0.7), 10);
  spout.position.set(-0.55, 1.14, 0.22);
  const dripCup = cyl(0.055, 0.045, 0.1, std("#ffffff", 0.4), 14);
  dripCup.position.set(-0.55, 1.05, 0.22);
  coffeeBar.add(machine, machineFace, spout, dripCup);
  for (let i = 0; i < 3; i++) {
    const jar = cyl(0.09, 0.09, 0.24, std(["#f5c542", "#e563a8", "#37b56b"][i]!, 0.5), 16);
    jar.position.set(0.25 + i * 0.28, 1.12, -0.12);
    const lid = cyl(0.095, 0.095, 0.04, std("#8a5a3b", 0.6), 16);
    lid.position.set(0.25 + i * 0.28, 1.26, -0.12);
    coffeeBar.add(jar, lid);
  }
  const menuTex = canvasTexture(320, 200, (c, w, h) => {
    c.fillStyle = "#14213d"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#f5c542"; c.font = '800 40px "PingFang SC", sans-serif';
    c.fillText("咖啡角", 24, 54);
    c.fillStyle = "#e2e8f0"; c.font = '600 27px "PingFang SC", sans-serif';
    c.fillText("美式 · 拿铁 · 燕麦奶", 24, 108);
    c.fillText("派活前先续杯 ☕", 24, 152);
  });
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.66),
    new THREE.MeshStandardMaterial({ map: menuTex.texture, roughness: 0.6 }));
  menu.position.set(0.1, 1.95, -0.28);
  coffeeBar.add(menu);
  scene.add(coffeeBar);

  const cooler = new THREE.Group();
  cooler.position.set(6.05, 0, -2.25);
  const coolerBody = rbox(0.42, 1.0, 0.42, 0.05, std("#ffffff", 0.5));
  coolerBody.position.y = 0.5;
  const bottle = cyl(0.16, 0.18, 0.42, new THREE.MeshPhysicalMaterial({
    color: "#7dd3fc", transparent: true, opacity: 0.55, roughness: 0.15,
  }), 20);
  bottle.position.y = 1.24;
  const tapR = ball(0.035, std("#e5484d", 0.5), 12, 10);
  tapR.position.set(-0.09, 0.82, 0.23);
  const tapB = ball(0.035, std("#3e7bfa", 0.5), 12, 10);
  tapB.position.set(0.09, 0.82, 0.23);
  cooler.add(coolerBody, bottle, tapR, tapB);
  scene.add(cooler);

  const printerCab = new THREE.Group();
  printerCab.position.set(-6.0, 0, -1.15);
  const cab = rbox(0.7, 0.72, 0.95, 0.04, std("#e8edf3", 0.6));
  cab.position.y = 0.36;
  const printer = rbox(0.55, 0.3, 0.7, 0.05, std("#ffffff", 0.45));
  printer.position.y = 0.88;
  const printerSlot = box(0.42, 0.05, 0.04, std("#334155", 0.5));
  printerSlot.position.set(0, 0.95, 0.36);
  const paperOut = box(0.36, 0.015, 0.3, std("#ffffff", 0.85));
  paperOut.position.set(0, 0.9, 0.48);
  paperOut.rotation.x = 0.35;
  const led = ball(0.025, new THREE.MeshBasicMaterial({ color: "#22c55e" }), 10, 8);
  led.position.set(0.2, 1.0, 0.36);
  printerCab.add(cab, printer, printerSlot, paperOut, led);
  scene.add(printerCab);

  /* 健身区 */
  const treadmill = new THREE.Group();
  treadmill.position.set(4.88, 0, 2.3);
  treadmill.rotation.y = -0.22;
  const beltTex = canvasTexture(128, 256, (c, w, h) => {
    c.fillStyle = "#232a35"; c.fillRect(0, 0, w, h);
    c.fillStyle = "rgba(255,255,255,0.16)";
    for (let y = 0; y < h; y += 32) c.fillRect(10, y, w - 20, 5);
    c.fillStyle = "#f5c542";
    c.fillRect(4, 0, 5, h); c.fillRect(w - 9, 0, 5, h);
  });
  beltTex.texture.wrapT = THREE.RepeatWrapping;
  beltTex.texture.repeat.set(1, 2);
  refs.beltTexture = beltTex.texture;
  const belt = rbox(0.72, 0.14, 1.85, 0.05, std("#2b3442", 0.7));
  belt.position.y = 0.09;
  const beltTop = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.7),
    new THREE.MeshStandardMaterial({ map: beltTex.texture, roughness: 0.85 }));
  beltTop.rotation.x = -Math.PI / 2;
  beltTop.position.y = 0.165;
  treadmill.add(belt, beltTop);
  for (const side of [-1, 1]) {
    const railPost = cyl(0.03, 0.03, 0.95, std("#475569", 0.35, 0.6), 12);
    railPost.position.set(0.38 * side, 0.6, 0.78);
    railPost.rotation.x = 0.18;
    const rail = cyl(0.028, 0.028, 0.85, std("#475569", 0.35, 0.6), 12);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(0.38 * side, 1.05, 0.42);
    treadmill.add(railPost, rail);
  }
  const console_ = rbox(0.85, 0.42, 0.09, 0.04, std("#1f2937", 0.4));
  console_.position.set(0, 1.22, 0.92);
  console_.rotation.x = -0.28;
  const consoleScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.3),
    new THREE.MeshBasicMaterial({ color: "#22d3ee" }));
  consoleScreen.position.set(0, 1.235, 0.87);
  consoleScreen.rotation.set(-0.28, Math.PI, 0);
  treadmill.add(console_, consoleScreen);
  scene.add(treadmill);

  const yogaMat = rbox(0.78, 0.035, 1.9, 0.05, std("#7c5cff", 0.9));
  yogaMat.position.set(3.02, 0.045, 3.42);
  yogaMat.rotation.y = -0.18;
  scene.add(yogaMat);
  const rolledMat = cyl(0.11, 0.11, 0.78, std("#e563a8", 0.9), 18);
  rolledMat.rotation.z = Math.PI / 2;
  rolledMat.position.set(2.25, 0.12, 4.25);
  scene.add(rolledMat);
  const ballMesh = ball(0.42, std("#38bdf8", 0.55), 28, 22);
  ballMesh.position.set(6.0, 0.42, 0.95);
  scene.add(ballMesh);
  // 哑铃架
  const rack = new THREE.Group();
  rack.position.set(6.05, 0, 3.55);
  rack.rotation.y = -Math.PI / 2;
  for (const level of [0.28, 0.62]) {
    const bar = rbox(1.5, 0.06, 0.3, 0.02, std("#334155", 0.45, 0.5));
    bar.position.y = level;
    rack.add(bar);
  }
  for (const side of [-1, 1]) {
    const leg = box(0.07, 0.75, 0.34, std("#334155", 0.45, 0.5));
    leg.position.set(0.7 * side, 0.37, 0);
    rack.add(leg);
  }
  const dumbColors = ["#e5484d", "#f08c1e", "#f5c542", "#37b56b", "#3e7bfa", "#7c5cff"];
  dumbColors.forEach((color, i) => {
    const level = i < 3 ? 0.72 : 0.38;
    const x = -0.48 + (i % 3) * 0.48;
    const bar = cyl(0.02, 0.02, 0.3, std("#94a3b8", 0.3, 0.7), 10);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, level, 0);
    rack.add(bar);
    for (const side of [-1, 1]) {
      const plate = cyl(0.1 - (i % 3) * 0.012, 0.1 - (i % 3) * 0.012, 0.055, std(color, 0.55), 18);
      plate.rotation.x = Math.PI / 2;
      plate.position.set(x, level, 0.12 * side);
      rack.add(plate);
    }
  });
  scene.add(rack);
  const kettle = new THREE.Group();
  kettle.position.set(4.35, 0, 4.15);
  const kettleBody = ball(0.17, std("#f08c1e", 0.5), 20, 16);
  kettleBody.position.y = 0.16;
  const kettleHandle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.028, 10, 24, Math.PI), std("#334155", 0.5));
  kettleHandle.position.y = 0.3;
  kettle.add(kettleBody, kettleHandle);
  scene.add(kettle);

  // 绿植点缀
  const plantSpots: [number, number, number][] = [
    [-6.0, -4.0, 1.15], [6.05, -4.05, 1.0], [-6.05, 4.25, 0.9],
    [6.15, 4.3, 0.85], [-1.35, 4.35, 0.7], [-0.6, -4.15, 0.7],
  ];
  for (const [px, pz, s] of plantSpots) {
    const p = plant(s);
    p.position.set(px, 0, pz);
    scene.add(p);
  }

  // 漂浮纸张（慢速，营造活气）
  for (let i = 0; i < 6; i++) {
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.32),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, side: THREE.DoubleSide }));
    paper.castShadow = true;
    paper.userData.seed = i * 1.37;
    refs.papers.push(paper);
    scene.add(paper);
  }

  return refs;
}

/* 显示屏动画内容：每位成员一种 */
function drawScreen(screen: ScreenRig, t: number, active: boolean) {
  const c = screen.ctx;
  if (!c) return;
  const w = screen.canvas.width;
  const h = screen.canvas.height;
  c.fillStyle = "#0d1526";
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
      c.fillStyle = lines[idx]!.startsWith("✓") ? "#4ade80" : lines[idx]!.startsWith("$") ? "#f5c542" : "#93c5fd";
      c.fillText(lines[idx]!, 16, 58 + i * 20);
    }
    if (Math.floor(t * 2) % 2 === 0) { c.fillStyle = "#e2e8f0"; c.fillRect(16, h - 16, 10, 14); }
  } else if (screen.key === "xiaohei") {
    c.strokeStyle = "rgba(148,163,184,0.35)";
    for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(14, 40 + i * 38); c.lineTo(w - 14, 40 + i * 38); c.stroke(); }
    c.strokeStyle = screen.color;
    c.lineWidth = 4;
    c.beginPath();
    for (let x = 0; x <= w - 28; x += 8) {
      const y = 118 - Math.sin(x * 0.03 + t * speed * 2.2) * 34 - Math.sin(x * 0.011 + t) * 18;
      if (x === 0) c.moveTo(14 + x, y); else c.lineTo(14 + x, y);
    }
    c.stroke();
    c.fillStyle = "#e2e8f0";
    c.font = '700 19px "PingFang SC", sans-serif';
    c.fillText("深度分析中…", 16, h - 14);
  } else if (screen.key === "minis") {
    const msgs = ["收到，马上处理", "状态已同步 ✓", "派活已确认", "主控端在线"];
    for (let i = 0; i < 4; i++) {
      const mine = i % 2 === 1;
      const bw = 150 + ((i * 47) % 60);
      const x = mine ? w - bw - 16 : 16;
      const y = 42 + i * 38 + Math.sin(t * speed + i) * 1.5;
      c.fillStyle = mine ? screen.color : "#22314d";
      c.beginPath(); c.roundRect(x, y, bw, 30, 12); c.fill();
      c.fillStyle = "#ffffff";
      c.font = '600 16px "PingFang SC", sans-serif';
      c.fillText(msgs[(i + Math.floor(t * speed * 0.5)) % msgs.length]!, x + 12, y + 21);
    }
  } else {
    // Muse 仪表盘
    const bars = [0.55, 0.8, 0.42, 0.92, 0.66, 0.74];
    bars.forEach((v, i) => {
      const bh = (v + Math.sin(t * speed * 1.8 + i * 1.3) * 0.1) * 105;
      c.fillStyle = ["#7c5cff", "#38bdf8", "#22c55e", "#f5c542", "#e563a8", "#f08c1e"][i]!;
      c.beginPath(); c.roundRect(24 + i * 47, 160 - bh, 32, bh, 6); c.fill();
    });
    c.fillStyle = "#e2e8f0";
    c.font = '700 18px "PingFang SC", sans-serif';
    c.fillText("团队调度 · 全员状态", 16, h - 12);
  }
  screen.texture.needsUpdate = true;
}

/* ---------------- 行为 ---------------- */

const GAP_X = [-5.75, -3.45, -1.15, 1.15, 3.45, 5.75];
function nearestGap(x: number) {
  let best = GAP_X[0]!;
  for (const g of GAP_X) if (Math.abs(g - x) < Math.abs(best - x)) best = g;
  return best;
}
/** 生成避开工位排与绿植隔断的路径 */
function buildPath(from: THREE.Vector3, to: { x: number; z: number }): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const fromBehind = from.z < -1.85;
  const toBehind = to.z < -1.85;
  if (fromBehind && !toBehind) {
    const gap = nearestGap(from.x);
    pts.push(new THREE.Vector3(gap, 0, -3.9));
    pts.push(new THREE.Vector3(gap, 0, -0.95));
  } else if (!fromBehind && toBehind) {
    const gap = nearestGap(to.x);
    pts.push(new THREE.Vector3(gap, 0, -0.95));
    pts.push(new THREE.Vector3(gap, 0, -3.9));
  } else if (fromBehind && toBehind && Math.abs(from.x - to.x) > 1.6) {
    pts.push(new THREE.Vector3(from.x, 0, -3.95));
    pts.push(new THREE.Vector3(to.x, 0, -3.95));
  }
  // 休闲区家具带与中央通道之间走 z≈1.0 走廊
  const last = pts[pts.length - 1] ?? from;
  if (!toBehind && Math.abs(last.z - to.z) > 1.7 && to.z > 1.6 && last.z < 0.6) {
    pts.push(new THREE.Vector3(clamp(to.x * 0.75, -4.5, 4.5), 0, 1.0));
  }
  pts.push(new THREE.Vector3(to.x, 0, to.z));
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 0.12);
}

export function Office3D({
  members, selectedKey, viewMode, sceneTheme, dispatchEvent, onSelect, onActivities,
}: {
  members: OfficeMember[];
  selectedKey: string;
  viewMode: "panorama" | "patrol";
  sceneTheme: SceneTheme;
  dispatchEvent: { key: string; task: string; via: "direct" | "manager"; nonce: number } | null;
  onSelect: (key: string) => void;
  onActivities: (activities: Record<string, string>) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ members, selectedKey, viewMode, sceneTheme, dispatchEvent });
  stateRef.current = { members, selectedKey, viewMode, sceneTheme, dispatchEvent };
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const activitiesRef = useRef(onActivities);
  activitiesRef.current = onActivities;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    // 低功耗/软件渲染自适应：降分辨率、关阴影、隔帧渲染，保证不卡
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "")
      : "";
    const lowPower = /swiftshader|llvmpipe|software|angle \(google/i.test(rendererName);
    renderer.setPixelRatio(lowPower ? 0.8 : Math.min(window.devicePixelRatio, 1.6));
    renderer.shadowMap.enabled = !lowPower;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (!lowPower) {
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    }
    scene.environmentIntensity = 0.35;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);

    const room = buildRoom(scene, stateRef.current.members);
    if (lowPower) room.sun.castShadow = false;
    const rigs = new Map<string, Rig>();
    for (const member of stateRef.current.members) {
      const rig = buildCharacter(member);
      rigs.set(member.key, rig);
      scene.add(rig.root);
    }

    const chairman = buildChairman(scene);
    // 小件不投阴影，省软件渲染开销
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        mesh.geometry.computeBoundingSphere();
        const r = mesh.geometry.boundingSphere?.radius ?? 1;
        if (r < 0.09) mesh.castShadow = false;
      }
    });
    let lastDispatchNonce = 0;

    /* 活动点占用表 */
    const claimed = new Map<string, string>(); // spotId -> memberKey
    const claim = (rig: Rig, spot: Spot | null) => {
      for (const [id, key] of claimed) if (key === rig.key) claimed.delete(id);
      if (spot) claimed.set(spot.id, rig.key);
    };
    const freeSpots = (rig: Rig) =>
      LEISURE_SPOTS.filter((s) => !claimed.has(s.id) || claimed.get(s.id) === rig.key);

    let lastActivitiesJson = "";
    const publishActivities = () => {
      const record: Record<string, string> = {};
      for (const rig of rigs.values()) record[rig.key] = rig.label;
      const json = JSON.stringify(record);
      if (json !== lastActivitiesJson) {
        lastActivitiesJson = json;
        activitiesRef.current(record);
      }
    };
    const setBubble = (rig: Rig, text: string) => {
      if (rig.bubbleText === text) return;
      rig.bubbleText = text;
      if (rig.bubble) {
        rig.root.remove(rig.bubble);
        (rig.bubble.material as THREE.SpriteMaterial).map?.dispose();
        (rig.bubble.material as THREE.SpriteMaterial).dispose();
        rig.bubble = null;
      }
      if (text) {
        rig.bubble = pillSprite(text, {
          bg: "rgba(20,33,61,0.88)", fg: "#ffffff", fontPx: 34, height: 0.26,
        });
        rig.bubble.position.y = 2.38;
        rig.root.add(rig.bubble);
      }
    };

    const goTo = (rig: Rig, spot: Spot, category: Rig["category"], instant = false) => {
      claim(rig, category === "leisure" || category === "rest" ? spot : null);
      rig.category = category;
      rig.targetSpot = spot;
      rig.targetPose = spot.pose;
      rig.finalHeading = spot.heading;
      if (instant) {
        rig.root.position.set(spot.x, 0, spot.z);
        rig.root.rotation.y = spot.heading;
        rig.path = [];
        rig.phaseState = "acting";
        rig.actTimer = 10 + Math.random() * 14;
        rig.label = spot.label;
        setBubble(rig, spot.bubble);
      } else {
        rig.path = buildPath(rig.root.position.clone(), spot);
        rig.phaseState = "walking";
        rig.label = category === "desk" ? "去工位路上" : `${spot.walkLabel}路上`;
        setBubble(rig, category === "desk" ? "💼 收到任务" : "🚶 散步");
      }
      publishActivities();
    };
    const deskSpot = (rig: Rig, status: MemberStatus): Spot => ({
      id: `desk-${rig.key}`, x: DESK_X[rig.key] ?? 0, z: CHAIR_Z, heading: 0,
      pose: "desk",
      label: status === "thinking" ? "工位思考中" : "工位工作中",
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
      // 散步：连走几个点
      claim(rig, null);
      rig.category = "leisure";
      rig.targetSpot = null;
      rig.targetPose = "stand";
      rig.wanderLeft = 2 + Math.floor(Math.random() * 2);
      const [wx, wz] = WANDER_POINTS[Math.floor(Math.random() * WANDER_POINTS.length)]!;
      if (instant) {
        rig.root.position.set(wx, 0, wz);
        rig.root.rotation.y = Math.random() * Math.PI * 2;
        rig.phaseState = "acting";
        rig.actTimer = 3 + Math.random() * 3;
        rig.label = "散步中";
        setBubble(rig, "🚶 散步");
      } else {
        rig.path = buildPath(rig.root.position.clone(), { x: wx, z: wz });
        rig.phaseState = "walking";
        rig.label = "散步中";
        setBubble(rig, "🚶 散步");
      }
      publishActivities();
    };

    // 初始落位：闲着的直接在休闲区活动，派了活的在工位
    for (const member of stateRef.current.members) {
      const rig = rigs.get(member.key)!;
      if (member.status === "working" || member.status === "thinking") {
        goTo(rig, deskSpot(rig, member.status), "desk", true);
        rig.sit = 1;
      } else if (member.status === "rest") {
        goTo(rig, REST_SPOT, "rest", true);
        rig.sit = 1;
      } else {
        const preferred = INITIAL_SPOT[member.key];
        const spot = LEISURE_SPOTS.find((s) => s.id === preferred && !claimed.has(s.id));
        if (spot) {
          goTo(rig, spot, "leisure", true);
          rig.sit = spot.pose === "read" || spot.pose === "sofaRead" || spot.pose === "pod" ? 1 : 0;
        } else if (preferred === "wander") {
          rig.root.position.set(-0.6, 0, 0.9);
          rig.category = "leisure";
          rig.targetPose = "stand";
          rig.wanderLeft = 3;
          rig.path = buildPath(rig.root.position.clone(), { x: 2.4, z: 0.5 });
          rig.phaseState = "walking";
          rig.label = "散步中";
          setBubble(rig, "🚶 散步");
        } else {
          chooseLeisure(rig, true);
        }
      }
    }
    publishActivities();

    /* 相机 */
    const orbit = { theta: 0.46, phi: 1.04, radius: 13.5 };
    const camTarget = new THREE.Vector3(0, 0.7, -0.1);
    const desiredTarget = camTarget.clone();
    let desiredRadius = 13.5;
    let userZoomed = false;
    let lastMode = stateRef.current.viewMode;

    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0;
    let downPos = { x: 0, y: 0 };
    let moved = 0;
    let pinchDist = 0;
    const el = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        downAt = performance.now();
        downPos = { x: e.clientX, y: e.clientY };
        moved = 0;
      }
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        if (pts[0] && pts[1]) pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 1) {
        orbit.theta = clamp(orbit.theta - dx * 0.0055, -0.85, 1.05);
        orbit.phi = clamp(orbit.phi - dy * 0.0045, 0.62, 1.28);
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        if (pts[0] && pts[1]) {
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (pinchDist > 0 && dist > 0) {
            desiredRadius = clamp(desiredRadius * (pinchDist / dist), 5.5, 17);
            userZoomed = true;
          }
          pinchDist = dist;
        }
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && moved < 9 && performance.now() - downAt < 450;
      pointers.delete(e.pointerId);
      if (!wasTap) return;
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((downPos.x - rect.left) / rect.width) * 2 - 1,
        -((downPos.y - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects([...rigs.values()].map((r) => r.root), true);
      const key = hits[0]?.object.userData.memberKey as string | undefined;
      if (key) selectRef.current(key);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      desiredRadius = clamp(desiredRadius + e.deltaY * 0.012, 5.5, 17);
      userZoomed = true;
    };
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    const resize = () => {
      const w = mount.clientWidth || 360;
      const h = mount.clientHeight || 380;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (!userZoomed && stateRef.current.viewMode === "panorama") {
        desiredRadius = camera.aspect < 0.95 ? 18.6 : camera.aspect < 1.25 ? 15.4 : 14.1;
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    let appliedTheme: SceneTheme | null = null;
    const applyTheme = (theme: SceneTheme) => {
      const night = theme === "night";
      room.hemi.intensity = night ? 0.32 : 0.85;
      room.hemi.color.set(night ? "#8fb4ff" : "#ffffff");
      room.sun.intensity = night ? 0.35 : 2.0;
      room.sun.color.set(night ? "#93b8ff" : "#fff1d6");
      room.fill.intensity = night ? 0.18 : 0.5;
      scene.environmentIntensity = night ? 0.12 : 0.35;
      renderer.toneMappingExposure = night ? 1.0 : 1.08;
      for (const mat of room.windowMats) {
        mat.map = (night ? mat.userData.night : mat.userData.day) as THREE.Texture;
        mat.needsUpdate = true;
      }
      for (const mat of room.pendantMats) mat.emissiveIntensity = night ? 1.15 : 0.22;
      for (const mat of room.glowMats) mat.opacity = night ? 0.5 : 0;
      room.signMat.color.set(night ? "#67e8f9" : "#334155");
    };

    const clock = new THREE.Clock();
    let raf = 0;
    let screenTimer = 0;
    let frameCount = 0;
    let rafParity = 0;
    let frameTimeSum = 0;
    let degraded = false;
    let stageVisible = true;
    const visibilityObserver = new IntersectionObserver(
      (entries) => { stageVisible = entries[0]?.isIntersecting ?? true; },
      { threshold: 0.02 },
    );
    visibilityObserver.observe(mount);
    const animate = () => {
      raf = requestAnimationFrame(animate);
      rafParity += 1;
      if (lowPower && rafParity % 2 === 1) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      if (!stageVisible || document.hidden) return;
      // 自适应降级：帧率跟不上就降分辨率/关阴影，保证丝滑不卡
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
      const { members: current, selectedKey: selected, viewMode: mode, sceneTheme: theme } = stateRef.current;
      if (theme !== appliedTheme) { appliedTheme = theme; applyTheme(theme); }
      const statusByKey = new Map(current.map((m) => [m.key, m.status]));
      const amp = reduced ? 0.3 : 1;

      /* 状态 -> 行为 */
      for (const rig of rigs.values()) {
        const status = statusByKey.get(rig.key) ?? "idle";
        const want: Rig["category"] =
          status === "working" || status === "thinking" ? "desk"
          : status === "rest" ? "rest" : "leisure";
        if (want !== rig.category) {
          if (want === "desk") goTo(rig, deskSpot(rig, status), "desk");
          else if (want === "rest") {
            const restFree = !claimed.has(REST_SPOT.id) || claimed.get(REST_SPOT.id) === rig.key;
            goTo(rig, restFree ? REST_SPOT : { ...REST_SPOT, id: "read1", x: -5.0, z: 2.45, heading: 0.38 }, "rest");
          } else chooseLeisure(rig);
        } else if (want === "desk" && rig.phaseState === "acting") {
          const spot = deskSpot(rig, status);
          if (rig.label !== spot.label) {
            rig.label = spot.label;
            setBubble(rig, spot.bubble);
            publishActivities();
          }
        }

        /* 移动 */
        let moving = false;
        let speedNow = 0;
        if (rig.phaseState === "walking" && rig.path.length > 0) {
          const target = rig.path[0]!;
          const dx = target.x - rig.root.position.x;
          const dz = target.z - rig.root.position.z;
          const dist = Math.hypot(dx, dz);
          const speed = (rig.category === "desk" ? 1.85 : 1.3) * (reduced ? 0.8 : 1);
          if (dist < 0.09) {
            rig.path.shift();
            if (rig.path.length === 0) {
              rig.phaseState = "acting";
              if (rig.targetSpot) {
                rig.actTimer = rig.category === "leisure" ? 13 + Math.random() * 15 : 9999;
                rig.label = rig.targetSpot.label;
                setBubble(rig, rig.targetSpot.bubble);
              } else {
                rig.actTimer = 2.5 + Math.random() * 3;
                rig.label = "散步中";
              }
              publishActivities();
            }
          } else {
            moving = true;
            speedNow = speed;
            const step = Math.min(dist, speed * dt);
            rig.root.position.x += (dx / dist) * step;
            rig.root.position.z += (dz / dist) * step;
            rig.root.rotation.y = dampAngle(rig.root.rotation.y, Math.atan2(dx, dz), 9, dt);
            rig.walkPhase += step * 3.4;
          }
        } else if (rig.phaseState === "acting") {
          rig.root.rotation.y = dampAngle(rig.root.rotation.y, rig.finalHeading, 5, dt);
          if (rig.category === "leisure") {
            rig.actTimer -= dt;
            if (rig.actTimer <= 0) {
              if (!rig.targetSpot && rig.wanderLeft > 0) {
                rig.wanderLeft -= 1;
                const [wx, wz] = WANDER_POINTS[Math.floor(Math.random() * WANDER_POINTS.length)]!;
                rig.path = buildPath(rig.root.position.clone(), { x: wx, z: wz });
                rig.phaseState = "walking";
                rig.label = "散步中";
                setBubble(rig, "🚶 散步");
                publishActivities();
              } else {
                chooseLeisure(rig);
              }
            }
          }
        }
        rig.root.position.x = clamp(rig.root.position.x, -6.05, 6.05);
        rig.root.position.z = clamp(rig.root.position.z, -4.15, 4.3);

        /* 姿态 */
        const pose = rig.phaseState === "acting" ? rig.targetPose : "stand";
        const sitting = pose === "desk" || pose === "read" || pose === "sofaRead" || pose === "rest" || pose === "pod";
        rig.sit = damp(rig.sit, sitting ? 1 : 0, 6, dt);
        const sit = rig.sit;
        const statusNow = status;
        const thinking = pose === "desk" && statusNow === "thinking";

        let hipsY = lerp(0.82, pose === "rest" || pose === "sofaRead" ? 0.66 : 0.7, sit);
        let torsoX = 0;
        let torsoZ = 0;
        let headX = 0;
        let headZ = 0;
        let headY = 0;
        let armLX = -0.08, armRX = -0.08, armLZ = -0.14, armRZ = 0.14;
        let elbL = -0.25, elbR = -0.25;
        let legSwing = 0;
        let kneeBend = 0;
        let rootY = 0;
        const breathe = Math.sin(t * 1.9 + rig.phase) * 0.012 * amp;

        if (moving) {
          legSwing = Math.sin(rig.walkPhase) * 0.62 * amp;
          kneeBend = Math.max(0, Math.sin(rig.walkPhase - 0.7)) * 0.7 * amp;
          armLX = Math.sin(rig.walkPhase) * 0.55 * amp;
          armRX = -Math.sin(rig.walkPhase) * 0.55 * amp;
          elbL = elbR = -0.45;
          torsoX = 0.07;
          torsoZ = Math.sin(rig.walkPhase) * 0.045 * amp;
          rootY = Math.abs(Math.sin(rig.walkPhase)) * 0.045 * amp;
          headY = Math.sin(t * 0.9 + rig.phase) * 0.14;
        } else if (pose === "desk" && thinking) {
          torsoX = -0.09;
          headX = -0.22;
          headZ = 0.16;
          armLX = -0.75; elbL = -0.5;
          armRX = -0.55; elbR = -2.15;
        } else if (pose === "desk") {
          torsoX = 0.13;
          headX = 0.14 + Math.sin(t * 2.6 + rig.phase) * 0.035 * amp;
          armLX = -0.82 + Math.sin(t * 10.5 + rig.phase) * 0.09 * amp;
          armRX = -0.82 + Math.sin(t * 10.5 + rig.phase + Math.PI) * 0.09 * amp;
          elbL = -0.42 + Math.sin(t * 13 + rig.phase) * 0.14 * amp;
          elbR = -0.42 + Math.sin(t * 13 + rig.phase + 2.1) * 0.14 * amp;
          rootY = Math.abs(Math.sin(t * 5.2 + rig.phase)) * 0.012 * amp;
        } else if (pose === "read" || pose === "sofaRead" || pose === "pod") {
          torsoX = pose === "pod" ? 0.05 : 0.1;
          headX = 0.4 + Math.sin(t * 0.8 + rig.phase) * 0.04;
          headY = Math.sin(t * 0.55 + rig.phase) * 0.12;
          armLX = -0.58; armLZ = -0.3; elbL = -0.8;
          const flip = Math.max(0, Math.sin(t * 0.7 + rig.phase)) ** 8;
          armRX = -0.58 - flip * 0.35; armRZ = 0.3; elbR = -0.8 - flip * 0.5;
        } else if (pose === "rest") {
          torsoX = -0.3;
          headX = -0.12;
          headZ = 0.28;
          armLX = -0.35; elbL = -0.55;
          armRX = -0.35; elbR = -0.55;
          hipsY += Math.sin(t * 0.85 + rig.phase) * 0.012;
        } else if (pose === "treadmill") {
          const run = t * 9.5 + rig.phase;
          legSwing = Math.sin(run) * 0.85 * amp;
          kneeBend = Math.max(0, Math.sin(run - 0.8)) * 1.05 * amp;
          armLX = Math.sin(run) * 0.7 * amp;
          armRX = -Math.sin(run) * 0.7 * amp;
          elbL = elbR = -1.15;
          torsoX = 0.14;
          rootY = 0.185 + Math.abs(Math.sin(run)) * 0.07 * amp;
          headX = -0.05;
        } else if (pose === "yoga") {
          const cycle = (t * 0.55 + rig.phase) % (Math.PI * 2);
          const raise = (Math.sin(cycle) + 1) / 2;
          armLZ = lerp(-0.2, -2.75, raise);
          armRZ = lerp(0.2, 2.75, raise);
          armLX = armRX = -0.1;
          elbL = elbR = -0.12;
          torsoZ = Math.sin(cycle) * 0.16 * amp;
          torsoX = Math.max(0, Math.sin(cycle + 1.2)) * 0.22;
          headX = -0.12 * raise;
          rootY = 0.05;
        } else if (pose === "dumbbell") {
          const curlL = (Math.sin(t * 2.6 + rig.phase) + 1) / 2;
          const curlR = (Math.sin(t * 2.6 + rig.phase + Math.PI) + 1) / 2;
          armLX = -0.3; armRX = -0.3;
          elbL = -0.25 - curlL * 1.75 * amp;
          elbR = -0.25 - curlR * 1.75 * amp;
          torsoX = 0.06;
          hipsY -= Math.abs(Math.sin(t * 2.6 + rig.phase)) * 0.03;
          headX = 0.08;
        } else if (pose === "coffee") {
          const sip = Math.max(0, Math.sin(t * 0.65 + rig.phase)) ** 6;
          armRX = -0.4 - sip * 0.25;
          elbR = -0.75 - sip * 1.25;
          armLX = -0.15; elbL = -0.35;
          headX = -0.14 * sip + Math.sin(t * 0.7 + rig.phase) * 0.05;
          headY = Math.sin(t * 0.45 + rig.phase) * 0.3;
          torsoZ = Math.sin(t * 1.3 + rig.phase) * 0.03;
        } else if (pose === "whiteboard") {
          armRX = -2.1 + Math.sin(t * 1.6 + rig.phase) * 0.22 * amp;
          elbR = -0.25;
          armLX = -0.2; elbL = -0.7;
          headX = -0.18;
          headY = Math.sin(t * 0.8 + rig.phase) * 0.16;
        } else if (pose === "window") {
          armLX = 0.32; armRX = 0.32;
          elbL = elbR = -0.5;
          headX = -0.16;
          torsoX = -0.04;
        } else {
          headY = Math.sin(t * 0.6 + rig.phase) * 0.38;
          torsoZ = Math.sin(t * 1.1 + rig.phase) * 0.025;
          armLX += Math.sin(t * 1.4 + rig.phase) * 0.06 * amp;
          armRX -= Math.sin(t * 1.4 + rig.phase) * 0.06 * amp;
        }

        // 眨眼（丝滑小动作）
        const blinkCycle = (t * 0.45 + rig.phase) % 1;
        const blink = blinkCycle > 0.965 ? Math.max(0.08, Math.abs(blinkCycle - 0.9825) / 0.0175) : 1;
        for (const eye of rig.eyes) eye.scale.y = (eye.geometry.type === "SphereGeometry" ? 1 : 1) * blink * (rig.eyes.indexOf(eye) % 2 === 0 ? 1.1 : 1);
        const rate = moving || pose === "treadmill" || pose === "desk" ? 16 : 7;
        rig.hips.position.y = damp(rig.hips.position.y, hipsY + breathe, 8, dt);
        rig.root.position.y = damp(rig.root.position.y, rootY, 14, dt);
        rig.torso.rotation.x = damp(rig.torso.rotation.x, torsoX, 7, dt);
        rig.torso.rotation.z = damp(rig.torso.rotation.z, torsoZ, 7, dt);
        rig.head.rotation.x = damp(rig.head.rotation.x, headX, 7, dt);
        rig.head.rotation.y = damp(rig.head.rotation.y, headY, 5, dt);
        rig.head.rotation.z = damp(rig.head.rotation.z, headZ, 7, dt);
        rig.armL.shoulder.rotation.x = damp(rig.armL.shoulder.rotation.x, armLX, rate, dt);
        rig.armR.shoulder.rotation.x = damp(rig.armR.shoulder.rotation.x, armRX, rate, dt);
        rig.armL.shoulder.rotation.z = damp(rig.armL.shoulder.rotation.z, armLZ, 7, dt);
        rig.armR.shoulder.rotation.z = damp(rig.armR.shoulder.rotation.z, armRZ, 7, dt);
        rig.armL.elbow.rotation.x = damp(rig.armL.elbow.rotation.x, elbL, rate, dt);
        rig.armR.elbow.rotation.x = damp(rig.armR.elbow.rotation.x, elbR, rate, dt);
        const thighBase = -1.42 * sit;
        const shinBase = 1.42 * sit;
        rig.legL.hip.rotation.x = damp(rig.legL.hip.rotation.x, thighBase + legSwing * (1 - sit), rate, dt);
        rig.legR.hip.rotation.x = damp(rig.legR.hip.rotation.x, thighBase - legSwing * (1 - sit), rate, dt);
        const kneeL = shinBase + (moving || pose === "treadmill" ? kneeBend : 0);
        const kneeR = shinBase + (moving || pose === "treadmill"
          ? Math.max(0, Math.sin((pose === "treadmill" ? t * 9.5 + rig.phase : rig.walkPhase) - 0.8 + Math.PI)) * (pose === "treadmill" ? 1.05 : 0.7) * amp
          : 0);
        rig.legL.knee.rotation.x = damp(rig.legL.knee.rotation.x, kneeL, rate, dt);
        rig.legR.knee.rotation.x = damp(rig.legR.knee.rotation.x, kneeR, rate, dt);
        if (pose === "yoga" && !moving) {
          rig.legR.hip.rotation.z = damp(rig.legR.hip.rotation.z, 0.55, 5, dt);
          rig.legR.knee.rotation.x = damp(rig.legR.knee.rotation.x, 1.5, 5, dt);
        } else {
          rig.legR.hip.rotation.z = damp(rig.legR.hip.rotation.z, 0, 5, dt);
        }

        // 道具显隐
        const acting = rig.phaseState === "acting";
        rig.book.visible = acting && (pose === "read" || pose === "sofaRead" || pose === "pod");
        rig.mug.visible = acting && pose === "coffee";
        const lifting = acting && pose === "dumbbell";
        rig.dumbL.visible = lifting;
        rig.dumbR.visible = lifting;

        // 状态环 + 选中脉冲 + 气泡浮动
        const isSelected = rig.key === selected;
        rig.ring.material.color.set(STATUS_COLOR[status]);
        rig.disc.material.color.set(STATUS_COLOR[status]);
        rig.ring.material.opacity = isSelected ? 1 : 0.55;
        const pulse = isSelected && !reduced ? 1 + Math.sin(t * 4) * 0.1 : 1;
        rig.ring.scale.setScalar(pulse);
        rig.disc.scale.setScalar(pulse);
        if (rig.bubble) rig.bubble.position.y = 2.38 + Math.sin(t * 2.1 + rig.phase) * 0.035 * amp;
        void speedNow;
      }

      /* 角色间轻微避让 */
      const rigList = [...rigs.values()];
      for (let i = 0; i < rigList.length; i++) {
        for (let j = i + 1; j < rigList.length; j++) {
          const a = rigList[i]!;
          const b = rigList[j]!;
          const dx = b.root.position.x - a.root.position.x;
          const dz = b.root.position.z - a.root.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.001 && dist < 0.58) {
            const push = ((0.58 - dist) / dist) * 0.35 * dt;
            if (a.phaseState === "walking") { a.root.position.x -= dx * push; a.root.position.z -= dz * push; }
            if (b.phaseState === "walking") { b.root.position.x += dx * push; b.root.position.z += dz * push; }
          }
        }
      }

      /* 董事长：老板椅喝茶巡场；派指令时指着人说话 */
      {
        const ev = stateRef.current.dispatchEvent;
        if (ev && ev.nonce !== lastDispatchNonce) {
          lastDispatchNonce = ev.nonce;
          chairman.pointUntil = t + 4.6;
          chairman.pointKey = ev.via === "manager" ? "muse" : ev.key;
          const targetName = current.find((m) => m.key === ev.key)?.name ?? "";
          const shortTask = ev.task.length > 15 ? `${ev.task.slice(0, 15)}…` : ev.task;
          const text = ev.via === "manager"
            ? `Muse，安排一下：${shortTask}`
            : `${targetName}，${shortTask}`;
          if (chairman.bubble) {
            chairman.root.remove(chairman.bubble);
            (chairman.bubble.material as THREE.SpriteMaterial).map?.dispose();
            (chairman.bubble.material as THREE.SpriteMaterial).dispose();
          }
          chairman.bubbleText = text;
          chairman.bubble = pillSprite(text, {
            bg: "rgba(255,255,255,0.96)", fg: "#14213d", fontPx: 34, height: 0.34,
          });
          chairman.bubble.position.y = 2.78;
          chairman.root.add(chairman.bubble);
        }
        const pointing = t < chairman.pointUntil;
        if (!pointing && chairman.bubble) {
          chairman.root.remove(chairman.bubble);
          (chairman.bubble.material as THREE.SpriteMaterial).map?.dispose();
          (chairman.bubble.material as THREE.SpriteMaterial).dispose();
          chairman.bubble = null;
          chairman.bubbleText = "";
        }
        let headingTarget = chairman.homeHeading + Math.sin(t * 0.22) * 0.16 * amp;
        if (pointing) {
          const targetRig = rigs.get(chairman.pointKey);
          if (targetRig) {
            headingTarget = Math.atan2(
              targetRig.root.position.x - chairman.root.position.x,
              targetRig.root.position.z - chairman.root.position.z,
            );
          }
        }
        chairman.root.rotation.y = dampAngle(chairman.root.rotation.y, headingTarget, 4.5, dt);
        // 右手：指人 / 搭扶手
        const pointPulse = pointing ? Math.sin(t * 5.2) * 0.07 * amp : 0;
        chairman.armR.shoulder.rotation.x = damp(chairman.armR.shoulder.rotation.x, pointing ? -1.52 + pointPulse : -0.28, 7, dt);
        chairman.armR.shoulder.rotation.z = damp(chairman.armR.shoulder.rotation.z, pointing ? 0.06 : 0.42, 7, dt);
        chairman.armR.elbow.rotation.x = damp(chairman.armR.elbow.rotation.x, pointing ? -0.06 : -0.55, 7, dt);
        // 左手品茶：周期性举杯
        const sip = pointing ? 0 : Math.max(0, Math.sin(t * 0.5 + 1.2)) ** 5;
        chairman.armL.shoulder.rotation.x = damp(chairman.armL.shoulder.rotation.x, -0.55 - sip * 0.3, 6, dt);
        chairman.armL.elbow.rotation.x = damp(chairman.armL.elbow.rotation.x, -0.95 - sip * 0.85, 6, dt);
        chairman.head.rotation.x = damp(chairman.head.rotation.x, pointing ? -0.05 : -0.16 * sip, 6, dt);
        chairman.head.rotation.y = damp(chairman.head.rotation.y, pointing ? 0 : Math.sin(t * 0.3) * 0.34 * amp, 4, dt);
        chairman.torso.rotation.x = damp(chairman.torso.rotation.x, pointing ? 0.1 : -0.05 + Math.sin(t * 1.1) * 0.012 * amp, 5, dt);
        // 翘着的脚尖轻点
        chairman.legR.knee.rotation.x = 1.05 + Math.sin(t * 2.2) * 0.05 * amp;
        if (chairman.bubble) chairman.bubble.position.y = 2.78 + Math.sin(t * 2.4) * 0.03 * amp;
        for (const puff of chairman.steam) {
          const seed = puff.userData.seed as number;
          const cycle = (t * 0.35 + seed) % 1;
          puff.position.y = 0.85 + cycle * 0.42;
          puff.position.x = -1.05 + seed * 0.14 + Math.sin(t * 1.6 + seed * 9) * 0.03;
          const mat = puff.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.42 * (1 - cycle);
          puff.scale.setScalar(0.7 + cycle * 1.1);
        }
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
      for (const paper of room.papers) {
        const seed = paper.userData.seed as number;
        const a = t * 0.14 * amp + seed;
        paper.position.set(
          Math.sin(a * 1.7) * 3.4,
          2.35 + Math.sin(t * 0.7 * amp + seed * 2) * 0.4,
          Math.cos(a * 1.3) * 1.9 + 0.2,
        );
        paper.rotation.set(t * 0.5 * amp + seed, t * 0.7 * amp + seed * 2, Math.sin(t + seed) * 0.6);
      }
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

      /* 相机：全景 / 巡查跟随选中成员 */
      if (mode !== lastMode) {
        lastMode = mode;
        userZoomed = false;
        if (mode === "patrol") desiredRadius = 6.4;
        else resize();
      }
      if (mode === "patrol") {
        const rig = rigs.get(selected);
        if (rig) desiredTarget.set(rig.root.position.x, 0.95, rig.root.position.z);
      } else {
        desiredTarget.set(0, 0.7, -0.1);
      }
      camTarget.lerp(desiredTarget, 1 - Math.exp(-4.5 * dt));
      orbit.radius = damp(orbit.radius, desiredRadius, 4.5, dt);
      camera.position.set(
        camTarget.x + orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta),
        camTarget.y + orbit.radius * Math.cos(orbit.phi),
        camTarget.z + orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta),
      );
      camera.lookAt(camTarget);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      visibilityObserver.disconnect();
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("wheel", onWheel);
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
    <div
      ref={mountRef}
      className="h-full w-full"
      role="img"
      aria-label="3D 办公室：没任务时成员散步、运动、看书，派活后自动回工位工作；可拖动旋转，点成员选中"
    />
  );
}
