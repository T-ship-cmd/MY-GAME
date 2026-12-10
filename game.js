/* ============================================================
 * 回声迷航 Echo Drift
 * 一款「声波探路」的黑暗迷宫小游戏
 * 技术：原生 HTML5 Canvas + WebAudio 合成音效，无任何外部依赖
 * 操作：WASD/方向键移动 · 空格/鼠标点击发射声波 · Esc 暂停
 *       手机：左下摇杆移动 · 右下按钮发射声波
 * ============================================================ */

'use strict';

/* ==================== 一、全局配置 ==================== */

let TILE = 40;                   // 每格像素（随屏幕与关卡自适应，见 computeTile）
const PLAYER_SPEED = 3.5;        // 玩家速度（格/秒）
const PLAYER_RADIUS = 0.30;      // 玩家碰撞半径（格）
const CRYSTAL_PER_WAVE = 3;      // 每收集 3 个晶体，才能发射一次声波
const DETECT_RADIUS = 6.5;       // 暗影「发现」玩家的距离（需无墙遮挡）
const CHASE_SPEED_MULT = 1.45;   // 追击时速度倍率
const ENEMY_HP = 2;              // 普通暗影血量
const BOSS_HP = 4;               // Boss 血量
const BOSS_SPEED = 1.55;         // Boss 追击速度（比小怪慢）
const WAVE_MAX_R = 6.5;          // 声波最大半径（格）
const WAVE_SPEED = 9.5;          // 声波扩散速度（格/秒）
const MEMORY_DECAY = 0.10;       // 记忆衰减速度（/秒），越小余晖越久
const LIGHT_RADIUS = 2.1;        // 玩家自身微光半径（格）
const MAX_LIVES = 3;

// 三个关卡的配置：迷宫尺寸 / 敌人数量 / 晶体数量 / 敌人速度
// chase: 怪物发现玩家后会持续追击（第一关关闭，保持原样）
// chest: 通关口放置技能箱   boss: 出口周围出现 Boss
const LEVELS = [
  { name: '回声初醒', desc: '收集晶体，找到绿色出口', cols: 17, rows: 13, enemies: 1, crystals: 11, enemySpeed: 2.0, chase: false, chest: false, boss: false },
  { name: '暗影回廊', desc: '暗影会追击你 · 通关口有技能箱', cols: 21, rows: 15, enemies: 2, crystals: 15, enemySpeed: 2.35, chase: true, chest: true, boss: false },
  { name: '深渊回响', desc: '出口由 Boss 看守，善用技能', cols: 25, rows: 17, enemies: 3, crystals: 18, enemySpeed: 2.65, chase: true, chest: false, boss: true },
];

/* ---- 技能定义 ----
 * 三个技能框：第 1 格固定为「声波」（控制/眩晕，不参与选择）。
 * 第 2、3 格来自技能箱：箱子刷出 3 个候选技能，从中选 2 个装备。
 * 候选一定是「攻击型 + 防御型」混合，attack 打伤害，defense 保命。
 */
const SKILL_SONAR = {
  id: 'sonar', name: '声波', icon: '◎', type: 'control', cost: 3,
  damage: 0, stun: 1.7, range: WAVE_MAX_R, speed: WAVE_SPEED,
  color: '#22e6ff', kind: 'ring',
  desc: '基础探路：大范围点亮，眩晕暗影',
};

const SKILL_POOL = [
  // ---- 攻击型 ----
  { id: 'pulse', name: '脉冲波', icon: '◉', type: 'attack', cost: 5, damage: 2, stun: 1.1, range: 5.5, speed: 12, color: '#ff9d3d', kind: 'ring', desc: '近距离爆发，秒杀普通暗影' },
  { id: 'beam', name: '聚焦射线', icon: '➤', type: 'attack', cost: 6, damage: 3, stun: 1.2, range: 9.0, speed: 0, color: '#b06bff', kind: 'beam', desc: '朝面向方向贯穿一条射线' },
  { id: 'frost', name: '静默领域', icon: '❄', type: 'attack', cost: 7, damage: 1, stun: 4.5, range: 8.0, speed: 11, color: '#8fe3ff', kind: 'ring', desc: '长时间冻结范围内所有暗影' },
  { id: 'echo', name: '长鸣', icon: '≡', type: 'attack', cost: 8, damage: 0, stun: 3.0, range: 11.0, speed: 14, color: '#39ff88', kind: 'ring', desc: '超大范围，点亮全场并眩晕' },
  { id: 'quake', name: '震荡核心', icon: '✸', type: 'attack', cost: 9, damage: 5, stun: 2.5, range: 6.0, speed: 13, color: '#ff3b5c', kind: 'ring', desc: '核爆级冲击，重创 Boss' },
  // ---- 防御型（不造成伤害，靠状态保命；同样消耗晶体） ----
  { id: 'shield', name: '护盾', icon: '⛨', type: 'defense', cost: 4, damage: 0, stun: 0, range: 0, speed: 0, color: '#7ef0c0', kind: 'buff', effect: 'shield', duration: 14, desc: '抵消一次伤害（14 秒）' },
  { id: 'silent', name: '静默步', icon: '⌇', type: 'defense', cost: 5, damage: 0, stun: 0, range: 0, speed: 0, color: '#9fb8d8', kind: 'buff', effect: 'silent', duration: 9, desc: '9 秒隐身不被发现，移速 +15%' },
  { id: 'slow', name: '缓速力场', icon: '⊘', type: 'defense', cost: 6, damage: 0, stun: 0, range: 0, speed: 0, color: '#6fd6ff', kind: 'buff', effect: 'slow', duration: 7, desc: '暗影与 Boss 速度减半（7 秒）' },
];


// 配色
const COLOR = {
  cyan: '#22e6ff',
  gold: '#ffd166',
  green: '#39ff88',
  red: '#ff3b5c',
  magenta: '#ff2d95',
};

/* ==================== 二、DOM 引用 ==================== */

const $ = (id) => document.getElementById(id);
const canvas = $('game-canvas');
const ctx = canvas.getContext('2d');

const ui = {
  hud: $('hud'),
  levelValue: $('hud-level-value'),
  livesValue: $('hud-lives-value'),
  energyFill: $('energy-fill'),
  energyWrap: document.querySelector('.energy-wrap'),
  waveCount: $('wave-count'),
  toast: $('toast'),
  crystalValue: $('hud-crystal-value'),
  timeValue: $('hud-time-value'),
  btnPause: $('btn-pause'),
  btnSound: $('btn-sound'),
  touch: $('touch-controls'),
  joystick: $('joystick'),
  knob: $('joystick-knob'),
  btnWave: $('btn-wave'),
  skillBar: $('skill-bar'),
  skillSlots: [
    document.querySelector('.skill-slot[data-slot="0"]'),
    document.querySelector('.skill-slot[data-slot="1"]'),
    document.querySelector('.skill-slot[data-slot="2"]'),
  ],
  buffBar: $('buff-bar'),
  chestModal: $('chest-modal'),
  chestSlots: $('chest-slots'),
  btnChestClaim: $('btn-chest-claim'),
  menu: $('menu'),
  btnStart: $('btn-start'),
  pauseModal: $('pause-modal'),
  btnResume: $('btn-resume'),
  btnRestart: $('btn-restart'),
  btnQuit: $('btn-quit'),
  banner: $('level-banner'),
  bannerKicker: $('banner-kicker'),
  bannerTitle: $('banner-title'),
  bannerDesc: $('banner-desc'),
  clearModal: $('clear-modal'),
  clearTime: $('clear-time'),
  clearCrystal: $('clear-crystal'),
  clearScore: $('clear-score'),
  clearAttempt: $('clear-attempt'),
  clearAttemptNote: $('clear-attempt-note'),
  winAttempt: $('win-attempt'),
  btnNext: $('btn-next'),
  overModal: $('over-modal'),
  overTip: $('over-tip'),
  overLevel: $('over-level'),
  overCrystal: $('over-crystal'),
  overScore: $('over-score'),
  btnRetry: $('btn-retry'),
  btnOverMenu: $('btn-over-menu'),
  deathVideo: $('death-video'),
  deathVideoEl: $('death-video-el'),
  btnSkipVideo: $('btn-skip-video'),
  btnPreviewVideo: $('btn-preview-video'),
  winModal: $('win-modal'),
  winTime: $('win-time'),
  winCrystal: $('win-crystal'),
  winScore: $('win-score'),
  btnPlayAgain: $('btn-play-again'),
};

/* ==================== 三、工具函数 ==================== */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 根据视口尺寸与当前迷宫大小计算格子像素，让迷宫在大屏上足够大、手机上不拥挤
function computeTile() {
  const cols = Game.cols || 15;
  const rows = Game.rows || 11;
  const byW = Game.view.w / cols;
  const byH = Game.view.h / rows;
  TILE = clamp(Math.min(byW * 0.94, byH * 0.92), 28, 64);
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 圆角矩形路径
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* ==================== 四、迷宫生成（递归回溯算法） ==================== */

function generateMaze(cols, rows) {
  // 1 = 墙，0 = 路；cols/rows 保证为奇数
  const grid = Array.from({ length: rows }, () => Array(cols).fill(1));
  const stack = [[1, 1]];
  grid[1][1] = 0;

  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const dirs = shuffle([[2, 0], [-2, 0], [0, 2], [0, -2]]);
    let moved = false;
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy;
      if (nx > 0 && nx < cols - 1 && ny > 0 && ny < rows - 1 && grid[ny][nx] === 1) {
        grid[ny][nx] = 0;
        grid[y + dy / 2][x + dx / 2] = 0; // 打通中间的墙
        stack.push([nx, ny]);
        moved = true;
        break;
      }
    }
    if (!moved) stack.pop();
  }

  // 随机打通少量内墙，制造环路，让敌人巡逻更有变化
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (grid[y][x] === 1 && Math.random() < 0.09) {
        const horizontal = grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
        const vertical = grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
        if (horizontal || vertical) grid[y][x] = 0;
      }
    }
  }
  return grid;
}

/* ==================== 五、音效系统（WebAudio 实时合成） ==================== */

const AudioSys = {
  ctx: null,
  enabled: localStorage.getItem('echo_sound') !== 'off',
  ambientTimer: null,

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },

  // 播放一个合成音
  tone({ freq = 440, freq2 = null, dur = 0.2, type = 'sine', vol = 0.15, delay = 0 }) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freq2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freq2), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  },

  wave() {
    this.tone({ freq: 280, freq2: 65, dur: 0.5, type: 'sine', vol: 0.22 });
    this.tone({ freq: 560, freq2: 130, dur: 0.35, type: 'triangle', vol: 0.06 });
  },
  collect() {
    this.tone({ freq: 880, dur: 0.09, type: 'triangle', vol: 0.18 });
    this.tone({ freq: 1318, dur: 0.14, type: 'triangle', vol: 0.16, delay: 0.07 });
  },
  hurt() {
    this.tone({ freq: 180, freq2: 48, dur: 0.35, type: 'sawtooth', vol: 0.22 });
  },
  stun() {
    this.tone({ freq: 1400, freq2: 850, dur: 0.09, type: 'square', vol: 0.1 });
  },
  deny() {
    this.tone({ freq: 160, freq2: 120, dur: 0.12, type: 'square', vol: 0.08 });
  },
  clear() {
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.28, type: 'triangle', vol: 0.16, delay: i * 0.11 }));
  },
  over() {
    [392, 330, 262, 196].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.42, type: 'triangle', vol: 0.15, delay: i * 0.18 }));
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.35, type: 'triangle', vol: 0.17, delay: i * 0.13 }));
  },
  click() {
    this.tone({ freq: 620, dur: 0.06, type: 'square', vol: 0.07 });
  },

  // 极简环境氛围音：随机五声音阶低音，营造空旷感
  startAmbient() {
    if (this.ambientTimer) return;
    const notes = [110, 130.81, 146.83, 164.81, 196];
    this.ambientTimer = setInterval(() => {
      if (!this.enabled || !this.ctx || Game.state !== 'playing') return;
      const f = notes[Math.floor(Math.random() * notes.length)];
      this.tone({ freq: f, dur: 2.4, type: 'sine', vol: 0.03 });
      this.tone({ freq: f * 2, dur: 1.8, type: 'sine', vol: 0.01 });
    }, 2800);
  },
};

