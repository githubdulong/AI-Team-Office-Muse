/* 障碍物避让寻路：家具/墙体/栏杆都是实体障碍，走路必须绕过去，不穿模。
 * 网格 A*（0.15 步长）+ 视线拉直；起点/终点所在的那件家具豁免
 * （坐在椅子/沙发上的人要能起身离开、也能走回座位），其余一律绕行。
 * 纯逻辑无 three 依赖，可独立脚本验证可达性与路径净空。 */

export interface NavPoint { x: number; z: number }
export type Obstacle =
  | { kind: "box"; minX: number; maxX: number; minZ: number; maxZ: number }
  | { kind: "circle"; cx: number; cz: number; r: number };

const boxOb = (cx: number, cz: number, hw: number, hd: number): Obstacle => ({
  kind: "box", minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd,
});
const circleOb = (cx: number, cz: number, r: number): Obstacle => ({ kind: "circle", cx, cz, r });

/* 一楼障碍物（与 Office3D 家具坐标一一对应） */
export const OFFICE_OBSTACLES_F1: Obstacle[] = [
  // 工位桌 + 工学椅（5 个工位）
  ...[-4.6, -2.3, 0, 2.3, 4.6].map((x) => boxOb(x, -0.95, x === 0 ? 1.0 : 0.86, 0.46)),
  ...[-4.6, -2.3, 0, 2.3, 4.6].map((x) => boxOb(x, -1.6, 0.3, 0.3)),
  // 绿植隔断 + 立柱（±3.45 两处留过道，成员经此绕进工位区，不穿隔断）
  ...[-5.75, -1.15, 1.15, 5.75].map((x) => boxOb(x, -0.1, 0.525, 0.19)),
  ...[-5.35, -1.15, 1.15, 5.75].map((x) => boxOb(x, -0.05, 0.09, 0.09)),
  // 后排房间前墙（杂物间/卫生间/茶水间/财务室）：墙体实体，只留四扇门洞
  // 门洞中心 -4.3/-1.8/1.4/4.9、宽 1.02，进屋必须走门口（门近人自动开）
  ...[[-5.38, -4.81], [-3.79, -2.31], [-1.29, 0.89], [1.91, 4.39], [5.41, 6.62]]
    .map(([minX, maxX]) => ({ kind: "box" as const, minX: minX!, maxX: maxX!, minZ: -3.16, maxZ: -3.0 })),
  // 房间隔墙（x -3.2/-0.4/3.2，z -4.63..-3.09）：跨房间只能出门再进门
  ...[-3.2, -0.4, 3.2].map((x) => boxOb(x, -3.86, 0.06, 0.77)),
  // 房间内家具：杂物货架 / 马桶 / 洗手台 / 茶水柜台 / 冰箱 / 财务桌 / 保险柜 / 文件柜
  boxOb(-4.3, -4.35, 0.9, 0.25),
  circleOb(-2.35, -4.25, 0.32),
  boxOb(-1.25, -4.3, 0.38, 0.26),
  boxOb(1.15, -4.3, 0.85, 0.3),
  boxOb(2.72, -4.28, 0.34, 0.34),
  boxOb(4.75, -4.15, 0.75, 0.38),
  boxOb(5.85, -4.25, 0.36, 0.34),
  boxOb(3.85, -4.35, 0.32, 0.26),
  // 左侧楼梯本体（上下楼走楼梯段，不从侧面穿）
  boxOb(-6.0, -0.59, 0.56, 1.83),
  // 阅读区：书柜 / 单人椅 / 沙发 / 茶几 / 落地灯
  boxOb(-6.25, 2.5, 0.19, 1.3),
  boxOb(-5.0, 2.45, 0.52, 0.45),
  boxOb(-3.62, 3.22, 0.52, 0.45),
  boxOb(-1.95, 3.55, 1.1, 0.43),
  circleOb(-2.6, 2.15, 0.5),
  circleOb(-5.85, 3.6, 0.19),
  // 落地白板画架
  boxOb(-1.15, 1.58, 0.9, 0.16),
  // 圆桌 + 圆凳
  circleOb(2.75, 0.95, 0.72),
  circleOb(2.05, 1.5, 0.27),
  circleOb(3.45, 0.45, 0.27),
  // 健身区：跑步机 / 哑铃架 / 健身球 / 沙袋 / 瑜伽垫卷 / 壶铃
  boxOb(4.88, 2.3, 0.48, 0.95),
  boxOb(6.05, 3.55, 0.2, 0.75),
  circleOb(6.0, 0.95, 0.4),
  boxOb(5.75, -0.85, 0.55, 0.3),
  boxOb(2.25, 4.25, 0.38, 0.11),
  circleOb(4.35, 4.15, 0.16),
  // 茶水间门口：吧凳 + 饮水机（吧凳半径留出门道，别把茶水间门封死）
  circleOb(0.72, -2.62, 0.24),
  circleOb(2.08, -2.62, 0.24),
  boxOb(2.62, -2.78, 0.2, 0.2),
  // 盆栽绿植
  circleOb(-6.05, 4.25, 0.32),
  circleOb(6.15, 4.3, 0.3),
  circleOb(0.55, 4.35, 0.25),
  circleOb(6.15, -1.85, 0.27),
  // 前台接待桌
  boxOb(0.95, 4.32, 0.95, 0.28),
  // 鱼鱼迎宾角（不从鱼队身上穿过去）
  boxOb(-4.75, 4.52, 1.55, 0.36),
];

/* 二楼障碍物 */
export const OFFICE_OBSTACLES_F2: Obstacle[] = [
  // 前沿栏杆（董事长办公室 + 会议室玻璃墙 + 露台栏杆，整排实体）
  { kind: "box", minX: -5.4, maxX: 6.62, minZ: -0.04, maxZ: 0.08 },
  // 办公室/会议室隔墙（留连接门洞 z -1.58..-0.72）
  { kind: "box", minX: 0.35, maxX: 0.49, minZ: -4.72, maxZ: -1.58 },
  { kind: "box", minX: 0.35, maxX: 0.49, minZ: -0.72, maxZ: 0.02 },
  // 会议室/露台隔墙（留露台门洞 z -1.07..-0.17）
  { kind: "box", minX: 3.56, maxX: 3.68, minZ: -4.66, maxZ: -1.07 },
  { kind: "box", minX: 3.56, maxX: 3.68, minZ: -0.17, maxZ: 0.02 },
  // 董事长老板椅 + 本人 / 茶桌 / 休息榻 / 书柜 / 绿植 / 会客椅
  boxOb(-2.45, -3.95, 0.5, 0.42),
  circleOb(-3.37, -3.36, 0.4),
  boxOb(-5.45, -4.08, 0.98, 0.44),
  boxOb(-0.62, -4.38, 0.75, 0.2),
  circleOb(-4.15, -4.25, 0.36),
  boxOb(-3.7, -0.95, 0.52, 0.45),
  boxOb(-2.45, -0.85, 0.52, 0.45),
  // 会议长桌 + 六椅 + 绿植
  boxOb(2.05, -2.55, 1.5, 0.59),
  ...[1.25, 2.05, 2.85].flatMap((x) => [boxOb(x, -3.47, 0.26, 0.26), boxOb(x, -1.63, 0.26, 0.26)]),
  circleOb(3.28, -4.25, 0.34),
  // 露台桌椅 + 花箱
  circleOb(5.35, -1.55, 0.42),
  boxOb(4.65, -1.55, 0.45, 0.4),
  boxOb(6.05, -1.55, 0.45, 0.4),
  boxOb(4.25, -0.42, 0.43, 0.2),
  boxOb(6.15, -0.42, 0.43, 0.2),
];

export function pointInObstacle(p: NavPoint, ob: Obstacle, inflate = 0): boolean {
  if (ob.kind === "box") {
    return p.x > ob.minX - inflate && p.x < ob.maxX + inflate
      && p.z > ob.minZ - inflate && p.z < ob.maxZ + inflate;
  }
  const dx = p.x - ob.cx;
  const dz = p.z - ob.cz;
  const r = ob.r + inflate;
  return dx * dx + dz * dz < r * r;
}