/* ==================== 六、游戏状态 ==================== */

const Game = {
  state: 'menu',          // menu | playing | paused | clear | over | overvideo | win
  levelIndex: 0,
  grid: null,             // 迷宫二维数组 grid[y][x]
  cols: 0,
  rows: 0,
  memory: null,           // 每个格子的「记忆亮度」0~1
  player: null,
  enemies: [],
  crystals: [],
  exit: null,
  waves: [],
  beams: [],              // 射线类技能的视觉与判定
  particles: [],
  crystalBank: 0,         // 已收集、可用于发射声波的晶体数
  // 技能系统：三个技能框，第 1 格固定声波，后两格由技能箱三选二装备
  skills: [SKILL_SONAR, null, null],
  chestOffer: [],         // 技能箱刷出的 3 个候选技能
  chestPick: [],          // 玩家已选中的候选下标（最多 2 个）
  buffs: { shield: 0, silent: 0, slow: 0 },  // 防御型技能状态剩余时间
  boss: null,             // 第三关的 Boss
  chest: null,            // 第二关通关口的技能箱
  cfg: null,              // 当前关卡配置
  facing: { x: 1, y: 0 }, // 玩家朝向（射线技能用）
  lives: MAX_LIVES,
  attempts: [0, 0, 0],    // 每一关的挑战次数（每开一次该关 +1，重开也算）
  levelAttempt: 1,        // 当前这一关是第几次挑战
  score: 0,               // 总分（跨关卡累计）
  levelTime: 0,
  totalTime: 0,
  totalCrystals: 0,
  crystalsGot: 0,
  shake: 0,
  time: 0,                // 全局动画时间
  cam: { x: 0, y: 0 },
  view: { w: 0, h: 0, dpr: 1 },
  bannerTimer: null,
};

/* ==================== 七、关卡构建 ==================== */

function isWall(gx, gy) {
  if (gy < 0 || gy >= Game.rows || gx < 0 || gx >= Game.cols) return true;
  return Game.grid[gy][gx] === 1;
}

// 圆形实体与网格的碰撞检测
function circleHitsWall(x, y, r) {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (isWall(gx, gy)) {
        // 找格子上离圆心最近的点
        const nx = clamp(x, gx, gx + 1);
        const ny = clamp(y, gy, gy + 1);
        if (dist(x, y, nx, ny) < r) return true;
      }
    }
  }
  return false;
}

// 分轴移动，避免卡墙
function moveEntity(e, dx, dy, r) {
  e.x += dx;
  if (circleHitsWall(e.x, e.y, r)) e.x -= dx;
  e.y += dy;
  if (circleHitsWall(e.x, e.y, r)) e.y -= dy;
}

function spawnCrystals(cfg, cols, rows) {
  const list = [];
  const candidates = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (Game.grid[y][x] === 0 && dist(x + 0.5, y + 0.5, 1.5, 1.5) > 4) {
        candidates.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
  }
  shuffle(candidates);

  // 逐级放宽间距，保证晶体数量足够（晶体是声波的唯一来源）
  const used = new Set();
  for (const gap of [3.2, 2.4, 1.6, 0]) {
    for (const c of candidates) {
      if (list.length >= cfg.crystals) break;
      const key = `${c.x},${c.y}`;
      if (used.has(key)) continue;
      if (list.every((o) => dist(o.x, o.y, c.x, c.y) > gap)) {
        used.add(key);
        list.push({ x: c.x, y: c.y, phase: Math.random() * Math.PI * 2, taken: false });
      }
    }
    if (list.length >= cfg.crystals) break;
  }
  return list;
}

function spawnEnemies(cfg, cols, rows) {
  const list = [];
  const candidates = [];
  // 怪物不能离出生点太近（否则一开局就被围），也不能守在出口边上
  const exitX = cols - 1.5, exitY = rows - 1.5;
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (Game.grid[y][x] !== 0) continue;
      if (dist(x + 0.5, y + 0.5, 1.5, 1.5) < 9.5) continue;
      if (dist(x + 0.5, y + 0.5, exitX, exitY) < 5) continue;
      candidates.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
  shuffle(candidates);
  for (const c of candidates) {
    if (list.length >= cfg.enemies) break;
    if (list.every((o) => dist(o.x, o.y, c.x, c.y) > 4)) {
      const e = {
        id: list.length,
        x: c.x, y: c.y,
        dir: { x: 0, y: 0 },
        target: { x: c.x, y: c.y },
        speed: cfg.enemySpeed,
        stun: 0,
        phase: Math.random() * Math.PI * 2,
        hp: ENEMY_HP,
        maxHp: ENEMY_HP,
        alerted: false,      // 是否已发现玩家（发现后持续追击）
        alertFlash: 0,       // 发现瞬间的「!」提示计时
        path: null,          // 追击路径
        pathTimer: 0,
      };
      chooseEnemyTarget(e);
      list.push(e);
    }
  }
  return list;
}

// 在出口周围生成 Boss（第三关）——刻意拉开距离，让玩家有观察和准备的空间
function spawnBoss(cfg, cols, rows) {
  const exitX = cols - 1.5, exitY = rows - 1.5;
  let best = null;
  let bestScore = Infinity;
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (Game.grid[y][x] !== 0) continue;
      const d = dist(x + 0.5, y + 0.5, exitX, exitY);
      // 只考虑离出口 5.5 ~ 9 格的区域，最理想是 7 格左右
      if (d < 5.5 || d > 9) continue;
      // 也不能贴着出生点
      if (dist(x + 0.5, y + 0.5, 1.5, 1.5) < 7) continue;
      const score = Math.abs(d - 7);
      if (score < bestScore) { bestScore = score; best = { x: x + 0.5, y: y + 0.5 }; }
    }
  }
  // 兜底：实在找不到就退回「离出口最远的可走格」，绝不贴脸
  if (!best) {
    let farD = -1;
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (Game.grid[y][x] !== 0) continue;
        const d = dist(x + 0.5, y + 0.5, exitX, exitY);
        if (d > farD) { farD = d; best = { x: x + 0.5, y: y + 0.5 }; }
      }
    }
  }
  if (!best) best = { x: cols - 2.5, y: rows - 1.5 };
  return {
    x: best.x, y: best.y,
    home: { x: best.x, y: best.y },
    target: { x: best.x, y: best.y },
    dir: { x: 0, y: 0 },
    speed: BOSS_SPEED,
    stun: 0,
    phase: 0,
    hp: BOSS_HP,
    maxHp: BOSS_HP,
    alerted: false,
    alertFlash: 0,
    hitFlash: 0,
    path: null,
    pathTimer: 0,
    phaseTimer: 0,
    dead: false,
  };
}

// 视线检测：两点之间是否没有墙（采样法，够用且便宜）
function losClear(x1, y1, x2, y2) {
  const d = dist(x1, y1, x2, y2);
  const steps = Math.ceil(d * 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    if (isWall(Math.floor(x), Math.floor(y))) return false;
  }
  return true;
}

// 怪物是否「发现」了玩家
function canDetect(e, p) {
  // 静默步生效期间，谁都发现不了你
  if (Game.buffs && Game.buffs.silent > 0) return false;
  const d = dist(e.x, e.y, p.x, p.y);
  if (d > DETECT_RADIUS) return false;
  return losClear(e.x, e.y, p.x, p.y);
}

// BFS 求下一步该走向哪个格心（让追击能绕开墙）
function bfsNextStep(fromX, fromY, toX, toY) {
  const sx = Math.floor(fromX), sy = Math.floor(fromY);
  const tx = Math.floor(toX), ty = Math.floor(toY);
  if (sx === tx && sy === ty) return { x: toX, y: toY };
  const cols = Game.cols, rows = Game.rows;
  const visited = new Int8Array(cols * rows);
  const prev = new Int32Array(cols * rows).fill(-1);
  const queue = [sy * cols + sx];
  visited[sy * cols + sx] = 1;
  let head = 0;
  const targetIdx = ty * cols + tx;
  let found = false;

  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === targetIdx) { found = true; break; }
    const cx = cur % cols, cy = (cur - cx) / cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (isWall(nx, ny)) continue;
      const ni = ny * cols + nx;
      if (visited[ni]) continue;
      visited[ni] = 1;
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  if (!found) return null;

  // 回溯到起点的下一个格子
  let node = targetIdx;
  while (prev[node] !== -1 && prev[node] !== sy * cols + sx) node = prev[node];
  if (prev[node] === -1) return null;
  const nx = node % cols, ny = (node - nx) / cols;
  return { x: nx + 0.5, y: ny + 0.5 };
}

// 敌人到达格子中心后，选择下一个巡逻目标（优先不回头）
function chooseEnemyTarget(e) {
  const cx = Math.round(e.x - 0.5) + 0.5; // 当前所在格中心
  const cy = Math.round(e.y - 0.5) + 0.5;
  const options = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!isWall(Math.round(cx - 0.5) + dx, Math.round(cy - 0.5) + dy)) {
      options.push({ x: cx + dx, y: cy + dy, dx, dy });
    }
  }
  if (!options.length) return;
  const forward = options.filter((o) => !(o.dx === -e.dir.x && o.dy === -e.dir.y));
  const pool = forward.length ? forward : options;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  e.target = { x: pick.x, y: pick.y };
  e.dir = { x: pick.dx, y: pick.dy };
}