/** 线段是否与障碍物（按半径膨胀）相交：解析求交，端点豁免由调用方过滤 */
export function segmentBlocked(
  a: NavPoint, b: NavPoint, obstacles: Obstacle[], radius: number,
): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const ob of obstacles) {
    if (ob.kind === "circle") {
      const r = ob.r + radius;
      const lenSq = dx * dx + dz * dz;
      const f = lenSq === 0 ? 0
        : Math.min(1, Math.max(0, ((ob.cx - a.x) * dx + (ob.cz - a.z) * dz) / lenSq));
      const px = a.x + dx * f - ob.cx;
      const pz = a.z + dz * f - ob.cz;
      if (px * px + pz * pz < r * r) return true;
    } else {
      // slab 法：线段参数区间与膨胀 AABB 求交
      let tMin = 0;
      let tMax = 1;
      const axes: [number, number, number, number][] = [
        [a.x, dx, ob.minX - radius, ob.maxX + radius],
        [a.z, dz, ob.minZ - radius, ob.maxZ + radius],
      ];
      let hit = true;
      for (const [start, dir, lo, hi] of axes) {
        if (Math.abs(dir) < 1e-9) {
          if (start < lo || start > hi) { hit = false; break; }
        } else {
          let t1 = (lo - start) / dir;
          let t2 = (hi - start) / dir;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tMin = Math.max(tMin, t1);
          tMax = Math.min(tMax, t2);
          if (tMin > tMax) { hit = false; break; }
        }
      }
      if (hit) return true;
    }
  }
  return false;
}

export interface NavBounds { minX: number; maxX: number; minZ: number; maxZ: number }
export const F1_BOUNDS: NavBounds = { minX: -6.45, maxX: 6.45, minZ: -4.42, maxZ: 4.72 };
export const F2_BOUNDS: NavBounds = { minX: -6.5, maxX: 6.55, minZ: -4.62, maxZ: -0.18 };

const CELL = 0.15;

/**
 * A* 绕障路径（不含起点、含终点）。终点在家具里（如座位）时豁免该家具；
 * snapTarget 时终点落在家具内先吸附到最近空地（串门/熊哥点地用）。
 * 实在到不了则返回走到离终点最近可达点的路径，绝不直线穿过去。
 */