function startLevel(index) {
  const cfg = LEVELS[index];
  Game.levelIndex = index;
  // 每进入一次该关就记一次挑战（含「重新挑战」）
  if (!Array.isArray(Game.attempts)) Game.attempts = [0, 0, 0];
  Game.attempts[index] = (Game.attempts[index] || 0) + 1;
  Game.levelAttempt = Game.attempts[index];
  // 竖屏手机使用竖长迷宫，横屏/桌面使用横向迷宫
  const portrait = Game.view.h > Game.view.w;
  const cols = portrait ? Math.min(cfg.cols, 13) : cfg.cols;
  const rows = portrait ? cfg.rows + 4 : cfg.rows;
  Game.cols = cols;
  Game.rows = rows;
  computeTile();
  Game.grid = generateMaze(cols, rows);
  Game.memory = new Float32Array(cols * rows);
  Game.player = { x: 1.5, y: 1.5, r: PLAYER_RADIUS, invuln: 0, trail: [] };
  Game.enemies = spawnEnemies(cfg, cols, rows);
  Game.crystals = spawnCrystals(cfg, cols, rows);
  Game.exit = { x: cols - 1.5, y: rows - 1.5, visited: false };
  Game.cfg = cfg;
  Game.waves = [];
  Game.beams = [];
  Game.particles = [];
  // 第二关：通关口放置技能箱（未打开前出口不生效）
  Game.chest = cfg.chest ? { x: Game.exit.x, y: Game.exit.y, opened: false, phase: 0 } : null;
  // 技能箱候选与选择（三选二）
  Game.chestOffer = [];
  Game.chestPick = [];
  // 防御型技能产生的状态：护盾 / 隐匿 / 缓速（单位秒）
  Game.buffs = { shield: 0, silent: 0, slow: 0 };
  updateBuffBar();
  // 第三关：出口附近出现 Boss（保持一定距离）
  Game.boss = cfg.boss ? spawnBoss(cfg, cols, rows) : null;
  Game.crystalBank = 0;
  Game.lives = MAX_LIVES;
  Game.levelTime = 0;
  Game.crystalsGot = 0;
  Game.shake = 0;
  Game.cam.x = Game.player.x - Game.view.w / TILE / 2;
  Game.cam.y = Game.player.y - Game.view.h / TILE / 2;

  Game.state = 'playing';
  resetDeathVideo();
  ui.menu.classList.add('hidden');
  ui.pauseModal.classList.add('hidden');
  ui.clearModal.classList.add('hidden');
  ui.overModal.classList.add('hidden');
  ui.winModal.classList.add('hidden');
  ui.chestModal.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  if (isTouchDevice) ui.touch.classList.remove('hidden');
  ui.skillBar.classList.remove('hidden');

  updateHUD();
  updateSkillBar();
  showBanner(cfg);
  AudioSys.ensure();
  AudioSys.startAmbient();
}

function startGame() {
  Game.score = 0;
  Game.attempts = [0, 0, 0];   // 新一局从零开始记挑战次数
  Game.totalTime = 0;
  Game.totalCrystals = 0;
  Game.skills = [SKILL_SONAR, null, null];   // 技能每局重置，靠第二关技能箱解锁
  startLevel(0);
}

/* ==================== 八、技能与粒子 ==================== */

// 兼容旧调用：手机大按钮 / 鼠标点击 = 释放第 1 格技能
function fireWave() {
  castSkill(0);
}

// 释放指定技能位（0/1/2）
function castSkill(index) {
  if (Game.state !== 'playing' || !Game.player) return;
  const skill = Game.skills[index];
  if (!skill) {
    AudioSys.deny();
    showToast('该技能位未解锁 · 第二关通关口有技能箱');
    return;
  }
  if (Game.crystalBank < skill.cost) {
    AudioSys.deny();
    ui.energyFill.classList.add('low');
    setTimeout(() => ui.energyFill.classList.remove('low'), 250);
    showToast(`晶体不足 · ${skill.name}需要 ${skill.cost} 个`);
    return;
  }

  Game.crystalBank -= skill.cost;

  if (skill.kind === 'buff') {
    applyBuff(skill);
  } else if (skill.kind === 'beam') {
    castBeam(skill);
  } else {
    Game.waves.push({
      x: Game.player.x,
      y: Game.player.y,
      r: 0.2,
      maxR: skill.range,
      speed: skill.speed,
      hit: new Set(),
      damage: skill.damage,
      stun: skill.stun,
      color: skill.color,
    });
  }

  // 音效：攻击型技能音调更低沉，防御型是上扬的充能声
  if (skill.kind === 'buff') {
    AudioSys.tone({ freq: 380, freq2: 780, dur: 0.45, type: 'sine', vol: 0.16 });
    AudioSys.tone({ freq: 760, dur: 0.28, type: 'triangle', vol: 0.06, delay: 0.12 });
  } else if (skill.damage > 0) {
    AudioSys.tone({ freq: 200, freq2: 45, dur: 0.55, type: 'sawtooth', vol: 0.2 });
    AudioSys.tone({ freq: 420, freq2: 90, dur: 0.4, type: 'square', vol: 0.07 });
  } else {
    AudioSys.wave();
  }

  // 发射粒子
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    Game.particles.push({
      x: Game.player.x, y: Game.player.y,
      vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6,
      life: 0.45, maxLife: 0.45, size: 2.5, color: skill.color,
    });
  }

  ui.btnWave.classList.remove('firing');
  void ui.btnWave.offsetWidth;
  ui.btnWave.classList.add('firing');
  updateHUD();
  updateSkillBar();
  updateBuffBar();
}

// 防御型技能：给玩家挂一个持续状态
function applyBuff(skill) {
  const p = Game.player;
  if (skill.effect === 'shield') {
    Game.buffs.shield = skill.duration;
    burst(p.x, p.y, skill.color, 26, 3.2);
    showToast(`护盾展开 · ${skill.duration} 秒内抵挡一次伤害`);
  } else if (skill.effect === 'silent') {
    Game.buffs.silent = skill.duration;
    burst(p.x, p.y, skill.color, 22, 2.6);
    // 立刻脱战：正在追你的暗影全部失去目标
    for (const e of Game.enemies) {
      if (e.alerted) { e.alerted = false; e.path = null; chooseEnemyTarget(e); }
    }
    if (Game.boss && !Game.boss.dead) { Game.boss.alerted = false; Game.boss.path = null; }
    showToast(`静默步 · ${skill.duration} 秒内不会被发现`);
  } else if (skill.effect === 'slow') {
    Game.buffs.slow = skill.duration;
    burst(p.x, p.y, skill.color, 24, 2.8);
    showToast(`缓速力场 · ${skill.duration} 秒内暗影速度减半`);
  }
  updateBuffBar();
}

// 射线技能：朝玩家面向方向贯穿
function castBeam(skill) {
  const p = Game.player;
  const f = Game.facing;
  const len = skill.range;
  // 逐点推进，遇墙即止
  let endX = p.x + f.x * len;
  let endY = p.y + f.y * len;
  const steps = Math.ceil(len * 6);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = p.x + f.x * len * t;
    const y = p.y + f.y * len * t;
    if (isWall(Math.floor(x), Math.floor(y))) {
      endX = p.x + f.x * len * (i - 1) / steps;
      endY = p.y + f.y * len * (i - 1) / steps;
      break;
    }
  }
  Game.beams.push({
    x1: p.x, y1: p.y, x2: endX, y2: endY,
    life: 0.42, maxLife: 0.42, color: skill.color, width: 10,
  });

  // 命中判定：点到线段距离
  const hitSet = new Set();
  for (const e of Game.enemies) {
    if (e.dead) continue;
    if (pointSegDist(e.x, e.y, p.x, p.y, endX, endY) < 0.55) {
      hitSet.add(e.id);
      damageEnemy(e, skill.damage, skill.stun, skill.color);
    }
  }
  const b = Game.boss;
  if (b && !b.dead && pointSegDist(b.x, b.y, p.x, p.y, endX, endY) < 0.8) {
    damageBoss(b, skill.damage, skill.stun, skill.color);
  }
  AudioSys.tone({ freq: 1200, freq2: 300, dur: 0.25, type: 'sawtooth', vol: 0.14 });
}

// 点到线段的最短距离
function pointSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist(px, py, x1, y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = clamp(t, 0, 1);
  return dist(px, py, x1 + dx * t, y1 + dy * t);
}

// 对普通暗影造成伤害 + 眩晕
function damageEnemy(e, dmg, stun, color) {
  e.stun = Math.max(e.stun, stun);
  e.alerted = false;          // 被声波击中会打断追击
  e.path = null;
  if (dmg > 0) {
    e.hp -= dmg;
    e.hitFlash = 0.28;
    burst(e.x, e.y, color || COLOR.cyan, 12, 2.6);
    if (e.hp <= 0) {
      e.dead = true;
      Game.score += 150;
      burst(e.x, e.y, COLOR.red, 26, 4);
      AudioSys.tone({ freq: 320, freq2: 60, dur: 0.3, type: 'sawtooth', vol: 0.16 });
    }
  }
  AudioSys.stun();
}

// 对 Boss 造成伤害 + 眩晕
function damageBoss(b, dmg, stun, color) {
  if (b.dead) return;
  b.stun = Math.max(b.stun, stun);
  b.alerted = false;
  b.path = null;
  if (dmg > 0) {
    b.hp -= dmg;
    b.hitFlash = 0.3;
    Game.shake = Math.max(Game.shake, 8);
    burst(b.x, b.y, color || COLOR.cyan, 18, 3.4);
    if (b.hp <= 0) {
      b.dead = true;
      Game.score += 1000;
      Game.shake = 20;
      burst(b.x, b.y, COLOR.red, 60, 6);
      burst(b.x, b.y, COLOR.gold, 40, 5);
      showToast('Boss 已被击溃 +1000');
      AudioSys.clear();
    }
  }
  AudioSys.stun();
}

function burst(x, y, color, count = 16, speed = 3) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.4 + Math.random() * 0.8);
    Game.particles.push({
      x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.5 + Math.random() * 0.4, maxLife: 0.9,
      size: 2 + Math.random() * 2.5, color,
    });
  }
}

/* ==================== 九、更新逻辑 ==================== */

function update(dt) {
  Game.time += dt;
  const p = Game.player;

  // ---- 计时器 ----
  Game.levelTime += dt;
  updateBuffs(dt);
  const silent = Game.buffs && Game.buffs.silent > 0;
  const slowMul = Game.buffs && Game.buffs.slow > 0 ? 0.5 : 1;

  // ---- 玩家移动（键盘 + 摇杆） ----
  let mx = 0, my = 0;
  if (keys['w'] || keys['arrowup']) my -= 1;
  if (keys['s'] || keys['arrowdown']) my += 1;
  if (keys['a'] || keys['arrowleft']) mx -= 1;
  if (keys['d'] || keys['arrowright']) mx += 1;
  if (joy.active) { mx += joy.dx; my += joy.dy; }
  const mLen = Math.hypot(mx, my);
  if (mLen > 1) { mx /= mLen; my /= mLen; }
  if (mLen > 0.08) {
    // 静默步期间脚步更轻，移速 +15%
    const pspd = PLAYER_SPEED * (silent ? 1.15 : 1);
    moveEntity(p, mx * pspd * dt, my * pspd * dt, p.r);
    // 记录朝向（射线技能用）
    Game.facing = { x: mx / (mLen || 1), y: my / (mLen || 1) };
    // 拖尾
    p.trail.push({ x: p.x, y: p.y, life: 0.35 });
    if (p.trail.length > 18) p.trail.shift();
  }
  for (const t of p.trail) t.life -= dt;
  p.trail = p.trail.filter((t) => t.life > 0);
  if (p.invuln > 0) p.invuln -= dt;

  // ---- 玩家微光：照亮身边格子 ----
  const lx0 = Math.max(0, Math.floor(p.x - LIGHT_RADIUS));
  const lx1 = Math.min(Game.cols - 1, Math.ceil(p.x + LIGHT_RADIUS));
  const ly0 = Math.max(0, Math.floor(p.y - LIGHT_RADIUS));
  const ly1 = Math.min(Game.rows - 1, Math.ceil(p.y + LIGHT_RADIUS));
  for (let gy = ly0; gy <= ly1; gy++) {
    for (let gx = lx0; gx <= lx1; gx++) {
      const d = dist(gx + 0.5, gy + 0.5, p.x, p.y);
      if (d <= LIGHT_RADIUS) {
        const idx = gy * Game.cols + gx;
        Game.memory[idx] = Math.max(Game.memory[idx], 0.92 * (1 - d / (LIGHT_RADIUS + 0.6)) + 0.25);
      }
    }
  }

  // ---- 记忆衰减 ----
  for (let i = 0; i < Game.memory.length; i++) {
    if (Game.memory[i] > 0) Game.memory[i] = Math.max(0, Game.memory[i] - MEMORY_DECAY * dt);
  }

  // ---- 声波扩散 ----
  for (const w of Game.waves) {
    w.r += w.speed * dt;
    // 声波环扫过的格子记为「已照亮」
    const x0 = Math.max(0, Math.floor(w.x - w.r - 0.5));
    const x1 = Math.min(Game.cols - 1, Math.ceil(w.x + w.r + 0.5));
    const y0 = Math.max(0, Math.floor(w.y - w.r - 0.5));
    const y1 = Math.min(Game.rows - 1, Math.ceil(w.y + w.r + 0.5));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        const d = dist(gx + 0.5, gy + 0.5, w.x, w.y);
        if (d <= w.r + 0.45 && d >= w.r - 0.65) {
          Game.memory[gy * Game.cols + gx] = 1;
        }
      }
    }
    // 声波命中敌人 → 眩晕 + 伤害
    for (const e of Game.enemies) {
      if (e.dead || w.hit.has(e.id)) continue;
      const d = dist(e.x, e.y, w.x, w.y);
      if (d <= w.r + 0.4 && d >= w.r - 0.55) {
        w.hit.add(e.id);
        damageEnemy(e, w.damage || 0, w.stun || 1.7, w.color);
        burst(e.x, e.y, w.color || COLOR.cyan, 10, 2.2);
      }
    }
    // 声波命中 Boss
    const b = Game.boss;
    if (b && !b.dead && !w.hit.has('boss')) {
      const d = dist(b.x, b.y, w.x, w.y);
      if (d <= w.r + 0.55 && d >= w.r - 0.7) {
        w.hit.add('boss');
        damageBoss(b, w.damage || 0, w.stun || 1.7, w.color);
      }
    }
  }
  Game.waves = Game.waves.filter((w) => w.r < w.maxR);

  // ---- 射线衰减 ----
  for (const bm of Game.beams) bm.life -= dt;
  Game.beams = Game.beams.filter((bm) => bm.life > 0);

  // ---- 敌人 AI：第一关只巡逻；第二、三关发现玩家后持续追击 ----
  const canChase = !!(Game.cfg && Game.cfg.chase);
  for (const e of Game.enemies) {
    if (e.dead) continue;
    e.phase += dt * 3;
    if (e.alertFlash > 0) e.alertFlash -= dt;
    if (e.hitFlash > 0) e.hitFlash -= dt;

    if (e.stun > 0) {
      e.stun -= dt;
      // 眩晕结束 → 重新进入巡逻状态
      if (e.stun <= 0) { e.alerted = false; e.path = null; chooseEnemyTarget(e); }
      continue;
    }

    // 发现判定
    if (canChase && !e.alerted && canDetect(e, p)) {
      e.alerted = true;
      e.alertFlash = 0.9;
      AudioSys.tone({ freq: 760, freq2: 420, dur: 0.18, type: 'square', vol: 0.09 });
    }
    // 追击中脱离过远则放弃
    if (e.alerted && dist(e.x, e.y, p.x, p.y) > DETECT_RADIUS * 2.4) {
      e.alerted = false;
      e.path = null;
      chooseEnemyTarget(e);
    }

    let stepX = 0, stepY = 0;
    if (e.alerted) {
      // 追击：每 0.35 秒重算一次路径
      e.pathTimer -= dt;
      if (e.pathTimer <= 0 || !e.path) {
        e.pathTimer = 0.35;
        e.path = bfsNextStep(e.x, e.y, p.x, p.y) || { x: p.x, y: p.y };
      }
      const tx = e.path.x, ty = e.path.y;
      const dx = tx - e.x, dy = ty - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = e.speed * CHASE_SPEED_MULT * slowMul * dt;
      if (d <= step) { e.x = tx; e.y = ty; }
      else { stepX = (dx / d) * step; stepY = (dy / d) * step; }
      e.dir = { x: dx / d, y: dy / d };
    } else {
      // 巡逻
      const dx = e.target.x - e.x;
      const dy = e.target.y - e.y;
      const d = Math.hypot(dx, dy);
      const step = e.speed * slowMul * dt;
      if (d <= step) {
        e.x = e.target.x;
        e.y = e.target.y;
        chooseEnemyTarget(e);
      } else {
        stepX = (dx / d) * step;
        stepY = (dy / d) * step;
      }
    }
    if (stepX || stepY) moveEntity(e, stepX, stepY, 0.34);

    // 碰到玩家
    if (p.invuln <= 0 && dist(e.x, e.y, p.x, p.y) < 0.62) {
      hurtPlayer(e);
    }
  }
  // 清理被击杀的暗影
  if (Game.enemies.some((e) => e.dead)) {
    Game.enemies = Game.enemies.filter((e) => !e.dead);
  }

  // ---- Boss（第三关，守在出口周围） ----
  const boss = Game.boss;
  if (boss && !boss.dead) {
    boss.phase += dt * 2;
    if (boss.alertFlash > 0) boss.alertFlash -= dt;
    if (boss.hitFlash > 0) boss.hitFlash -= dt;

    if (boss.stun > 0) {
      boss.stun -= dt;
      if (boss.stun <= 0) { boss.alerted = false; boss.path = null; }
    } else {
      // Boss 感应范围更大，发现后一直追
      if (!boss.alerted && canDetect(boss, p) && dist(boss.x, boss.y, p.x, p.y) < DETECT_RADIUS * 1.35) {
        boss.alerted = true;
        boss.alertFlash = 1.0;
        AudioSys.tone({ freq: 90, freq2: 55, dur: 0.7, type: 'sawtooth', vol: 0.2 });
        showToast('Boss 苏醒了');
      }
      if (boss.alerted && dist(boss.x, boss.y, p.x, p.y) > DETECT_RADIUS * 3) {
        boss.alerted = false;
        boss.path = null;
      }

      let bx = 0, by = 0;
      if (boss.alerted) {
        boss.pathTimer -= dt;
        if (boss.pathTimer <= 0 || !boss.path) {
          boss.pathTimer = 0.4;
          boss.path = bfsNextStep(boss.x, boss.y, p.x, p.y) || { x: p.x, y: p.y };
        }
        const dx = boss.path.x - boss.x, dy = boss.path.y - boss.y;
        const d = Math.hypot(dx, dy) || 1;
        const step = boss.speed * slowMul * dt;
        if (d <= step) { boss.x = boss.path.x; boss.y = boss.path.y; }
        else { bx = (dx / d) * step; by = (dy / d) * step; }
        boss.dir = { x: dx / d, y: dy / d };
      } else {
        // 未发现时绕着老巢慢慢巡游
        const a = boss.phase * 0.6;
        const tx = boss.home.x + Math.cos(a) * 0.9;
        const ty = boss.home.y + Math.sin(a) * 0.9;
        if (!isWall(Math.floor(tx), Math.floor(ty))) {
          const dx = tx - boss.x, dy = ty - boss.y;
          const d = Math.hypot(dx, dy) || 1;
          const step = boss.speed * 0.55 * slowMul * dt;
          if (d > 0.05) { bx = (dx / d) * step; by = (dy / d) * step; }
        }
      }
      if (bx || by) moveEntity(boss, bx, by, 0.42);
    }

    // 碰到玩家
    if (p.invuln <= 0 && dist(boss.x, boss.y, p.x, p.y) < 0.85) {
      hurtPlayer(boss);
      Game.shake = Math.max(Game.shake, 10);
    }
  }

  // ---- 技能箱（第二关通关口） ----
  if (Game.chest && !Game.chest.opened) {
    Game.chest.phase += dt * 2;
    if (dist(Game.chest.x, Game.chest.y, p.x, p.y) < 0.7) {
      openChest();
      return;
    }
  }

  // ---- 晶体收集：晶体就是声波的「弹药」 ----
  for (const c of Game.crystals) {
    if (c.taken) continue;
    if (dist(c.x, c.y, p.x, p.y) < 0.55) {
      c.taken = true;
      const before = Game.crystalBank;
      Game.crystalsGot++;
      Game.crystalBank++;
      Game.score += 100;
      AudioSys.collect();
      burst(c.x, c.y, COLOR.gold, 18, 3.2);
      // 晶体攒够最低技能消耗时提示
      const minCost = Math.min(...Game.skills.filter(Boolean).map((s) => s.cost));
      if (before < minCost && Game.crystalBank >= minCost) {
        showToast('技能就绪 · 可释放');
        AudioSys.tone({ freq: 1046, dur: 0.1, type: 'triangle', vol: 0.12, delay: 0.16 });
      }
      updateSkillBar();
    }
  }

  // ---- 出口（第二关需先打开技能箱） ----
  const exitLocked = Game.chest && !Game.chest.opened;
  const exitIdx = Math.floor(Game.exit.y) * Game.cols + Math.floor(Game.exit.x);
  if (Game.memory[exitIdx] > 0.25) Game.exit.visited = true;
  if (!exitLocked && dist(Game.exit.x, Game.exit.y, p.x, p.y) < 0.6) {
    levelClear();
    return;
  }

  // ---- 粒子 ----
  for (const pt of Game.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.94;
    pt.vy *= 0.94;
  }
  Game.particles = Game.particles.filter((pt) => pt.life > 0);

  // ---- 屏幕震动衰减 ----
  if (Game.shake > 0) Game.shake = Math.max(0, Game.shake - dt * 26);

  // ---- 相机跟随（迷宫大于视口时才限制边界，否则玩家始终居中） ----
  const viewW = Game.view.w / TILE;
  const viewH = Game.view.h / TILE;
  let tx = p.x - viewW / 2;
  let ty = p.y - viewH / 2;
  if (Game.cols > viewW) tx = clamp(tx, 0, Game.cols - viewW);
  if (Game.rows > viewH) ty = clamp(ty, 0, Game.rows - viewH);
  Game.cam.x += (tx - Game.cam.x) * Math.min(1, dt * 8);
  Game.cam.y += (ty - Game.cam.y) * Math.min(1, dt * 8);

  updateHUD();
}

function hurtPlayer(enemy) {
  // 护盾优先挡一次伤害
  if (Game.buffs && Game.buffs.shield > 0) {
    Game.buffs.shield = 0;
    Game.player.invuln = 1.4;
    Game.shake = 8;
    AudioSys.tone({ freq: 620, freq2: 180, dur: 0.35, type: 'triangle', vol: 0.18 });
    burst(Game.player.x, Game.player.y, '#7ef0c0', 26, 4);
    showToast('护盾挡下了这次伤害');
    updateBuffBar();
    updateHUD();
    return;
  }
  Game.lives--;
  Game.player.invuln = 2.0;
  Game.shake = 14;
  AudioSys.hurt();
  burst(Game.player.x, Game.player.y, COLOR.red, 22, 3.6);
  // 沿远离敌人的方向击退
  const dx = Game.player.x - enemy.x;
  const dy = Game.player.y - enemy.y;
  const d = Math.hypot(dx, dy) || 1;
  moveEntity(Game.player, (dx / d) * 0.9, (dy / d) * 0.9, Game.player.r);
  updateHUD();
  if (Game.lives <= 0) gameOver();
}