export function findPath(
  from: NavPoint,
  to: NavPoint,
  obstacles: Obstacle[],
  bounds: NavBounds,
  radius: number,
  opts: { snapTarget?: boolean } = {},
): NavPoint[] {
  let target = { ...to };
  const exempt = new Set<Obstacle>();
  for (const ob of obstacles) {
    if (pointInObstacle(from, ob)) exempt.add(ob);
    if (!opts.snapTarget && pointInObstacle(target, ob)) exempt.add(ob);
  }
  const active = obstacles.filter((ob) => !exempt.has(ob));
  const cols = Math.floor((bounds.maxX - bounds.minX) / CELL) + 1;
  const rows = Math.floor((bounds.maxZ - bounds.minZ) / CELL) + 1;
  const cellCenter = (cx: number, cz: number): NavPoint => ({
    x: bounds.minX + cx * CELL,
    z: bounds.minZ + cz * CELL,
  });
  const toCell = (p: NavPoint) => ({
    cx: Math.min(cols - 1, Math.max(0, Math.round((p.x - bounds.minX) / CELL))),
    cz: Math.min(rows - 1, Math.max(0, Math.round((p.z - bounds.minZ) / CELL))),
  });
  const blocked = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const p = cellCenter(cx, cz);
      for (const ob of active) {
        if (pointInObstacle(p, ob, radius)) { blocked[cz * cols + cx] = 1; break; }
      }
    }
  }
  const start = toCell(from);
  let goal = toCell(target);
  blocked[start.cz * cols + start.cx] = 0;
  if (opts.snapTarget && blocked[goal.cz * cols + goal.cx]) {
    // 螺旋找最近空地作为落点
    let found: { cx: number; cz: number } | null = null;
    for (let ring = 1; ring <= 14 && !found; ring++) {
      for (let dz = -ring; dz <= ring && !found; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cx = goal.cx + dx;
          const cz = goal.cz + dz;
          if (cx < 0 || cz < 0 || cx >= cols || cz >= rows) continue;
          if (!blocked[cz * cols + cx]) { found = { cx, cz }; break; }
        }
      }
    }
    if (found) {
      goal = found;
      target = cellCenter(goal.cx, goal.cz);
    }
  }
  blocked[goal.cz * cols + goal.cx] = 0;

  const total = cols * rows;
  const gScore = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const startIdx = start.cz * cols + start.cx;
  const goalIdx = goal.cz * cols + goal.cx;
  gScore[startIdx] = 0;
  const heuristic = (idx: number) => {
    const cx = idx % cols;
    const cz = Math.floor(idx / cols);
    return Math.hypot(cx - goal.cx, cz - goal.cz) * CELL;
  };
  // 二叉堆 open list
  const heap: number[] = [startIdx];
  const fScore = new Float64Array(total).fill(Infinity);
  fScore[startIdx] = heuristic(startIdx);
  const heapPush = (idx: number) => {
    heap.push(idx);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (fScore[heap[parent]!]! <= fScore[heap[i]!]!) break;
      [heap[parent], heap[i]] = [heap[i]!, heap[parent]!];
      i = parent;
    }
  };
  const heapPop = (): number => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heap.length && fScore[heap[left]!]! < fScore[heap[smallest]!]!) smallest = left;
        if (right < heap.length && fScore[heap[right]!]! < fScore[heap[smallest]!]!) smallest = right;
        if (smallest === i) break;
        [heap[smallest], heap[i]] = [heap[i]!, heap[smallest]!];
        i = smallest;
      }
    }
    return top;
  };
  let bestIdx = startIdx;
  let bestDist = heuristic(startIdx);
  let reached = false;
  while (heap.length > 0) {
    const cur = heapPop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const curDist = heuristic(cur);
    if (curDist < bestDist) { bestDist = curDist; bestIdx = cur; }
    if (cur === goalIdx) { reached = true; break; }
    const cx = cur % cols;
    const cz = Math.floor(cur / cols);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (blocked[nIdx] || closed[nIdx]) continue;
        // 斜走不许切墙角
        if (dx !== 0 && dz !== 0
          && (blocked[cz * cols + nx] || blocked[nz * cols + cx])) continue;
        const step = CELL * (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1);
        const tentative = gScore[cur]! + step;
        if (tentative < gScore[nIdx]!) {
          gScore[nIdx] = tentative;
          cameFrom[nIdx] = cur;
          fScore[nIdx] = tentative + heuristic(nIdx);
          heapPush(nIdx);
        }
      }
    }
  }
  const endIdx = reached ? goalIdx : bestIdx;
  const cells: NavPoint[] = [];
  let cur = endIdx;
  while (cur !== -1 && cur !== startIdx) {
    cells.push(cellCenter(cur % cols, Math.floor(cur / cols)));
    cur = cameFrom[cur]!;
  }
  cells.reverse();
  if (reached) {
    // 最后一格换成真实终点（座位/站位精确落位）
    if (cells.length > 0) cells[cells.length - 1] = target;
    else cells.push(target);
  }
  // 视线拉直：能直达就少拐弯，但拉直的线段必须全程不碰障碍物
  const smoothRadius = Math.max(0.1, radius - 0.04);
  const path: NavPoint[] = [];
  let anchor: NavPoint = { ...from };
  let i = 0;
  while (i < cells.length) {
    let far = i;
    for (let j = cells.length - 1; j > i; j--) {
      if (!segmentBlocked(anchor, cells[j]!, active, smoothRadius)) { far = j; break; }
    }
    path.push(cells[far]!);
    anchor = cells[far]!;
    i = far + 1;
  }
  return path.filter((p, idx) => idx === 0
    || Math.hypot(p.x - path[idx - 1]!.x, p.z - path[idx - 1]!.z) > 0.05);
}

/**
 * 硬碰撞兜底：走动中被人群避让推偏时，把人推出家具膨胀区，
 * 保证画面上永远不穿模。nearTarget 内的终点家具不推（要坐下/站到跟前）。
 */
export function resolveCollision(
  pos: NavPoint,
  obstacles: Obstacle[],
  radius: number,
  skipNear?: NavPoint | null,
): void {
  for (const ob of obstacles) {
    if (skipNear && pointInObstacle(skipNear, ob)) continue;
    if (!pointInObstacle(pos, ob, radius)) continue;
    if (ob.kind === "circle") {
      const dx = pos.x - ob.cx;
      const dz = pos.z - ob.cz;
      const dist = Math.hypot(dx, dz) || 0.001;
      const want = ob.r + radius;
      pos.x = ob.cx + (dx / dist) * want;
      pos.z = ob.cz + (dz / dist) * want;
    } else {
      const pushLeft = pos.x - (ob.minX - radius);
      const pushRight = (ob.maxX + radius) - pos.x;
      const pushBack = pos.z - (ob.minZ - radius);
      const pushFront = (ob.maxZ + radius) - pos.z;
      const min = Math.min(pushLeft, pushRight, pushBack, pushFront);
      if (min === pushLeft) pos.x = ob.minX - radius;
      else if (min === pushRight) pos.x = ob.maxX + radius;
      else if (min === pushBack) pos.z = ob.minZ - radius;
      else pos.z = ob.maxZ + radius;
    }
  }
}