/* ==================== 十、技能箱与技能栏 ==================== */

// 打开第二关通关口的技能箱：随机刷新第 2、3 格技能
function openChest() {
  Game.state = 'chest';
  Game.chest.opened = true;
  AudioSys.tone({ freq: 300, freq2: 900, dur: 0.5, type: 'triangle', vol: 0.16 });
  burst(Game.chest.x, Game.chest.y, COLOR.gold, 30, 4);

  // 刷出 3 个候选：保证「至少 1 个攻击型 + 1 个防御型」，第 3 个从剩余池里随机
  const attacks = SKILL_POOL.filter((sk) => sk.type === 'attack');
  const defenses = SKILL_POOL.filter((sk) => sk.type === 'defense');
  const atk = attacks[Math.floor(Math.random() * attacks.length)];
  const def = defenses[Math.floor(Math.random() * defenses.length)];
  const rest = shuffle(SKILL_POOL.filter((sk) => sk.id !== atk.id && sk.id !== def.id));
  Game.chestOffer = shuffle([atk, def, rest[0]]);
  Game.chestPick = [];

  // 填充技能箱弹窗（三选二）
  fillSkillModal();
  ui.chestModal.classList.remove('hidden');
}

function fillSkillModal() {
  const wrap = ui.chestSlots;
  wrap.innerHTML = '';
  Game.chestOffer.forEach((sk, i) => {
    const isAtk = sk.type === 'attack';
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'chest-slot ' + (isAtk ? 'atk' : 'def');
    card.dataset.index = String(i);
    card.style.setProperty('--skill-color', sk.color);
    const stats = isAtk
      ? `消耗 ${sk.cost} 晶体 · 伤害 ${sk.damage}`
      : `消耗 ${sk.cost} 晶体 · 持续 ${sk.duration}s`;
    card.innerHTML = `
      <span class="cs-type">${isAtk ? '攻击型' : '防御型'}</span>
      <span class="cs-icon">${sk.icon}</span>
      <span class="cs-name">${sk.name}</span>
      <span class="cs-stats">${stats}</span>
      <span class="cs-desc">${sk.desc}</span>
      <span class="cs-pick"></span>
    `;
    card.addEventListener('click', () => toggleChestPick(i));
    wrap.appendChild(card);
  });
  refreshChestPicks();
}

// 点卡片选中 / 取消选中（最多 2 个，选中的顺序决定放进第 2、3 格）
function toggleChestPick(i) {
  const at = Game.chestPick.indexOf(i);
  if (at >= 0) {
    Game.chestPick.splice(at, 1);
  } else if (Game.chestPick.length >= 2) {
    AudioSys.deny();
    showToast('最多只能选 2 个技能 · 先取消一个');
    return;
  } else {
    Game.chestPick.push(i);
  }
  AudioSys.click();
  refreshChestPicks();
}

function refreshChestPicks() {
  const cards = ui.chestSlots.querySelectorAll('.chest-slot');
  cards.forEach((card) => {
    const i = Number(card.dataset.index);
    const order = Game.chestPick.indexOf(i);
    card.classList.toggle('picked', order >= 0);
    card.querySelector('.cs-pick').textContent = order >= 0 ? `→ 第 ${order + 2} 格` : '';
  });
  const n = Game.chestPick.length;
  ui.btnChestClaim.disabled = n !== 2;
  ui.btnChestClaim.textContent = n === 2
    ? '装备所选 · 开启出口'
    : `请选择 2 个技能（${n} / 2）`;
}

/* ---- 防御型技能状态：护盾 / 静默步 / 缓速力场 ---- */
const BUFF_META = {
  shield: { icon: '⛨', name: '护盾', color: '#7ef0c0' },
  silent: { icon: '⌇', name: '静默', color: '#9fb8d8' },
  slow: { icon: '⊘', name: '缓速', color: '#6fd6ff' },
};
let buffSig = '';

function updateBuffs(dt) {
  const b = Game.buffs;
  if (!b) return;
  for (const k of ['shield', 'silent', 'slow']) {
    if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
  }
  // 秒数变化时才重绘，避免每帧写 DOM
  const sig = `${Math.ceil(b.shield)}|${Math.ceil(b.silent)}|${Math.ceil(b.slow)}`;
  if (sig !== buffSig) { buffSig = sig; updateBuffBar(); }
}

function updateBuffBar() {
  const bar = ui.buffBar;
  if (!bar) return;
  const b = Game.buffs || {};
  const keys = Object.keys(BUFF_META).filter((k) => b[k] > 0);
  if (!keys.length) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    buffSig = '';
    return;
  }
  bar.classList.remove('hidden');
  bar.innerHTML = keys.map((k) => {
    const m = BUFF_META[k];
    return `<span class="buff-chip" style="--buff-color:${m.color}"><i>${m.icon}</i>${m.name} ${Math.ceil(b[k])}s</span>`;
  }).join('');
}

// 刷新底部技能栏（含消耗是否足够）
function updateSkillBar() {
  if (!ui.skillBar) return;
  for (let i = 0; i < 3; i++) {
    const el = ui.skillSlots[i];
    const s = Game.skills[i];
    el.classList.toggle('locked', !s);
    el.classList.toggle('affordable', !!s && Game.crystalBank >= s.cost);
    if (!s) {
      el.querySelector('.sk-icon').textContent = '—';
      el.querySelector('.sk-name').textContent = '未解锁';
      el.querySelector('.sk-cost').textContent = '?';
    } else {
      el.querySelector('.sk-icon').textContent = s.icon;
      el.querySelector('.sk-name').textContent = s.name;
      el.querySelector('.sk-cost').textContent = s.cost;
      el.style.setProperty('--skill-color', s.color);
    }
  }
}

/* ==================== 十一、关卡结算 ==================== */

function levelClear() {
  Game.state = 'clear';
  const timeBonus = Math.max(0, Math.round(300 - Game.levelTime * 2));
  const lifeBonus = Game.lives * 150;
  const gain = 500 + timeBonus + lifeBonus;
  Game.score += gain;
  Game.totalTime += Game.levelTime;
  Game.totalCrystals += Game.crystalsGot;
  AudioSys.clear();
  burst(Game.exit.x, Game.exit.y, COLOR.green, 40, 4.5);

  const att = Game.levelAttempt || Game.attempts[Game.levelIndex] || 1;
  ui.clearTime.textContent = formatTime(Game.levelTime);
  ui.clearCrystal.textContent = `${Game.crystalsGot} / ${Game.crystals.length}`;
  ui.clearScore.textContent = Game.score;
  ui.clearAttempt.textContent = `第 ${att} 次`;
  ui.clearAttempt.classList.toggle('record', att > 1);
  ui.clearAttemptNote.textContent = att > 1
    ? `区域 ${Game.levelIndex + 1} 第 ${att} 次挑战才通过 · 前 ${att - 1} 次信号中断`
    : `区域 ${Game.levelIndex + 1} 首次挑战即通过`;
  ui.clearAttemptNote.classList.toggle('warn', att > 1);
  ui.clearModal.classList.remove('hidden');
  saveBest();
}

function gameOver() {
  ui.overLevel.textContent = Game.levelIndex + 1;
  ui.overCrystal.textContent = Game.totalCrystals + Game.crystalsGot;
  ui.overScore.textContent = Game.score;
  saveBest();

  // 第 1 关阵亡：保持原样，直接弹结算界面
  // 第 2、3 关阵亡：先全屏插播死亡视频，播完（或跳过）再进结算界面
  if (Game.levelIndex >= 1) {
    playDeathVideo();
  } else {
    Game.state = 'over';
    AudioSys.over();
    ui.overModal.classList.remove('hidden');
  }
}

/* ---- 死亡插播视频 ---- */
let deathVideoTimer = null;
let deathVideoMode = 'death';   // death = 阵亡插入，preview = 主菜单预览

function playDeathVideo(mode) {
  deathVideoMode = mode === 'preview' ? 'preview' : 'death';
  playDeathVideoRun();
}

function playDeathVideoRun() {
  const v = ui.deathVideoEl;
  if (!v) { showOverModal(); return; }

  Game.state = 'overvideo';
  clearTimeout(deathVideoTimer);

  // 播放期间收起游戏内 UI，只留画面
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
  ui.skillBar.classList.add('hidden');
  ui.buffBar.classList.add('hidden');
  ui.overModal.classList.add('hidden');

  try { v.currentTime = 0; } catch (e) { /* 尚未加载完成时忽略 */ }
  v.muted = false;
  v.volume = 1;
  ui.deathVideo.classList.remove('hidden', 'closing');

  const unlockAudio = () => {
    // 视频占用声音时先停掉 WebAudio 环境音
    if (AudioSys.ctx && AudioSys.ctx.state === 'running') AudioSys.ctx.suspend();
  };
  unlockAudio();

  let progressed = false;
  const markProgress = () => { progressed = true; };
  v.addEventListener('timeupdate', markProgress, { once: true });
  v.addEventListener('playing', markProgress, { once: true });

  const p = v.play();
  if (p && typeof p.catch === 'function') {
    p.catch(() => {
      // 浏览器不允许带声自动播放时，退回静音播放，至少把画面播完
      v.muted = true;
      v.play().catch(() => closeDeathVideo(true));
    });
  }

  // 兜底：解码失败 / 卡片根本没加载时，封面图至少停留 2 秒再进结算，不会一闪而过
  deathVideoTimer = setTimeout(() => {
    if (progressed) return;
    deathVideoTimer = setTimeout(() => closeDeathVideo(), 2000);
  }, 4000);
}

function closeDeathVideo(immediate) {
  if (Game.state !== 'overvideo') return;
  const v = ui.deathVideoEl;
  clearTimeout(deathVideoTimer);
  if (v) {
    try { v.pause(); } catch (e) { /* ignore */ }
  }
  if (immediate) {
    ui.deathVideo.classList.add('hidden');
    ui.deathVideo.classList.remove('closing');
    afterDeathVideo();
    return;
  }
  ui.deathVideo.classList.add('closing');
  deathVideoTimer = setTimeout(() => {
    ui.deathVideo.classList.add('hidden');
    ui.deathVideo.classList.remove('closing');
    afterDeathVideo();
  }, 330);
}

// 视频结束后去哪：阵亡 → 结算界面；预览 → 回主菜单
function afterDeathVideo() {
  if (deathVideoMode === 'preview') {
    Game.state = 'menu';
    resetDeathVideo();
    AudioSys.ensure();
    ui.menu.classList.remove('hidden');
    return;
  }
  showOverModal();
}

function showOverModal() {
  if (Game.state === 'over') return;   // 已经结算过
  Game.state = 'over';
  resetDeathVideo();
  AudioSys.ensure();
  if (AudioSys.ctx && AudioSys.ctx.state === 'suspended') AudioSys.ctx.resume();
  AudioSys.over();
  ui.overModal.classList.remove('hidden');
}

// 收尾：视频归零、恢复默认状态，避免下次阵亡从中间接着播
function resetDeathVideo() {
  const v = ui.deathVideoEl;
  if (!v) return;
  try { v.pause(); v.currentTime = 0; } catch (e) { /* ignore */ }
  ui.deathVideo.classList.add('hidden');
  ui.deathVideo.classList.remove('closing');
}

if (ui.deathVideoEl) {
  ui.deathVideoEl.addEventListener('ended', () => closeDeathVideo());
  // 视频加载失败（格式不支持 / 文件缺失）时直接进入结算，别把玩家卡在黑屏
  ui.deathVideoEl.addEventListener('error', () => closeDeathVideo(true));
  ui.deathVideoEl.querySelector('source').addEventListener('error', () => closeDeathVideo(true));
}

function winGame() {
  Game.state = 'win';
  AudioSys.win();
  const totalAttempts = (Game.attempts || []).reduce((a, b) => a + b, 0) || 0;
  ui.winTime.textContent = formatTime(Game.totalTime);
  ui.winCrystal.textContent = Game.totalCrystals;
  ui.winScore.textContent = Game.score;
  ui.winAttempt.textContent = `${totalAttempts} 次`;
  ui.winModal.classList.remove('hidden');
  saveBest();
}

function saveBest() {
  const best = Math.max(Game.score, Number(localStorage.getItem('echo_best') || 0));
  localStorage.setItem('echo_best', best);
}

/* ==================== 十一、渲染 ==================== */

function render() {
  const { w, h, dpr } = Game.view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 背景
  ctx.fillStyle = '#05070f';
  ctx.fillRect(0, 0, w, h);

  if (Game.state === 'menu' || !Game.grid) {
    renderMenuBackdrop(w, h);
    return;
  }

  const shakeX = Game.shake > 0 ? (Math.random() - 0.5) * Game.shake : 0;
  const shakeY = Game.shake > 0 ? (Math.random() - 0.5) * Game.shake : 0;

  ctx.save();
  ctx.translate(-Game.cam.x * TILE + shakeX, -Game.cam.y * TILE + shakeY);

  drawFloorAndWalls();
  drawExit();
  drawChest();
  drawCrystals();
  drawEnemies();
  drawBoss();
  drawPlayer();
  drawWaves();
  drawBeams();
  drawParticles();

  ctx.restore();

  drawVignette(w, h);
}

// 菜单状态下的装饰背景（缓慢扩散的声波环）
function renderMenuBackdrop(w, h) {
  const cx = w / 2, cy = h / 2;
  for (let i = 0; i < 4; i++) {
    const t = (Game.time * 0.35 + i / 4) % 1;
    ctx.beginPath();
    ctx.arc(cx, cy, t * Math.max(w, h) * 0.6, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(34,230,255,${0.12 * (1 - t)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  // 星点
  ctx.fillStyle = 'rgba(160,230,255,0.5)';
  for (let i = 0; i < 40; i++) {
    const x = (i * 137.5) % w;
    const y = (i * 89.3) % h;
    const tw = 0.3 + 0.7 * Math.abs(Math.sin(Game.time * 1.5 + i));
    ctx.globalAlpha = tw * 0.5;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
}

// 地板 + 墙壁（只画视口内的格子，性能友好）
function drawFloorAndWalls() {
  const camX = Game.cam.x, camY = Game.cam.y;
  const x0 = Math.max(0, Math.floor(camX) - 1);
  const y0 = Math.max(0, Math.floor(camY) - 1);
  const x1 = Math.min(Game.cols - 1, Math.ceil(camX + Game.view.w / TILE) + 1);
  const y1 = Math.min(Game.rows - 1, Math.ceil(camY + Game.view.h / TILE) + 1);

  // 第一遍：地板与墙块填充
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const m = Game.memory[gy * Game.cols + gx];
      if (m <= 0.04) continue;
      const px = gx * TILE, py = gy * TILE;
      if (Game.grid[gy][gx] === 0) {
        ctx.fillStyle = `rgba(16,40,62,${0.30 * m})`;
        ctx.fillRect(px, py, TILE, TILE);
      } else {
        ctx.fillStyle = `rgba(10,24,42,${0.92 * m})`;
        roundRect(ctx, px + 1.5, py + 1.5, TILE - 3, TILE - 3, 5);
        ctx.fill();
      }
    }
  }

  // 第二遍：墙与路相邻的边画霓虹轮廓
  ctx.lineCap = 'round';
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (Game.grid[gy][gx] !== 1) continue;
      const m = Game.memory[gy * Game.cols + gx];
      if (m <= 0.04) continue;
      const px = gx * TILE, py = gy * TILE;
      ctx.shadowColor = 'rgba(34,230,255,0.85)';
      ctx.shadowBlur = 10 * m;
      ctx.strokeStyle = `rgba(34,230,255,${0.85 * m})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (!isWall(gx, gy - 1)) { ctx.moveTo(px, py + 1); ctx.lineTo(px + TILE, py + 1); }
      if (!isWall(gx, gy + 1)) { ctx.moveTo(px, py + TILE - 1); ctx.lineTo(px + TILE, py + TILE - 1); }
      if (!isWall(gx - 1, gy)) { ctx.moveTo(px + 1, py); ctx.lineTo(px + 1, py + TILE); }
      if (!isWall(gx + 1, gy)) { ctx.moveTo(px + TILE - 1, py); ctx.lineTo(px + TILE - 1, py + TILE); }
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
}

function drawPlayer() {
  const p = Game.player;
  const px = p.x * TILE, py = p.y * TILE;
  const bf = Game.buffs || {};

  // 缓速力场：地上一圈旋转的虚线光环
  if (bf.slow > 0) {
    const r = 3.4 * TILE;
    const rot = Game.time * 0.6;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(111,214,255,0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 18]);
    ctx.lineDashOffset = -rot * 40;
    ctx.globalAlpha = Math.min(1, bf.slow) * 0.9;
    ctx.stroke();
    ctx.setLineDash([]);
    const grad = ctx.createRadialGradient(px, py, r * 0.2, px, py, r);
    grad.addColorStop(0, 'rgba(111,214,255,0)');
    grad.addColorStop(1, 'rgba(111,214,255,0.09)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 拖尾（静默步时拖尾更淡，像影子）
  const silentOn = bf.silent > 0;
  for (const t of p.trail) {
    const a = (t.life / 0.35) * (silentOn ? 0.14 : 0.35);
    ctx.beginPath();
    ctx.arc(t.x * TILE, t.y * TILE, 7 * (t.life / 0.35), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(34,230,255,${a})`;
    ctx.fill();
  }

  // 微光光晕（静默步时收弱，避免「太亮被发现」的观感）
  const glowA = silentOn ? 0.09 : 0.20;
  const glow = ctx.createRadialGradient(px, py, 0, px, py, LIGHT_RADIUS * TILE);
  glow.addColorStop(0, `rgba(34,230,255,${glowA})`);
  glow.addColorStop(0.5, `rgba(34,230,255,${glowA * 0.3})`);
  glow.addColorStop(1, 'rgba(34,230,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(px, py, LIGHT_RADIUS * TILE, 0, Math.PI * 2);
  ctx.fill();

  // 无敌闪烁
  const blink = p.invuln > 0 ? (0.35 + 0.65 * Math.abs(Math.sin(Game.time * 18))) : 1;
  ctx.globalAlpha = blink;

  // 本体光球
  const body = ctx.createRadialGradient(px - 3, py - 4, 1, px, py, 13);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.4, '#a8f6ff');
  body.addColorStop(1, '#12b8d8');
  ctx.shadowColor = COLOR.cyan;
  ctx.shadowBlur = 22;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(px, py, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // 护盾：一圈缓慢自转的能量环 + 光斑
  if (bf.shield > 0) {
    const a = Math.min(1, bf.shield) * (0.55 + 0.45 * Math.sin(Game.time * 6));
    const rot = Game.time * 1.5;
    ctx.save();
    ctx.strokeStyle = '#7ef0c0';
    ctx.shadowColor = '#7ef0c0';
    ctx.shadowBlur = 14;
    ctx.globalAlpha = 0.78 + 0.22 * a;
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 3; i++) {
      const start = rot + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(px, py, 18, start, start + 1.25);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.22 + 0.12 * a;
    ctx.beginPath();
    ctx.arc(px, py, 18, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(126,240,192,0.12)';
    ctx.fill();
    ctx.restore();
  }

  ctx.globalAlpha = 1;
}

function drawWaves() {
  for (const w of Game.waves) {
    const a = 1 - w.r / w.maxR;
    const px = w.x * TILE, py = w.y * TILE, r = w.r * TILE;
    const col = w.color || COLOR.cyan;
    // 外层辉光环
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.85 * a;
    ctx.lineWidth = 3;
    ctx.shadowColor = col;
    ctx.shadowBlur = 18;
    ctx.stroke();
    // 内层淡环
    ctx.beginPath();
    ctx.arc(px, py, r * 0.9, 0, Math.PI * 2);
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.22 * a;
    ctx.lineWidth = 9;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// 射线（贯穿类技能）
function drawBeams() {
  for (const bm of Game.beams) {
    const a = clamp(bm.life / bm.maxLife, 0, 1);
    const x1 = bm.x1 * TILE, y1 = bm.y1 * TILE;
    const x2 = bm.x2 * TILE, y2 = bm.y2 * TILE;
    ctx.globalAlpha = a;
    ctx.strokeStyle = bm.color;
    ctx.shadowColor = bm.color;
    ctx.shadowBlur = 22;
    ctx.lineCap = 'round';
    // 外层粗光
    ctx.lineWidth = bm.width * a;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // 内层白芯
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = a * 0.9;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

function drawCrystals() {
  const p = Game.player;
  for (const c of Game.crystals) {
    if (c.taken) continue;
    const idx = Math.floor(c.y) * Game.cols + Math.floor(c.x);
    const dc = dist(c.x, c.y, p.x, p.y);
    const lit = Game.memory[idx] > 0.18 || dc < LIGHT_RADIUS + 0.4;
    // 晶体是声波唯一来源：远处也保留一点微弱微光，方便玩家循着找
    const faint = !lit && dc < 6;
    if (!lit && !faint) continue;
    const alpha = lit ? 1 : 0.28;
    const px = c.x * TILE;
    const py = c.y * TILE + Math.sin(Game.time * 3 + c.phase) * 3;
    const rot = Game.time * 1.8 + c.phase;

    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.shadowColor = COLOR.gold;
    ctx.shadowBlur = 16;
    const g = ctx.createLinearGradient(-9, -9, 9, 9);
    g.addColorStop(0, '#fff3c4');
    g.addColorStop(0.5, COLOR.gold);
    g.addColorStop(1, '#e08a1e');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, 11);
    ctx.lineTo(-8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 外圈微光
    ctx.beginPath();
    ctx.arc(px, py, 15 + Math.sin(Game.time * 4 + c.phase) * 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,209,102,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

function drawEnemies() {
  const p = Game.player;
  for (const e of Game.enemies) {
    const idx = Math.floor(e.y) * Game.cols + Math.floor(e.x);
    const stunned = e.stun > 0;
    const chase = e.alerted && !stunned;
    // 正在追击的暗影自身会发光，即使在黑暗中也能看到（否则太不公平）
    const visible = chase || dist(e.x, e.y, p.x, p.y) < LIGHT_RADIUS + 0.5 || Game.memory[idx] > 0.4;
    if (!visible) continue;
    const px = e.x * TILE, py = e.y * TILE;
    const pulse = 1 + Math.sin(e.phase) * (chase ? 0.16 : 0.08);
    // 追击时整体偏橙红、更亮
    const coreColor = chase ? '#ff6b3d' : COLOR.red;

    // 暗影外晕
    const glow = ctx.createRadialGradient(px, py, 2, px, py, (chase ? 26 : 20) * pulse);
    glow.addColorStop(0, stunned ? 'rgba(120,160,180,0.5)' : chase ? 'rgba(255,107,61,0.7)' : 'rgba(255,59,92,0.55)');
    glow.addColorStop(1, 'rgba(255,59,92,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(px, py, (chase ? 26 : 20) * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 本体
    ctx.shadowColor = stunned ? '#8fb6c9' : coreColor;
    ctx.shadowBlur = e.hitFlash > 0 ? 26 : 16;
    const body = ctx.createRadialGradient(px - 3, py - 4, 1, px, py, 12);
    if (stunned) {
      body.addColorStop(0, '#cfe6ef');
      body.addColorStop(1, '#5a7a8c');
    } else if (e.hitFlash > 0) {
      body.addColorStop(0, '#ffffff');
      body.addColorStop(1, coreColor);
    } else {
      body.addColorStop(0, '#ff9db0');
      body.addColorStop(0.5, coreColor);
      body.addColorStop(1, '#8f1030');
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(px, py, 11 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 眼睛
    if (!stunned) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(px - 4, py - 2, 2.2, 0, Math.PI * 2);
      ctx.arc(px + 4, py - 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a0010';
      ctx.beginPath();
      ctx.arc(px - 4 + e.dir.x * 1.2, py - 2 + e.dir.y * 1.2, 1.1, 0, Math.PI * 2);
      ctx.arc(px + 4 + e.dir.x * 1.2, py - 2 + e.dir.y * 1.2, 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 眩晕星星
      ctx.fillStyle = COLOR.cyan;
      for (let i = 0; i < 3; i++) {
        const a = Game.time * 5 + (i * Math.PI * 2) / 3;
        const sx = px + Math.cos(a) * 13;
        const sy = py - 14 + Math.sin(a) * 3;
        ctx.beginPath();
        ctx.arc(sx, sy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 追击中被削弱时显示血条
    if (!stunned && e.hp < e.maxHp) {
      const w = 22, hh = 3;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(px - w / 2, py - 20, w, hh);
      ctx.fillStyle = COLOR.red;
      ctx.fillRect(px - w / 2, py - 20, w * (e.hp / e.maxHp), hh);
    }

    // 发现玩家的「!」提示
    if (e.alertFlash > 0 || chase) {
      const a = Math.min(1, (e.alertFlash > 0 ? e.alertFlash : 1) * 1.6);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 10;
      ctx.fillText('!', px, py - 18 - Math.sin(Game.time * 8) * 2);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }
  }
}

// Boss：守在第三关出口附近的大型暗影
function drawBoss() {
  const b = Game.boss;
  if (!b || b.dead) return;
  const p = Game.player;
  const idx = Math.floor(b.y) * Game.cols + Math.floor(b.x);
  const visible = dist(b.x, b.y, p.x, p.y) < LIGHT_RADIUS + 2.2 || Game.memory[idx] > 0.3;
  if (!visible) return;

  const px = b.x * TILE, py = b.y * TILE;
  const stunned = b.stun > 0;
  const pulse = 1 + Math.sin(b.phase * 1.5) * 0.07;
  const R = 22 * pulse;

  // 外圈光环
  const glow = ctx.createRadialGradient(px, py, 4, px, py, R * 2.1);
  glow.addColorStop(0, stunned ? 'rgba(120,170,190,0.45)' : 'rgba(255,45,149,0.5)');
  glow.addColorStop(0.6, stunned ? 'rgba(120,170,190,0.15)' : 'rgba(255,59,92,0.18)');
  glow.addColorStop(1, 'rgba(255,45,149,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(px, py, R * 2.1, 0, Math.PI * 2); ctx.fill();

  // 旋转荆棘环
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(b.phase * 0.9);
  ctx.strokeStyle = stunned ? 'rgba(150,190,210,0.8)' : 'rgba(255,45,149,0.85)';
  ctx.lineWidth = 2.5;
  ctx.shadowColor = stunned ? '#9fc8da' : COLOR.magenta;
  ctx.shadowBlur = 14;
  for (let i = 0; i < 6; i++) {
    const a0 = (i * Math.PI * 2) / 6;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.35, a0, a0 + 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // 本体
  const body = ctx.createRadialGradient(px - 6, py - 8, 2, px, py, R);
  if (stunned) {
    body.addColorStop(0, '#dff0f7');
    body.addColorStop(1, '#5a7a8c');
  } else if (b.hitFlash > 0) {
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.6, '#ff6b8a');
    body.addColorStop(1, '#8f1030');
  } else {
    body.addColorStop(0, '#ff8fb0');
    body.addColorStop(0.45, '#c1123f');
    body.addColorStop(1, '#3d0416');
  }
  ctx.fillStyle = body;
  ctx.shadowColor = stunned ? '#9fc8da' : COLOR.magenta;
  ctx.shadowBlur = 22;
  ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;

  // 眼睛
  if (!stunned) {
    ctx.fillStyle = '#ffe9f2';
    ctx.beginPath();
    ctx.ellipse(px - 8, py - 3, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(px + 8, py - 3, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b0007';
    const ex = b.alerted ? b.dir.x * 2.2 : 0;
    const ey = b.alerted ? b.dir.y * 1.6 : 0;
    ctx.beginPath();
    ctx.arc(px - 8 + ex, py - 3 + ey, 2, 0, Math.PI * 2);
    ctx.arc(px + 8 + ex, py - 3 + ey, 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = COLOR.cyan;
    for (let i = 0; i < 4; i++) {
      const a = Game.time * 5 + (i * Math.PI * 2) / 4;
      ctx.beginPath();
      ctx.arc(px + Math.cos(a) * R * 0.9, py - R - 8 + Math.sin(a) * 4, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 血条
  const bw = 62, bh = 5;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(ctx, px - bw / 2, py - R - 26, bw, bh, 3);
  ctx.fill();
  const ratio = Math.max(0, b.hp / b.maxHp);
  const grad = ctx.createLinearGradient(px - bw / 2, 0, px + bw / 2, 0);
  grad.addColorStop(0, '#ff2d95');
  grad.addColorStop(1, '#ffd166');
  ctx.fillStyle = grad;
  roundRect(ctx, px - bw / 2, py - R - 26, bw * ratio, bh, 3);
  ctx.fill();
  // BOSS 标签
  ctx.fillStyle = 'rgba(255,209,102,0.9)';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BOSS', px, py - R - 30);
}

// 技能箱（第二关通关口）
function drawChest() {
  const c = Game.chest;
  if (!c) return;
  const px = c.x * TILE, py = c.y * TILE;
  const bob = Math.sin(Game.time * 2.4) * 2;
  const pulse = 1 + Math.sin(Game.time * 3) * 0.1;

  // 金色光柱
  const glow = ctx.createRadialGradient(px, py, 2, px, py, 34);
  glow.addColorStop(0, c.opened ? 'rgba(57,255,136,0.30)' : 'rgba(255,209,102,0.42)');
  glow.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(px, py, 34, 0, Math.PI * 2); ctx.fill();

  ctx.save();
  ctx.translate(px, py + bob);

  // 箱体
  const bw = 26, bh = 20;
  ctx.shadowColor = c.opened ? COLOR.green : COLOR.gold;
  ctx.shadowBlur = 16;
  ctx.fillStyle = c.opened ? '#1d5c3c' : '#5a3a12';
  roundRect(ctx, -bw / 2, -bh / 2 + 3, bw, bh - 3, 3);
  ctx.fill();
  // 箱盖
  ctx.fillStyle = c.opened ? '#2f8f5b' : '#8a5a1c';
  if (c.opened) {
    ctx.save();
    ctx.translate(0, -bh / 2 + 3);
    ctx.rotate(-0.75);
    roundRect(ctx, -bw / 2, -8, bw, 8, 3);
    ctx.fill();
    ctx.restore();
  } else {
    roundRect(ctx, -bw / 2, -bh / 2 - 2, bw, 9, 3);
    ctx.fill();
  }
  // 金色包边与锁扣
  ctx.strokeStyle = c.opened ? '#7dffb0' : '#ffd166';
  ctx.lineWidth = 2;
  roundRect(ctx, -bw / 2, -bh / 2 + 3, bw, bh - 3, 3);
  ctx.stroke();
  ctx.fillStyle = c.opened ? '#7dffb0' : '#ffd166';
  ctx.fillRect(-2.5, -bh / 2, 5, 7);
  ctx.restore();
  ctx.shadowBlur = 0;

  // 未开启时的「?」与提示
  if (!c.opened) {
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', px, py - 22 - Math.sin(Game.time * 4) * 2);
    ctx.globalAlpha = 1;

    // 靠近时提示
    if (dist(c.x, c.y, Game.player.x, Game.player.y) < 2.2) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(255,209,102,0.95)';
      ctx.font = '11px sans-serif';
      ctx.fillText('靠近开启技能箱', px, py + 34);
      ctx.globalAlpha = 1;
    }
  }
  void pulse;
}

function drawExit() {
  const e = Game.exit;
  const idx = Math.floor(e.y) * Game.cols + Math.floor(e.x);
  const m = Game.memory[idx];
  const visible = e.visited || m > 0.15;
  if (!visible) return;
  const px = e.x * TILE, py = e.y * TILE;
  const pulse = 1 + Math.sin(Game.time * 3.5) * 0.12;
  const baseAlpha = e.visited && m <= 0.15 ? 0.55 : 1;

  ctx.globalAlpha = baseAlpha;

  // 光柱
  const beam = ctx.createRadialGradient(px, py, 0, px, py, 34);
  beam.addColorStop(0, 'rgba(57,255,136,0.35)');
  beam.addColorStop(1, 'rgba(57,255,136,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.arc(px, py, 34, 0, Math.PI * 2);
  ctx.fill();

  // 旋转外环
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(Game.time * 1.2);
  ctx.strokeStyle = COLOR.green;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = COLOR.green;
  ctx.shadowBlur = 14;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, 15 * pulse, (i * Math.PI * 2) / 3, (i * Math.PI * 2) / 3 + Math.PI / 2.2);
    ctx.stroke();
  }
  ctx.restore();

  // 中心核心
  const core = ctx.createRadialGradient(px, py, 0, px, py, 9);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.5, COLOR.green);
  core.addColorStop(1, 'rgba(57,255,136,0.1)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(px, py, 8 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const pt of Game.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x * TILE, pt.y * TILE, pt.size * a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 屏幕暗角：强化「视野有限」的黑暗感
function drawVignette(w, h) {
  const p = Game.player;
  const px = (p.x - Game.cam.x) * TILE;
  const py = (p.y - Game.cam.y) * TILE;
  const g = ctx.createRadialGradient(
    px, py, Math.min(w, h) * 0.20,
    px, py, Math.max(w, h) * 0.72
  );
  g.addColorStop(0, 'rgba(2,4,10,0)');
  g.addColorStop(0.65, 'rgba(2,4,10,0.30)');
  g.addColorStop(1, 'rgba(2,4,10,0.80)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// 出口已被发现但在屏幕外时，在屏幕边缘显示绿色指引箭头
function drawExitIndicator(w, h) {
  if (!Game.exit || !Game.exit.visited || Game.state !== 'playing') return;
  const ex = (Game.exit.x - Game.cam.x) * TILE;
  const ey = (Game.exit.y - Game.cam.y) * TILE;
  const margin = 56;
  if (ex > margin && ex < w - margin && ey > margin && ey < h - margin) return;

  const cx = w / 2, cy = h / 2;
  const ang = Math.atan2(ey - cy, ex - cx);
  const ax = clamp(ex, margin, w - margin);
  const ay = clamp(ey, margin + 30, h - margin);
  const pulse = 0.7 + 0.3 * Math.sin(Game.time * 5);

  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(ang);
  ctx.globalAlpha = pulse;
  ctx.shadowColor = COLOR.green;
  ctx.shadowBlur = 16;
  ctx.fillStyle = COLOR.green;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-8, 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 距离（格）
  const d = Math.round(dist(Game.exit.x, Game.exit.y, Game.player.x, Game.player.y));
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = COLOR.green;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${d} 格`, ax, ay + 26);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

/* ==================== 十二、HUD 与弹窗 ==================== */

let toastTimer = null;
function showToast(msg) {
  if (!ui.toast) return;
  ui.toast.textContent = msg;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1500);
}
function updateHUD() {
  ui.levelValue.textContent = `${Game.levelIndex + 1} / ${LEVELS.length}`;
  ui.livesValue.textContent = '●'.repeat(Math.max(0, Game.lives)) + '○'.repeat(Math.max(0, MAX_LIVES - Game.lives));

  // 声波充能条：每 3 个晶体满一格
  const ready = Game.crystalBank >= CRYSTAL_PER_WAVE;
  const progress = Math.min(Game.crystalBank, CRYSTAL_PER_WAVE);
  ui.energyFill.style.width = `${(progress / CRYSTAL_PER_WAVE) * 100}%`;
  ui.energyWrap.classList.toggle('ready', ready && Game.waves.length === 0);
  ui.waveCount.textContent = ready
    ? `声波 ×${Math.floor(Game.crystalBank / CRYSTAL_PER_WAVE)}`
    : `声波 ${Game.crystalBank}/${CRYSTAL_PER_WAVE}`;

  // 晶体芯片显示「可用晶体」（会被声波消耗）
  ui.crystalValue.textContent = Game.crystalBank;
  ui.timeValue.textContent = formatTime(Game.levelTime);
}

function showBanner(cfg) {
  const attempt = Game.levelAttempt || 1;
  ui.bannerKicker.textContent = attempt > 1
    ? `区域 ${Game.levelIndex + 1} · 第 ${attempt} 次挑战`
    : `区域 ${Game.levelIndex + 1}`;
  ui.bannerTitle.textContent = cfg.name;
  ui.bannerDesc.textContent = cfg.desc;
  ui.banner.classList.remove('hidden');
  // 重新触发动画
  const card = ui.banner.querySelector('.banner-card');
  card.style.animation = 'none';
  void card.offsetWidth;
  card.style.animation = '';
  clearTimeout(Game.bannerTimer);
  Game.bannerTimer = setTimeout(() => ui.banner.classList.add('hidden'), 2200);
}

function togglePause() {
  if (Game.state === 'playing') {
    Game.state = 'paused';
    ui.pauseModal.classList.remove('hidden');
  } else if (Game.state === 'paused') {
    Game.state = 'playing';
    ui.pauseModal.classList.add('hidden');
  }
}

function backToMenu() {
  Game.state = 'menu';
  resetDeathVideo();
  ui.pauseModal.classList.add('hidden');
  ui.clearModal.classList.add('hidden');
  ui.overModal.classList.add('hidden');
  ui.winModal.classList.add('hidden');
  ui.chestModal.classList.add('hidden');
  ui.hud.classList.add('hidden');
  ui.touch.classList.add('hidden');
  ui.skillBar.classList.add('hidden');
  ui.buffBar.classList.add('hidden');
  ui.menu.classList.remove('hidden');
}

/* ==================== 十三、输入系统 ==================== */

const keys = {};
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys[k] = true;

  // 死亡视频播放中：空格 / 回车 / Esc 直接跳过，进结算界面
  if (Game.state === 'overvideo') {
    if ([' ', 'enter', 'escape'].includes(k) && !e.repeat) closeDeathVideo();
    return;
  }

  // 数字键 1 / 2 / 3：技能箱弹窗里 = 勾选第 1/2/3 个候选；游戏中 = 释放对应技能框
  if (['1', '2', '3'].includes(k) && !e.repeat) {
    if (!ui.chestModal.classList.contains('hidden')) toggleChestPick(Number(k) - 1);
    else castSkill(Number(k) - 1);
  }
  if (k === ' ' && !e.repeat) fireWave();
  if ((k === 'escape' || k === 'p') && !e.repeat) togglePause();
  if (k === 'r' && Game.state === 'playing') startLevel(Game.levelIndex);
  if (k === 'enter' && !e.repeat) {
    if (!ui.menu.classList.contains('hidden')) startGame();
    else if (!ui.chestModal.classList.contains('hidden')) claimChest();
    else if (!ui.clearModal.classList.contains('hidden')) onNextLevel();
    else if (!ui.overModal.classList.contains('hidden')) startLevel(Game.levelIndex);
    else if (!ui.winModal.classList.contains('hidden')) startGame();
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.key.toLowerCase()] = false;
});

// 鼠标点击画布也可以发射声波（桌面端）
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') fireWave();
});

// ---- 虚拟摇杆 ----
const joy = { active: false, id: null, cx: 0, cy: 0, dx: 0, dy: 0 };

ui.joystick.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  joy.active = true;
  joy.id = e.pointerId;
  joy.cx = e.clientX;
  joy.cy = e.clientY;
  ui.joystick.setPointerCapture(e.pointerId);
});

ui.joystick.addEventListener('pointermove', (e) => {
  if (!joy.active || e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.cx;
  let dy = e.clientY - joy.cy;
  const max = 46;
  const d = Math.hypot(dx, dy);
  if (d > max) { dx = (dx / d) * max; dy = (dy / d) * max; }
  joy.dx = dx / max;
  joy.dy = dy / max;
  ui.knob.style.transform = `translate(${dx}px, ${dy}px)`;
});

function joyEnd(e) {
  if (e.pointerId !== joy.id) return;
  joy.active = false;
  joy.id = null;
  joy.dx = 0;
  joy.dy = 0;
  ui.knob.style.transform = 'translate(0, 0)';
}
ui.joystick.addEventListener('pointerup', joyEnd);
ui.joystick.addEventListener('pointercancel', joyEnd);

// ---- 声波按钮 ----
ui.btnWave.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  fireWave();
});

// ---- 按钮事件 ----
ui.btnStart.addEventListener('click', () => { AudioSys.ensure(); AudioSys.click(); startGame(); });
ui.btnPause.addEventListener('click', () => { AudioSys.click(); togglePause(); });
ui.btnResume.addEventListener('click', () => { AudioSys.click(); togglePause(); });
ui.btnRestart.addEventListener('click', () => { AudioSys.click(); startLevel(Game.levelIndex); });
ui.btnQuit.addEventListener('click', () => { AudioSys.click(); backToMenu(); });
ui.btnNext.addEventListener('click', () => { AudioSys.click(); onNextLevel(); });
ui.btnRetry.addEventListener('click', () => { AudioSys.click(); startLevel(Game.levelIndex); });
ui.btnOverMenu.addEventListener('click', () => { AudioSys.click(); backToMenu(); });
ui.btnSkipVideo.addEventListener('click', (e) => { e.stopPropagation(); closeDeathVideo(); });
// 主菜单「预览彩蛋」：不用真的死一次也能看到这段视频
ui.btnPreviewVideo.addEventListener('click', (e) => {
  e.stopPropagation();
  AudioSys.ensure();
  AudioSys.click();
  ui.menu.classList.add('hidden');
  playDeathVideo('preview');
});
ui.btnPlayAgain.addEventListener('click', () => { AudioSys.click(); startGame(); });

// ---- 技能栏点击 ----
ui.skillSlots.forEach((el, i) => {
  if (!el) return;
  el.addEventListener('click', () => {
    AudioSys.ensure();
    castSkill(i);
  });
});

// ---- 技能箱领取 ----
function claimChest() {
  if (!Game.chestPick || Game.chestPick.length !== 2) {
    AudioSys.deny();
    showToast('技能箱需要选满 2 个技能');
    return;
  }
  const picked = Game.chestPick.map((i) => Game.chestOffer[i]);
  Game.skills = [SKILL_SONAR, picked[0], picked[1]];
  ui.chestModal.classList.add('hidden');
  Game.state = 'playing';
  nudgePlayerOffExit();
  updateSkillBar();
  updateHUD();
  showToast(`已装备 ${picked[0].name} / ${picked[1].name} · 数字键 1/2/3 释放`);
  AudioSys.click();
}

// 领箱后玩家正站在出口上，把他轻轻推到旁边的通路，避免瞬间过关
function nudgePlayerOffExit() {
  const p = Game.player;
  if (!p || !Game.exit) return;
  if (dist(p.x, p.y, Game.exit.x, Game.exit.y) > 1.0) return;
  let best = null, bestD = Infinity;
  for (let y = 1; y < Game.rows - 1; y++) {
    for (let x = 1; x < Game.cols - 1; x++) {
      if (Game.grid[y][x] !== 0) continue;
      const d = dist(x + 0.5, y + 0.5, Game.exit.x, Game.exit.y);
      if (d > 1.0 && d < 2.6 && d < bestD) { bestD = d; best = { x: x + 0.5, y: y + 0.5 }; }
    }
  }
  if (best) {
    burst(p.x, p.y, COLOR.cyan, 14, 3);
    p.x = best.x;
    p.y = best.y;
    p.invuln = Math.max(p.invuln, 1.0);
    p.trail.length = 0;
  }
}
ui.btnChestClaim.addEventListener('click', claimChest);

function onNextLevel() {
  if (Game.levelIndex + 1 < LEVELS.length) {
    startLevel(Game.levelIndex + 1);
  } else {
    winGame();
  }
}

// ---- 音效开关 ----
function refreshSoundBtn() {
  ui.btnSound.textContent = AudioSys.enabled ? '♪' : '✕';
  ui.btnSound.classList.toggle('off', !AudioSys.enabled);
}
ui.btnSound.addEventListener('click', () => {
  AudioSys.enabled = !AudioSys.enabled;
  localStorage.setItem('echo_sound', AudioSys.enabled ? 'on' : 'off');
  if (AudioSys.enabled) { AudioSys.ensure(); AudioSys.click(); }
  refreshSoundBtn();
});
refreshSoundBtn();

/* ==================== 十四、画布自适应 ==================== */

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  Game.view.w = w;
  Game.view.h = h;
  Game.view.dpr = dpr;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  computeTile();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
resize();

/* ==================== 十五、主循环 ==================== */

let lastTime = performance.now();
function loop(now) {
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  dt = Math.min(dt, 0.05); // 切后台回来时避免大跳变

  if (Game.state === 'playing') update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// 页面失焦时自动暂停，防止「回来就死」
document.addEventListener('visibilitychange', () => {
  if (document.hidden && Game.state === 'playing') togglePause();
});
