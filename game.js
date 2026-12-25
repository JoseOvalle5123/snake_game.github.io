"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");
const levelEl = document.getElementById("level");

/* ================== CONFIGURACIÓN ================== */
const box = 15;
const baseSize = 450;
const cols = Math.floor(baseSize / box);
const rows = Math.floor(baseSize / box);
const TAU = Math.PI * 2;

// Los valores de movimiento/tiempos de los bosses se diseñaron para un tick de 120 ms
// (la velocidad inicial de la serpiente). Se convierten a tiempo real con BASE_TICK_MS,
// así ya no dependen de la velocidad actual de la serpiente.
const BASE_TICK_MS = 120;
const POISON_TICK_MS = 500; // daño de veneno cada 0.5 s
const BURN_TICK_MS = 333; // daño de quemadura cada ~0.33 s
const BOSS_DOUBLE_FROM_LEVEL = 10; // 1 boss al principio, 2 desde este nivel
const OBSTACLE_SCALE = 2.5; // tamaño visual de la estalactita
const COIN_SCALE = 2.4; // tamaño visual del alma
const OBSTACLE_SAFE_CELLS = 4; // nada peligroso aparece a menos de 4 celdas de la cabeza

// ---- Power-ups ----
const POWERUP_EVERY_FOODS = 5; // aparece uno cada 5 comidas
const POWERUP_LIFETIME_MS = 10000; // desaparece si no lo tomas
const POWERUP_DURATION = { magnet: 8000, slow: 6000, ghost: 5000 };
const POWERUP_INFO = {
  magnet: { label: "IMÁN", color: "#ff4d6d" },
  slow: { label: "CÁMARA LENTA", color: "#b388ff" },
  ghost: { label: "FANTASMA", color: "#7CFFB2" },
};
const SLOW_FACTOR = 0.6; // el mundo corre al 60 % con la cámara lenta
const MAGNET_RADIUS_CELLS = 6;
const MAGNET_STEP_MS = 140;

// ---- Obstáculos nuevos ----
const LAVA_PERIOD_MS = 4200; // ciclo completo
const LAVA_WARN_AT = 2400; // empieza a parpadear
const LAVA_ACTIVE_AT = 3000; // quema hasta el final del ciclo
const LAVA_SCALE = 1.5;
const FIREBALL_STEP_MS = 320; // una celda cada 320 ms
const FIREBALL_SCALE = 1.7;

// ---- Efectos y combo ----
const COMBO_WINDOW_MS = 3000;

// ---- Biomas: el bioma cambia cada BIOME_LEVELS niveles (infierno → cripta helada → infierno…) ----
const BIOME_LEVELS = 5;
const BIOME_NAMES = { hell: "INFIERNO", ice: "CRIPTA HELADA" };
const BIOME_COLORS = { hell: "#ff7a18", ice: "#8fdcff" };
// Para probar un bioma directo: añade ?biome=ice (o ?biome=hell) a la URL
const FORCED_BIOME = (() => {
  try {
    const b = new URLSearchParams(location.search).get("biome");
    return b === "ice" || b === "hell" ? b : null;
  } catch (e) {
    return null;
  }
})();
const ICE_SLIDE_STEPS = 1; // en el hielo el giro tarda una celda extra en hacerse efecto
const ICEFALL_WARN_MS = 1400; // aviso antes de que caiga el carámbano
const ICEFALL_LINGER_MS = 350; // tiempo que queda clavado (mortal)
const ICEFALL_MAX = 2; // máximo de carámbanos a la vez
const ICE_ROCK_SCALE = 2.3;
const BOSS_ART_SCALE = 1.25; // solo visual: la colisión no cambia
// Dificultad de los jefes
const BOSS_SPEED_MULT = 1.3; // velocidad de movimiento
const BOSS_SHOT_SPEED_MULT = 1.25; // velocidad de los proyectiles
const BOSS_ENRAGE_HEALTH = 0.5; // por debajo de esta fracción de vida se enfurece (dispara 25 % más rápido)
const BOSS_FAN_SPREAD = 0.3; // apertura (radianes) de las ráfagas en abanico
const BOSS_RAIN_COUNT = 12; // proyectiles por anillo de la lluvia de estalactitas
const FROSTWISP_SCALE = 1.7;
const SHIELD_INVULN_MS = 1500; // invulnerabilidad tras absorber un golpe con el escudo
const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/* ================== CANVAS NÍTIDO (devicePixelRatio) ================== */
// Resolución interna alta, pero todo el código sigue dibujando en coordenadas de 450x450.
const dpr0 = Math.min(window.devicePixelRatio || 1, 3);
let dpr = dpr0; // escala real del canvas: sube si el tablero se muestra más grande que 450 px (PC)
canvas.width = baseSize * dpr;
canvas.height = baseSize * dpr;
ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

function fitCanvas() {
  const css = canvas.getBoundingClientRect().width || baseSize;
  const target = Math.min(3, dpr0 * Math.max(1, css / baseSize));
  const px = Math.round(baseSize * target);
  if (px === canvas.width) return;
  canvas.width = px;
  canvas.height = px;
  dpr = px / baseSize;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", fitCanvas);
window.addEventListener("load", fitCanvas);
fitCanvas();
ctx.imageSmoothingQuality = "high";

// shadowBlur no se escala con la transformación, así que se compensa aquí.
const setGlow = (n) => {
  ctx.shadowBlur = n * dpr;
};

/* ================== ALMACENAMIENTO SEGURO ================== */
function storageGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    /* modo privado o almacenamiento bloqueado: se ignora */
  }
}

/* ================== SKINS ================== */
const skins = [
  {
    name: "Classic",
    head: "#aa9871",
    body: "#d49c34",
    glow: "#8f8d25",
    price: 0,
    ability: "none",
    abilityName: "Sin habilidad",
    energyCost: 0,
  },
  {
    name: "Blue",
    head: "#54aef7",
    body: "#90CAF9",
    glow: "#2e9efa",
    price: 50,
    ability: "lightning",
    abilityName: "Rayo",
    abilityDesc: "Daño eléctrico a boss",
    energyCost: 50,
    duration: 1000,
  },
  {
    name: "Purple",
    head: "#9C27B0",
    body: "#CE93D8",
    glow: "#9C27B0",
    price: 75,
    ability: "poison",
    abilityName: "Veneno",
    abilityDesc: "Envenena a un boss",
    energyCost: 60,
    duration: 8000,
  },
  {
    name: "Gold",
    head: "#d6ba1c",
    body: "#FFF176",
    glow: "#FFD700",
    price: 150,
    ability: "golden_shield",
    abilityName: "Escudo Dorado",
    abilityDesc: "Inmune + ralentiza",
    energyCost: 70,
    duration: 5000,
  },
  {
    name: "Infernal",
    head: "#5c0606",
    body: "#120000",
    glow: "#ff0000",
    price: 300,
    ability: "infernal_burst",
    abilityName: "Infierno",
    abilityDesc: "Quema + Explosión",
    energyCost: 80,
    duration: 6000,
    infernal: true,
  },
];

/* ================== PROGRESO GUARDADO ================== */
function loadUnlockedSkins() {
  try {
    const arr = JSON.parse(storageGet("unlockedSkins", "null"));
    if (Array.isArray(arr) && arr.length === skins.length) {
      const fixed = arr.map(Boolean);
      fixed[0] = true;
      return fixed;
    }
  } catch (e) {
    /* JSON corrupto: se usan los valores por defecto */
  }
  return skins.map((_, i) => i === 0);
}

let unlockedSkins = loadUnlockedSkins();
let skinIndex = Number(storageGet("skinIndex", "0")) || 0;
if (!skins[skinIndex] || !unlockedSkins[skinIndex]) skinIndex = 0;
let coins = Number(storageGet("coins", "0")) || 0;
let highScore = Number(storageGet("highScore", "0")) || 0;
let muted = storageGet("muted", "0") === "1";
let haptics = storageGet("haptics", "1") === "1";
let newRecord = false;

/* ================== MEJORAS (se compran con almas) ================== */
const UPGRADES = [
  { id: "shield", name: "Escudo inicial", desc: "Empiezas cada partida con escudo", max: 2, costs: [100, 220] },
  { id: "harvest", name: "Cosecha de almas", desc: "+10% de almas al terminar", max: 5, costs: [60, 100, 150, 220, 300] },
  { id: "power", name: "Poder prolongado", desc: "+15% duración de power-ups", max: 5, costs: [50, 80, 120, 170, 240] },
  { id: "combo", name: "Combo extendido", desc: "+0,4 s de ventana de combo", max: 4, costs: [50, 90, 140, 200] },
  { id: "recharge", name: "Recarga rápida", desc: "+20% de energía al comer", max: 3, costs: [60, 110, 180] },
];

function loadUpgrades() {
  let raw = {};
  try {
    raw = JSON.parse(storageGet("upgrades", "{}")) || {};
  } catch (e) {
    raw = {};
  }
  const out = {};
  for (const u of UPGRADES) {
    const n = Math.floor(Number(raw[u.id]));
    out[u.id] = Number.isFinite(n) ? Math.max(0, Math.min(u.max, n)) : 0;
  }
  return out;
}
let upgrades = loadUpgrades();

const powerDuration = (k) => POWERUP_DURATION[k] * (1 + 0.15 * upgrades.power);
const comboWindow = () => COMBO_WINDOW_MS + 400 * upgrades.combo;
const rechargeMult = () => 1 + 0.2 * upgrades.recharge;
const harvestMult = () => 1 + 0.1 * upgrades.harvest;

function saveProgress() {
  storageSet("coins", String(coins));
  storageSet("skinIndex", String(skinIndex));
  storageSet("unlockedSkins", JSON.stringify(unlockedSkins));
  storageSet("highScore", String(highScore));
  storageSet("upgrades", JSON.stringify(upgrades));
}

/* ================== ESTADO ================== */
let snake,
  food,
  coin = null,
  direction;
let score = 0,
  level = 1,
  speed = 120;
let paused = false,
  gameOver = false;
let screen = "menu";
let pauseLock = false;
let lastLevelGenerated = 1;

// Reloj de juego (ms): solo avanza mientras se juega. Las habilidades y efectos lo usan,
// así que la pausa ya no los consume. worldTime avanza más lento con la cámara lenta.
let gameTime = 0;
let worldTime = 0;
let accumulator = 0;
let lastFrame = 0;
let frameDt = 16;

// Movimiento suave: posición del paso anterior para interpolar al dibujar
let prevSnake = [];
let stepAlpha = 1;
let headAngle = 0;

// Cola de giros: evita el giro de 180° al pulsar dos direcciones entre ticks.
let inputQueue = [];
const OPPOSITE = { UP: "DOWN", DOWN: "UP", LEFT: "RIGHT", RIGHT: "LEFT" };

// Energía y habilidades de la skin
let energy = 100;
const maxEnergy = 100;
let abilityActive = false;
let abilityEndTime = 0;

// Efectos de estado en bosses (guardan la referencia al boss, no su índice)
let poisonedBosses = []; // {boss, endTime, timer}
let burningBosses = []; // {boss, endTime, timer}
let lightningEffect = null; // {x, y, targetX, targetY, endTime, blocked}

// Power-ups
let powerup = null; // {type, x, y, expire, born}
let foodsSincePowerup = 0;
const effects = { magnet: 0, slow: 0, ghost: 0 }; // gameTime en que termina cada efecto
let magnetTimer = 0;
let slowWas = false;
const isActive = (k) => effects[k] > gameTime;

// Combo
let combo = 0;
let comboTimer = 0;
const comboMult = (c) => (c >= 10 ? 4 : c >= 6 ? 3 : c >= 3 ? 2 : 1);

// Efectos visuales
let particles = [];
let floaters = [];
let shake = { time: 0, dur: 1, mag: 0, ox: 0, oy: 0 };
let foodBornAt = 0;

// Bioma, hielo, escudo
let biome = "hell";
let pendingDir = null; // giro retenido por el hielo
let icefalls = []; // {x, y, t, hit}
let icefallTimer = 0;
let snow = [];
let biomeFlash = 0;
let shields = 0;
let invulnUntil = 0;
let lastEarned = 0;
let shopFlash = null; // {i, ok, until}

const biomeFor = (lvl) => FORCED_BIOME || (Math.floor((lvl - 1) / BIOME_LEVELS) % 2 === 0 ? "hell" : "ice");

/* ================== IMÁGENES ================== */
function loadImg(src) {
  const o = { img: new Image(), ok: false };
  o.img.onload = () => (o.ok = true);
  o.img.src = src;
  return o;
}

const snakeHeads = [];
const snakeBodies = [];
for (let i = 0; i < skins.length; i++) {
  snakeHeads.push(loadImg(`icon/snake_head_${i}.webp`));
  snakeBodies.push(loadImg(`icon/snake_body_${i}.webp`));
}

const stalactite = loadImg("icon/estalactita.webp");
const soul = loadImg("icon/soul.webp");
const bgImage = loadImg("icon/Escenario.webp");

// Cripta helada (puedes reemplazar estos archivos por tu propio arte)
const bgIce = loadImg("icon/Escenario_hielo.webp");
const iceRockImg = loadImg("icon/obstacle_ice.webp");
const icicleImg = loadImg("icon/obstacle_icicle.webp");
const frostwispImg = loadImg("icon/obstacle_frostwisp.webp");

// Power-ups y obstáculos nuevos (puedes reemplazar estos archivos por tu propio arte)
const powerupImgs = {
  magnet: loadImg("icon/powerup_magnet.webp"),
  slow: loadImg("icon/powerup_slow.webp"),
  ghost: loadImg("icon/powerup_ghost.webp"),
};
const lavaDormantImg = loadImg("icon/obstacle_lava.webp");
const lavaActiveImg = loadImg("icon/obstacle_lava_active.webp");
const fireballImg = loadImg("icon/obstacle_fireball.webp");

// La calavera usa el emoji 💀 como arte. Para usar tu propia imagen, súbela y descomenta:
const bossSkull = loadImg("icon/boss_skull.webp");
const bossSoul = loadImg("icon/boss_soul.webp");
const foodImg = loadImg("icon/food.webp");
const snowImg = loadImg("icon/snowflakes.webp"); // hoja de 3x2 copos de 64 px

/* ================== SONIDOS Y MÚSICA ================== */
const eatSound = new Audio("sounds/bite.mp3");
const soulSound = new Audio("sounds/coin.mp3");
const gameOverSound = new Audio("sounds/game_over.mp3");
const hitSound = new Audio("sounds/hit.mp3");
const powerupSound = new Audio("sounds/powerup.mp3");
eatSound.volume = 0.5;
soulSound.volume = 0.6;
gameOverSound.volume = 0.7;
hitSound.volume = 0.6;
powerupSound.volume = 0.6;

const menuMusic = new Audio("sounds/sound_menu.mp3");
const gameMusic = new Audio("sounds/music_game.mp3");
const bossFightMusic = new Audio("sounds/fight_boss.mp3");
const iceMusic = new Audio("sounds/music_ice.mp3");
const iceCrackSound = new Audio("sounds/ice_crack.mp3");
iceCrackSound.volume = 0.6;
menuMusic.loop = gameMusic.loop = bossFightMusic.loop = iceMusic.loop = true;
menuMusic.volume = 0.3;
gameMusic.volume = 0.4;
bossFightMusic.volume = 0.5;
iceMusic.volume = 0.4;

const tracks = { menu: menuMusic, game: gameMusic, boss: bossFightMusic, ice: iceMusic };
const allAudio = [eatSound, soulSound, gameOverSound, hitSound, powerupSound, iceCrackSound, menuMusic, gameMusic, bossFightMusic, iceMusic];
const gameTrack = () => (biome === "ice" ? "ice" : "game");
let currentTrack = null;

function play(sound) {
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

// Cambia de pista: pausa las demás y reproduce la pedida (null = silencio).
function setMusic(name) {
  for (const key in tracks) {
    if (key !== name) {
      tracks[key].pause();
      tracks[key].currentTime = 0;
    }
  }
  currentTrack = name;
  if (name) {
    const a = tracks[name];
    if (a.paused) {
      a.currentTime = 0;
      a.play().catch(() => {});
    }
  }
}

// La música se acelera un poco con el nivel y baja de ritmo con la cámara lenta.
function updateMusicRate() {
  const rate = (1 + Math.min(level, 12) * 0.012) * (isActive("slow") ? 0.88 : 1);
  gameMusic.playbackRate = rate;
  iceMusic.playbackRate = rate;
  bossFightMusic.playbackRate = rate;
}

function syncSlowAudio() {
  const s = isActive("slow");
  if (s !== slowWas) {
    slowWas = s;
    updateMusicRate();
  }
}

function applyMute() {
  allAudio.forEach((a) => (a.muted = muted));
  const btn = document.getElementById("mute-btn");
  if (btn) {
    btn.textContent = muted ? "🔇" : "🔊";
    btn.setAttribute("aria-pressed", String(muted));
    btn.setAttribute("aria-label", muted ? "Activar sonido" : "Silenciar");
  }
}

function applyHaptics() {
  const btn = document.getElementById("vibe-btn");
  if (btn) {
    btn.textContent = haptics ? "📳" : "📴";
    btn.setAttribute("aria-pressed", String(!haptics));
    btn.setAttribute("aria-label", haptics ? "Desactivar vibración" : "Activar vibración");
  }
}

function vibrate(pattern) {
  if (!haptics || reduceMotion || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch (e) {
    /* no soportado */
  }
}

// Los navegadores bloquean el audio hasta la primera interacción: se reintenta en cada una.
function resumeMusicOnInteraction() {
  if (currentTrack && tracks[currentTrack].paused && !document.hidden) {
    tracks[currentTrack].play().catch(() => {});
  }
}
window.addEventListener("pointerdown", resumeMusicOnInteraction);
window.addEventListener("keydown", resumeMusicOnInteraction);

/* ================== UTIL ================== */
const randPos = () => ({
  x: Math.floor(Math.random() * cols) * box,
  y: Math.floor(Math.random() * rows) * box,
});

const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ================== OBSTÁCULOS ================== */
// kinds: "rock" (estalactita fija), "lava" (intermitente), "fireball" (patrulla una línea)
let obstacles = [];

function obstacleCells(o) {
  return o.kind === "fireball" ? o.path : [o];
}

function cellBlocked(p) {
  return obstacles.some((o) => obstacleCells(o).some((c) => same(c, p)));
}

function lavaState(o) {
  const ph = (worldTime + o.offset) % LAVA_PERIOD_MS;
  return ph >= LAVA_ACTIVE_AT ? "active" : ph >= LAVA_WARN_AT ? "warn" : "dormant";
}

// ¿Este obstáculo mata a una cabeza que está en la celda h?
function obstacleKills(o, h) {
  if (o.kind === "lava") return same(o, h) && lavaState(o) === "active";
  return same(o, h);
}

function inBossArea(p) {
  return bosses.some((b) => p.x >= b.x - box && p.x <= b.x + b.width && p.y >= b.y - box && p.y <= b.y + b.height);
}

function isFreeCell(p) {
  return (
    !snake.some((s) => same(s, p)) &&
    !cellBlocked(p) &&
    !same(food, p) &&
    !same(coin, p) &&
    !same(powerup, p) &&
    !inBossArea(p)
  );
}

function spawnFood() {
  let p;
  let tries = 0;
  do {
    p = randPos();
    tries++;
  } while (tries < 500 && !isFreeCell(p));
  food = p;
  foodBornAt = performance.now();
}

function spawnCoin() {
  let p;
  let tries = 0;
  do {
    p = randPos();
    tries++;
  } while (tries < 500 && !isFreeCell(p));
  coin = p;
}

function makeFireball(usable) {
  for (let t = 0; t < 250; t++) {
    const axis = Math.random() < 0.5 ? "x" : "y";
    const len = 4 + Math.floor(Math.random() * 5); // 4 a 8 celdas
    const span = axis === "x" ? cols : rows;
    const start = Math.floor(Math.random() * (span - len + 1));
    const fixed = Math.floor(Math.random() * (axis === "x" ? rows : cols));
    const path = [];
    for (let i = 0; i < len; i++) {
      path.push(axis === "x" ? { x: (start + i) * box, y: fixed * box } : { x: fixed * box, y: (start + i) * box });
    }
    if (path.every(usable)) {
      const idx = Math.floor(Math.random() * len);
      return {
        kind: "fireball",
        x: path[idx].x,
        y: path[idx].y,
        fx: path[idx].x,
        fy: path[idx].y,
        path,
        idx,
        dir: Math.random() < 0.5 ? 1 : -1,
        timer: 0,
      };
    }
  }
  return null;
}

function generateObstacles() {
  obstacles = [];
  if (level < 2) return;

  const head = snake[0];
  const usable = (c) =>
    (Math.abs(c.x - head.x) + Math.abs(c.y - head.y)) / box > OBSTACLE_SAFE_CELLS &&
    !snake.some((s) => same(s, c)) &&
    !cellBlocked(c) &&
    !same(food, c) &&
    !same(coin, c) &&
    !same(powerup, c);

  const place = (count, make) => {
    let tries = 0;
    let placed = 0;
    while (placed < count && tries < 400) {
      tries++;
      const o = make();
      if (o) {
        obstacles.push(o);
        placed++;
      }
    }
  };

  // Estalactitas fijas
  let rocks = 3;
  if (level >= 5) rocks = 4;
  if (level >= 8) rocks = 5;
  place(rocks, () => {
    const p = randPos();
    return usable(p) ? { kind: "rock", x: p.x, y: p.y } : null;
  });

  // Lava intermitente (desde el nivel 3)
  const ice = biome === "ice";
  const lava = ice ? 0 : level < 3 ? 0 : level < 5 ? 1 : level < 8 ? 2 : 3;
  place(lava, () => {
    const p = randPos();
    return usable(p) ? { kind: "lava", x: p.x, y: p.y, offset: Math.random() * LAVA_PERIOD_MS } : null;
  });

  // Bolas de fuego patrulleras (desde el nivel 4). En la cripta son espíritus helados.
  const fireballs = ice ? (level < 8 ? 1 : level < 12 ? 2 : 3) : level < 4 ? 0 : level < 8 ? 1 : 2;
  place(fireballs, () => makeFireball(usable));
}

function updateObstacles(sdt) {
  if (obstacles.length === 0) return;
  const ghost = isActive("ghost");
  const head = snake[0];

  for (const o of obstacles) {
    if (o.kind === "fireball") {
      o.timer += sdt;
      while (o.timer >= FIREBALL_STEP_MS) {
        o.timer -= FIREBALL_STEP_MS;
        o.fx = o.x;
        o.fy = o.y;
        o.idx += o.dir;
        if (o.idx < 0 || o.idx >= o.path.length) {
          o.dir *= -1;
          o.idx += 2 * o.dir;
        }
        o.x = o.path[o.idx].x;
        o.y = o.path[o.idx].y;
      }
    }
    // Choques pasivos: la lava se activa o la bola de fuego llega a la cabeza
    if (!ghost && o.kind !== "rock" && obstacleKills(o, head)) {
      if (takeHit()) return;
    }
  }
}

/* ================== ESCUDO ================== */
// Devuelve true si el golpe es mortal. Con escudo lo absorbe y da invulnerabilidad breve.
function takeHit() {
  if (gameOver) return true;
  if (invulnUntil > gameTime) return false;
  if (shields > 0) {
    shields--;
    invulnUntil = gameTime + SHIELD_INVULN_MS;
    const h = snake[0];
    burst(h.x + box / 2, h.y + box / 2, "#8fdcff", 26, 160, 600, 3.5);
    floatText(shields > 0 ? `¡ESCUDO! (${shields})` : "¡ESCUDO!", h.x + box / 2, h.y - 8, "#8fdcff", 16);
    addShake(5, 260);
    vibrate([30, 30, 50]);
    play(hitSound);
    return false;
  }
  triggerGameOver();
  return true;
}

function wrapCell(h) {
  if (h.x < 0) h.x = baseSize - box;
  else if (h.x >= baseSize) h.x = 0;
  if (h.y < 0) h.y = baseSize - box;
  else if (h.y >= baseSize) h.y = 0;
}

/* ================== BIOMAS: CRIPTA HELADA ================== */
function enterBiome(next) {
  biome = next;
  icefalls = [];
  icefallTimer = 0;
  pendingDir = null;
  initSnow();
  biomeFlash = 1;
  floatText(BIOME_NAMES[next], baseSize / 2, baseSize / 2 - 44, BIOME_COLORS[next], 24);
  setMusic(gameTrack());
  updateMusicRate();
}

function initSnow() {
  snow = [];
  if (biome !== "ice") return;
  for (let i = 0; i < 34; i++) {
    snow.push({ x: Math.random() * baseSize, y: Math.random() * baseSize, r: 0.8 + Math.random() * 1.6, v: 14 + Math.random() * 22, ph: Math.random() * TAU, c: Math.floor(Math.random() * 6) });
  }
}

function icefallLethal(f) {
  return f.t >= ICEFALL_WARN_MS && f.t < ICEFALL_WARN_MS + ICEFALL_LINGER_MS;
}
const icefallKills = (h) => icefalls.some((f) => icefallLethal(f) && same(f, h));

function icefallInterval() {
  return Math.max(1800, 3800 - Math.max(0, level - 6) * 160);
}

function spawnIcefall() {
  const head = snake[0];
  const vec = { UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0] }[direction] || [0, 0];
  for (let t = 0; t < 60; t++) {
    let p;
    if (Math.random() < 0.4) {
      // Apunta por delante de la cabeza para presionar al jugador
      const k = 4 + Math.floor(Math.random() * 4);
      p = { x: head.x + vec[0] * k * box, y: head.y + vec[1] * k * box };
    } else {
      p = randPos();
    }
    if (p.x < 0 || p.y < 0 || p.x >= baseSize || p.y >= baseSize) continue;
    if ((Math.abs(p.x - head.x) + Math.abs(p.y - head.y)) / box < 3) continue;
    if (same(p, food) || same(p, coin) || same(p, powerup) || cellBlocked(p)) continue;
    if (icefalls.some((f) => same(f, p))) continue;
    icefalls.push({ x: p.x, y: p.y, t: 0, hit: false });
    return;
  }
}

function updateIcefalls(sdt) {
  if (biome !== "ice") {
    if (icefalls.length) icefalls = [];
    return;
  }
  const ghost = isActive("ghost");
  for (const f of icefalls) {
    f.t += sdt;
    if (!f.hit && f.t >= ICEFALL_WARN_MS) {
      f.hit = true;
      play(iceCrackSound);
      burst(f.x + box / 2, f.y + box / 2, "#bfefff", 18, 140, 550, 3);
      addShake(3, 180);
    }
    if (!ghost && icefallLethal(f) && same(f, snake[0])) {
      if (takeHit()) return;
    }
  }
  icefalls = icefalls.filter((f) => f.t < ICEFALL_WARN_MS + ICEFALL_LINGER_MS);

  if (bosses.length === 0) {
    icefallTimer += sdt;
    if (icefallTimer >= icefallInterval() && icefalls.length < ICEFALL_MAX) {
      icefallTimer = 0;
      spawnIcefall();
    }
  }
}

function updateAmbient(dt) {
  if (biomeFlash > 0) biomeFlash = Math.max(0, biomeFlash - dt / 700);
  if (biome !== "ice" || reduceMotion) return;
  for (const f of snow) {
    f.y += (f.v * dt) / 1000;
    f.x += Math.sin(f.ph + performance.now() / 1300) * 8 * (dt / 1000);
    if (f.y > baseSize + 4) {
      f.y = -4;
      f.x = Math.random() * baseSize;
    }
  }
}

function drawSnow() {
  if (biome !== "ice" || reduceMotion || snow.length === 0) return;
  ctx.save();
  ctx.fillStyle = "#ffffff";
  for (const f of snow) {
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(f.ph + f.y / 40) ** 2;
    if (snowImg.ok) {
      const s = f.r * 6;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.ph + f.y / 60);
      ctx.drawImage(snowImg.img, (f.c % 3) * 64, Math.floor(f.c / 3) * 64, 64, 64, -s / 2, -s / 2, s, s);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawIcefalls() {
  if (icefalls.length === 0) return;
  const now = performance.now();
  for (const f of icefalls) {
    ctx.save();
    const cx = f.x + box / 2;
    const cy = f.y + box / 2;
    const w = box * 3.2;
    if (f.t < ICEFALL_WARN_MS) {
      // Aviso en el suelo: círculo que se cierra y parpadea
      const p = f.t / ICEFALL_WARN_MS;
      const pulse = 0.5 + 0.5 * Math.sin(now / (160 - 100 * p));
      ctx.strokeStyle = `rgba(160, 225, 255, ${0.35 + 0.45 * pulse})`;
      ctx.fillStyle = `rgba(120, 200, 255, ${0.10 + 0.25 * p})`;
      ctx.lineWidth = 2;
      const r = box * (1.3 - 0.45 * p);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy - 5);
      ctx.lineTo(cx + 5, cy + 5);
      ctx.moveTo(cx + 5, cy - 5);
      ctx.lineTo(cx - 5, cy + 5);
      ctx.stroke();

      // En los últimos 450 ms el carámbano cae desde arriba
      const fallStart = ICEFALL_WARN_MS - 450;
      if (f.t > fallStart && icicleImg.ok) {
        const q = (f.t - fallStart) / 450;
        ctx.globalAlpha = Math.min(1, q * 1.6);
        ctx.shadowColor = "#7fd0ff";
        setGlow(14);
        ctx.drawImage(icicleImg.img, cx - w / 2, cy - w * 0.35 - (1 - q * q) * 150, w, w);
      }
    } else {
      // Clavado en el suelo (mortal) y desvaneciéndose
      const q = (f.t - ICEFALL_WARN_MS) / ICEFALL_LINGER_MS;
      ctx.globalAlpha = 1 - q * 0.6;
      ctx.shadowColor = "#7fd0ff";
      setGlow(18);
      if (icicleImg.ok) ctx.drawImage(icicleImg.img, cx - w / 2, cy - w * 0.35, w, w);
      else {
        ctx.fillStyle = "#bfefff";
        ctx.fillRect(f.x, f.y, box, box);
      }
    }
    ctx.restore();
  }
}

function drawShieldAura() {
  if (shields <= 0 && invulnUntil <= gameTime) return;
  const h = segPos(0);
  const cx = h.x + box / 2;
  const cy = h.y + box / 2;
  const t = performance.now();
  ctx.save();
  ctx.strokeStyle = "#8fdcff";
  ctx.lineWidth = 2;
  ctx.shadowColor = "#8fdcff";
  setGlow(12);
  ctx.globalAlpha = 0.45 + 0.3 * Math.sin(t / 150);
  ctx.beginPath();
  ctx.arc(cx, cy, box * 1.25, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

/* ================== POWER-UPS ================== */
function spawnPowerup() {
  const types = Object.keys(POWERUP_DURATION);
  const type = types[Math.floor(Math.random() * types.length)];
  let p;
  let tries = 0;
  const head = snake[0];
  // Nunca aparece pegado a la cabeza (se recogería al instante sin que el jugador lo note)
  do {
    p = randPos();
    tries++;
  } while (tries < 400 && (!isFreeCell(p) || (Math.abs(p.x - head.x) + Math.abs(p.y - head.y)) / box < 4));
  if (tries >= 400) return;
  powerup = { type, x: p.x, y: p.y, born: gameTime, expire: gameTime + POWERUP_LIFETIME_MS };
  foodsSincePowerup = 0;
  burst(p.x + box / 2, p.y + box / 2, POWERUP_INFO[type].color, 10, 70, 500, 2.5);
}

function activatePowerup(p) {
  const info = POWERUP_INFO[p.type];
  effects[p.type] = gameTime + powerDuration(p.type);
  powerup = null;
  play(powerupSound);
  burst(p.x + box / 2, p.y + box / 2, info.color, 26, 150, 700, 3.5);
  floatText(info.label, p.x + box / 2, p.y - 6, info.color, 15);
  vibrate([15, 30, 15]);
  syncSlowAudio();
}

// El imán acerca al alma y a la comida una celda cada MAGNET_STEP_MS
function pullTowardHead(item) {
  if (!item) return;
  const head = snake[0];
  const dx = head.x - item.x;
  const dy = head.y - item.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > MAGNET_RADIUS_CELLS * box) return;

  const stepX = [Math.sign(dx) * box, 0];
  const stepY = [0, Math.sign(dy) * box];
  const options = Math.abs(dx) >= Math.abs(dy) ? [stepX, stepY] : [stepY, stepX];
  for (const [mx, my] of options) {
    if (!mx && !my) continue;
    const p = { x: item.x + mx, y: item.y + my };
    if (
      !snake.some((s) => same(s, p)) &&
      !cellBlocked(p) &&
      !(item !== food && same(food, p)) &&
      !(item !== coin && same(coin, p))
    ) {
      item.x = p.x;
      item.y = p.y;
      return;
    }
  }
}

function updateMagnet(sdt) {
  if (!isActive("magnet")) {
    magnetTimer = 0;
    return;
  }
  magnetTimer += sdt;
  while (magnetTimer >= MAGNET_STEP_MS) {
    magnetTimer -= MAGNET_STEP_MS;
    pullTowardHead(coin);
    pullTowardHead(food);
  }
}

/* ================== EFECTOS VISUALES ================== */
function burst(x, y, color, n, speedPx = 90, life = 500, size = 3) {
  const count = reduceMotion ? Math.ceil(n / 3) : n;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const s = speedPx * (0.4 + Math.random() * 0.8);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life,
      maxLife: life,
      color,
      size: size * (0.6 + Math.random() * 0.8),
    });
  }
  if (particles.length > 400) particles.splice(0, particles.length - 400);
}

function floatText(text, x, y, color = "#fff", size = 14) {
  floaters.push({
    text,
    x: clamp(x, 40, baseSize - 40),
    y: Math.max(24, y),
    color,
    size,
    life: 900,
    maxLife: 900,
  });
}

function addShake(mag, dur) {
  if (reduceMotion) return;
  if (shake.time > 0 && shake.mag * (shake.time / shake.dur) > mag) return;
  shake.time = dur;
  shake.dur = dur;
  shake.mag = mag;
}

function updateFX(dt) {
  const drag = Math.pow(0.96, dt / 16);
  particles = particles.filter((p) => {
    p.life -= dt;
    p.x += (p.vx * dt) / 1000;
    p.y += (p.vy * dt) / 1000;
    p.vx *= drag;
    p.vy *= drag;
    return p.life > 0;
  });
  floaters = floaters.filter((f) => {
    f.life -= dt;
    f.y -= (28 * dt) / 1000;
    return f.life > 0;
  });
  if (shake.time > 0) {
    shake.time = Math.max(0, shake.time - dt);
    const m = shake.mag * (shake.time / shake.dur);
    shake.ox = (Math.random() * 2 - 1) * m;
    shake.oy = (Math.random() * 2 - 1) * m;
  } else {
    shake.ox = shake.oy = 0;
  }
}

function updateHeadAngle(dt) {
  if (!direction) return;
  const target = { UP: -Math.PI / 2, DOWN: Math.PI / 2, LEFT: Math.PI, RIGHT: 0 }[direction];
  let diff = ((target - headAngle + Math.PI * 3) % TAU) - Math.PI;
  if (Math.abs(diff) < 0.002) {
    headAngle = target;
    return;
  }
  headAngle += diff * (1 - Math.exp(-dt / 50));
}

/* ================== BOSSES ================== */
let bosses = [];
let bossProjectiles = [];

function createBoss(lvl) {
  bosses = [];

  // Cada nivel por encima del 5 acorta los intervalos de ataque un 4 % (hasta un 35 % menos)
  const bossScale = Math.max(0.65, 1 - 0.04 * Math.max(0, lvl - 5));

  // 1 boss al principio; 2 a partir de BOSS_DOUBLE_FROM_LEVEL
  const count = lvl >= BOSS_DOUBLE_FROM_LEVEL ? 2 : 1;

  let bossTypes = [];
  if (count === 1) {
    bossTypes = [Math.random() < 0.5 ? "soul" : "skull"];
  } else {
    const rand = Math.random();
    if (rand < 0.33) bossTypes = ["skull", "skull"];
    else if (rand < 0.66) bossTypes = ["soul", "soul"];
    else bossTypes = ["skull", "soul"];
  }

  for (let i = 0; i < count; i++) {
    const type = bossTypes[i];
    let newBoss;
    if (type === "soul") {
      // Boss Alma - teletransporte y escudo
      newBoss = {
        type: "soul",
        x: count === 1 ? baseSize / 2 - 40 : i === 0 ? baseSize / 4 - 40 : (baseSize * 3) / 4 - 40,
        y: 30,
        width: 80,
        height: 80,
        health: 18,
        maxHealth: 18,
        speed: 2 * BOSS_SPEED_MULT,
        direction: 1,
        shootTimer: Math.floor(Math.random() * 40),
        shootInterval: Math.round(40 * bossScale),
        movePattern: "horizontal",
        projectileType: "energy",
        ability: "teleport_shield",
        abilityTimer: 0,
        abilityInterval: Math.round(150 * bossScale),
        abilityActive: false,
        abilityDuration: 0,
      };
    } else {
      // Boss Calavera - lluvia de estalactitas
      newBoss = {
        type: "skull",
        x: count === 1 ? baseSize / 2 - 30 : i === 0 ? baseSize / 4 - 30 : (baseSize * 3) / 4 - 30,
        y: 30,
        width: 60,
        height: 60,
        health: 22,
        maxHealth: 22,
        speed: 1.5 * BOSS_SPEED_MULT,
        direction: 1,
        shootTimer: Math.floor(Math.random() * 40),
        shootInterval: Math.round(46 * bossScale),
        movePattern: "horizontal",
        projectileType: "stalactite",
        ability: "stalactite_rain",
        abilityTimer: 0,
        abilityInterval: Math.round(170 * bossScale),
        abilityActive: false,
        abilityDuration: 0,
      };
    }
    bosses.push(newBoss);
  }

  bossProjectiles = [];
  poisonedBosses = [];
  burningBosses = [];
  obstacles = []; // sin obstáculos durante la pelea

  setMusic("boss");
  addShake(3, 250);
}

// Elimina bosses sin vida (por comida, veneno, quemadura o rayo) y termina la pelea si era el último.
function checkBossDeaths() {
  if (bosses.length === 0) return;
  const dead = bosses.filter((b) => b.health <= 0);
  if (dead.length === 0) return;

  dead.forEach((b) => {
    burst(b.x + b.width / 2, b.y + b.height / 2, b.type === "soul" ? "#00ffff" : "#ff5a2a", 44, 170, 900, 4);
  });
  addShake(10, 500);
  vibrate([40, 30, 40, 30, 90]);

  bosses = bosses.filter((b) => b.health > 0);
  if (bosses.length === 0) endBossFight();
}

function endBossFight() {
  bossProjectiles = [];
  poisonedBosses = [];
  burningBosses = [];
  lightningEffect = null;

  // Reducir la serpiente a la mitad (mínimo 1 segmento)
  const halfLength = Math.max(1, Math.floor(snake.length / 2));
  snake = snake.slice(0, halfLength);

  coins += 50;
  saveProgress();
  floatText("+50 ALMAS", baseSize / 2, 150, "#00ffff", 20);

  setMusic(gameTrack());
  updateMusicRate();
}

// dt = milisegundos de mundo (ya escalados por la cámara lenta)
// Anillo de estalactitas de la Calavera (offset = giro del anillo en radianes)
function fireRainRing(boss, offset) {
  for (let i = 0; i < BOSS_RAIN_COUNT; i++) {
    const angle = (i / BOSS_RAIN_COUNT) * TAU + offset;
    const sp = 6 * BOSS_SHOT_SPEED_MULT;
    bossProjectiles.push({
      x: boss.x + boss.width / 2,
      y: boss.y + boss.height / 2,
      vx: Math.cos(angle) * sp,
      vy: Math.sin(angle) * sp,
      size: 12,
      type: "stalactite",
      bossType: boss.type,
      rotation: 0,
    });
  }
}

function updateBoss(dt) {
  if (bosses.length === 0) return;
  const k = dt / BASE_TICK_MS; // "ticks equivalentes" a la velocidad original

  // Daño de veneno
  poisonedBosses = poisonedBosses.filter((p) => {
    if (gameTime > p.endTime || !bosses.includes(p.boss)) return false;
    p.timer += dt;
    while (p.timer >= POISON_TICK_MS) {
      p.timer -= POISON_TICK_MS;
      p.boss.health -= 1;
    }
    return true;
  });

  // Daño de quemadura
  burningBosses = burningBosses.filter((b) => {
    if (gameTime > b.endTime || !bosses.includes(b.boss)) return false;
    b.timer += dt;
    while (b.timer >= BURN_TICK_MS) {
      b.timer -= BURN_TICK_MS;
      b.boss.health -= 1;
    }
    return true;
  });

  checkBossDeaths();
  if (bosses.length === 0) return;

  bosses.forEach((boss) => {
    // Movimiento horizontal con rebote
    boss.x += boss.speed * boss.direction * k;
    if (boss.x <= 0) {
      boss.x = 0;
      boss.direction = 1;
    } else if (boss.x + boss.width >= baseSize) {
      boss.x = baseSize - boss.width;
      boss.direction = -1;
    }

    // Habilidades de los bosses
    boss.abilityTimer += k;
    if (boss.abilityTimer >= boss.abilityInterval && !boss.abilityActive) {
      boss.abilityTimer = 0;
      boss.abilityActive = true;

      if (boss.ability === "teleport_shield") {
        boss.abilityDuration = 90;
        burst(boss.x + boss.width / 2, boss.y + boss.height / 2, "#00ffff", 16, 100, 400, 3);
        boss.x = Math.random() * (baseSize - boss.width);
        boss.y = 30 + Math.random() * 50;
        burst(boss.x + boss.width / 2, boss.y + boss.height / 2, "#00ffff", 16, 100, 400, 3);
        // Al aparecer lanza un anillo de energía
        const ringN = boss.enraged ? 10 : 8;
        for (let i = 0; i < ringN; i++) {
          const a = (i / ringN) * TAU + Math.random() * 0.3;
          bossProjectiles.push({
            x: boss.x + boss.width / 2,
            y: boss.y + boss.height / 2,
            vx: Math.cos(a) * 6 * BOSS_SHOT_SPEED_MULT,
            vy: Math.sin(a) * 6 * BOSS_SHOT_SPEED_MULT,
            size: 10,
            type: "energy",
            bossType: boss.type,
          });
        }
      } else if (boss.ability === "stalactite_rain") {
        boss.abilityDuration = 120;
        boss.secondRing = false;
        addShake(3, 200);
        fireRainRing(boss, 0);
      }
    }

    if (boss.abilityActive) {
      boss.abilityDuration -= k;
      // Segundo anillo desfasado a mitad de la lluvia
      if (boss.ability === "stalactite_rain" && !boss.secondRing && boss.abilityDuration <= 70) {
        boss.secondRing = true;
        addShake(3, 160);
        fireRainRing(boss, Math.PI / BOSS_RAIN_COUNT);
      }
      if (boss.abilityDuration <= 0) boss.abilityActive = false;
    }

    // Enfurecido: por debajo de la mitad de la vida
    if (!boss.enraged && boss.health <= boss.maxHealth * BOSS_ENRAGE_HEALTH) {
      boss.enraged = true;
      floatText("¡ENFURECIDO!", boss.x + boss.width / 2, boss.y + boss.height + 14, "#ff4d4d", 18);
      burst(boss.x + boss.width / 2, boss.y + boss.height / 2, "#ff3b1f", 24, 130, 600, 3.5);
      addShake(5, 300);
    }

    // Disparo normal (no durante la lluvia de estalactitas)
    boss.shootTimer += k;
    const shootEvery = boss.shootInterval * (boss.enraged ? 0.75 : 1);
    if (boss.shootTimer >= shootEvery && !(boss.ability === "stalactite_rain" && boss.abilityActive)) {
      boss.shootTimer = 0;

      const head = snake[0];
      const angle = Math.atan2(head.y - (boss.y + boss.height / 2), head.x - (boss.x + boss.width / 2));
      const energy = boss.projectileType === "energy";
      const baseSpeed = (energy ? 8 : 7 * 0.8) * BOSS_SHOT_SPEED_MULT * (boss.enraged ? 1.12 : 1);
      // Abanico: el Alma dispara 3 (5 enfurecida o desde el nivel 10); la Calavera 1 (3 enfurecida o desde el nivel 10)
      const late = boss.enraged || level >= BOSS_DOUBLE_FROM_LEVEL;
      const fan = energy ? (late ? 5 : 3) : late ? 3 : 1;

      for (let n = 0; n < fan; n++) {
        const a = angle + (n - (fan - 1) / 2) * BOSS_FAN_SPREAD;
        bossProjectiles.push({
          x: boss.x + boss.width / 2,
          y: boss.y + boss.height,
          vx: Math.cos(a) * baseSpeed,
          vy: Math.sin(a) * baseSpeed,
          size: energy ? 10 : 12,
          type: energy ? "energy" : "stalactite",
          bossType: boss.type,
          rotation: 0,
        });
      }
    }
  });

  // Escudo dorado: ralentiza los proyectiles
  const skin = skins[skinIndex];
  const slowFactor = abilityActive && skin.ability === "golden_shield" ? 0.25 : 1.0;

  bossProjectiles = bossProjectiles.filter((p) => {
    p.x += p.vx * slowFactor * k;
    p.y += p.vy * slowFactor * k;
    if (p.type === "stalactite") p.rotation = (p.rotation || 0) + 0.1 * k;
    return !(p.x < 0 || p.x > baseSize || p.y < 0 || p.y > baseSize);
  });
}

function checkBossCollision(head) {
  if (bosses.length === 0) return false;

  // Escudo dorado: inmune a todo
  const skin = skins[skinIndex];
  if (abilityActive && skin.ability === "golden_shield") return false;

  // Solo cuenta la colisión con la cabeza
  for (const p of bossProjectiles) {
    const dist = Math.hypot(head.x + box / 2 - p.x, head.y + box / 2 - p.y);
    if (dist < box / 2 + p.size / 2) return true;
  }
  return false;
}

// El alma con escudo activo no recibe daño del rayo
function canDamageBoss(boss) {
  return !(boss.ability === "teleport_shield" && boss.abilityActive);
}

/* ================== HABILIDADES ================== */
function useAbility() {
  const skin = skins[skinIndex];

  if (energy < skin.energyCost || skin.ability === "none" || abilityActive) return;
  if (bosses.length === 0) return; // solo hay habilidades durante peleas de boss

  energy -= skin.energyCost;

  switch (skin.ability) {
    case "lightning": {
      const target = bosses[Math.floor(Math.random() * bosses.length)];
      const blocked = !canDamageBoss(target);
      lightningEffect = {
        x: snake[0].x + box / 2,
        y: snake[0].y + box / 2,
        targetX: target.x + target.width / 2,
        targetY: target.y + target.height / 2,
        endTime: gameTime + 500,
        blocked,
      };
      addShake(3.5, 160);
      vibrate(25);
      if (!blocked) {
        burst(lightningEffect.targetX, lightningEffect.targetY, "#00ffff", 18, 130, 500, 3);
        target.health -= 3;
        checkBossDeaths();
      }
      break;
    }

    case "poison": {
      const target = bosses[Math.floor(Math.random() * bosses.length)];
      if (!poisonedBosses.some((p) => p.boss === target)) {
        poisonedBosses.push({ boss: target, endTime: gameTime + skin.duration, timer: 0 });
      }
      vibrate(20);
      break;
    }

    case "golden_shield":
      abilityActive = true;
      abilityEndTime = gameTime + skin.duration;
      vibrate(20);
      break;

    case "infernal_burst":
      abilityActive = true;
      abilityEndTime = gameTime + skin.duration;
      addShake(5, 300);
      vibrate([30, 20, 60]);
      burst(snake[0].x + box / 2, snake[0].y + box / 2, "#ff5a1a", 40, 190, 700, 4);

      bosses.forEach((boss) => {
        if (!burningBosses.some((b) => b.boss === boss)) {
          burningBosses.push({ boss, endTime: gameTime + skin.duration, timer: 0 });
        }
      });

      // Destruir proyectiles cercanos (radio de explosión)
      bossProjectiles = bossProjectiles.filter((p) => {
        const head = snake[0];
        return Math.hypot(head.x + box / 2 - p.x, head.y + box / 2 - p.y) > 250;
      });
      break;
  }
}

function rechargeEnergy(amount) {
  energy = Math.min(maxEnergy, energy + amount * rechargeMult());
}

function hitBoss() {
  if (bosses.length === 0) return;

  // Dañar al primer boss vivo (uno por comida)
  const target = bosses.find((b) => b.health > 0);
  if (target) {
    target.health--;
    burst(target.x + target.width / 2, target.y + target.height / 2, target.type === "soul" ? "#00ffff" : "#ff5a2a", 8, 110, 350, 3);
    addShake(2.5, 120);
  }

  checkBossDeaths();
}

/* ================== RESET ================== */
function resetGame() {
  lastLevelGenerated = 1;
  snake = [{ x: Math.floor(cols / 2) * box, y: Math.floor(rows / 2) * box }];
  prevSnake = snake.map((s) => ({ x: s.x, y: s.y }));
  stepAlpha = 1;
  direction = "RIGHT";
  headAngle = 0;
  inputQueue = [];
  score = 0;
  level = 1;
  speed = 120;
  accumulator = 0;
  worldTime = 0;
  coin = null;
  powerup = null;
  foodsSincePowerup = 0;
  effects.magnet = effects.slow = effects.ghost = 0;
  magnetTimer = 0;
  slowWas = false;
  combo = 0;
  comboTimer = 0;
  particles = [];
  floaters = [];
  shake.time = 0;
  shake.ox = shake.oy = 0;
  bosses = [];
  bossProjectiles = [];
  obstacles = [];
  icefalls = [];
  icefallTimer = 0;
  pendingDir = null;
  biomeFlash = 0;
  invulnUntil = 0;
  shields = upgrades.shield;
  energy = 100;
  abilityActive = false;
  abilityEndTime = 0;
  poisonedBosses = [];
  burningBosses = [];
  lightningEffect = null;
  paused = false;
  gameOver = false;
  newRecord = false;
  scoreEl.textContent = score;
  levelEl.textContent = level;
  biome = biomeFor(1);
  initSnow();
  spawnFood();
  generateObstacles();
  updateMusicRate();
}

/* ================== UI HTML (solo se toca el DOM si algo cambió) ================== */
const abilityInfo = document.getElementById("ability-info");
const abilityNameEl = document.getElementById("ability-name");
const energyFill = document.getElementById("energy-fill");
const energyText = document.getElementById("energy-text");
const abilityBtn = document.getElementById("ability-btn");
let lastUISig = "";
let lastBtnSig = "";

function updateHTMLUI() {
  const skin = skins[skinIndex];
  let sig;
  let pct = 0;
  let state = "";
  let text = "";

  if (skin.ability === "none") {
    sig = "none";
  } else {
    pct = Math.floor((energy / maxEnergy) * 100);
    state = abilityActive ? "active" : pct <= 30 ? "low" : pct <= 60 ? "medium" : "";
    text = abilityActive
      ? `Activa: ${Math.max(0, Math.ceil((abilityEndTime - gameTime) / 1000))}s`
      : `⚡${Math.floor(energy)}/${skin.energyCost}`;
    sig = [skinIndex, pct, state, text].join("|");
  }
  if (sig === lastUISig) return;
  lastUISig = sig;

  if (skin.ability === "none") {
    abilityInfo.classList.add("hidden");
    return;
  }
  abilityInfo.classList.remove("hidden");
  abilityNameEl.textContent = skin.abilityName.toUpperCase();
  energyFill.style.width = pct + "%";
  energyFill.classList.remove("active", "medium", "low");
  if (state) energyFill.classList.add(state);
  energyText.textContent = text;
}

function updateAbilityButton() {
  const skin = skins[skinIndex];
  const disabled =
    screen !== "game" ||
    gameOver ||
    paused ||
    skin.ability === "none" ||
    energy < skin.energyCost ||
    bosses.length === 0;
  const icon = abilityActive ? "🔥" : "⚡";
  const sig = disabled + icon;
  if (sig === lastBtnSig) return;
  lastBtnSig = sig;
  abilityBtn.classList.toggle("disabled", disabled);
  abilityBtn.textContent = icon;
}

/* ================== BOTONES (zonas clicables compartidas) ================== */
const MENU_BTNS = { play: [190, 235], shop: [245, 290], upgrades: [300, 345] };
const upgradeRowY = (i) => 70 + i * 60;
const PAUSE_BTNS = { resume: [180, 218], restart: [233, 270], menu: [285, 323] };
const OVER_BTNS = { restart: [225, 270], menu: [285, 330] };
const shopRowY = (i) => 105 + i * 60;
const inRange = (y, [a, b]) => y > a && y < b;

/* ================== BOTÓN PAUSE HTML ================== */
const pauseBtn = document.getElementById("pause-btn");
pauseBtn.addEventListener("click", () => {
  if (screen === "game" && !gameOver && !pauseLock) {
    paused = !paused;
    pauseLock = true;
    setTimeout(() => (pauseLock = false), 200);
  }
});

/* ================== TECLADO ================== */
const KEY_DIRS = {
  ArrowUp: "UP",
  ArrowDown: "DOWN",
  ArrowLeft: "LEFT",
  ArrowRight: "RIGHT",
  w: "UP",
  s: "DOWN",
  a: "LEFT",
  d: "RIGHT",
};

document.addEventListener("keydown", (e) => {
  // ESC: pausa/reanuda la partida; en tienda y mejoras vuelve al menú
  if (e.key === "Escape") {
    if (screen === "game") {
      if (!gameOver) paused = !paused;
    } else if (screen === "shop" || screen === "upgrades") {
      screen = "menu";
    }
    return;
  }

  if (screen !== "game") return;

  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (key === "p") {
    if (!gameOver) paused = !paused;
    return;
  }

  if (key === " " || key === "Spacebar") {
    e.preventDefault();
    if (!paused && !gameOver) useAbility();
    return;
  }

  const dir = KEY_DIRS[key];
  if (dir) {
    e.preventDefault();
    queueDirection(dir);
  }
});

function queueDirection(dir) {
  if (screen !== "game" || paused || gameOver) return;
  const last = inputQueue.length ? inputQueue[inputQueue.length - 1] : pendingDir || direction;
  if (dir === last || dir === OPPOSITE[last]) return;
  if (inputQueue.length < 2) inputQueue.push(dir);
}

/* ================== INPUT CANVAS (POINTER + SWIPE) ================== */
let swipeStart = null;
const SWIPE_MIN_PX = 24;

canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();

  const rect = canvas.getBoundingClientRect();
  const scaleX = baseSize / rect.width;
  const scaleY = baseSize / rect.height;
  handleInput((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);

  if (screen === "game" && !paused && !gameOver) {
    swipeStart = { x: e.clientX, y: e.clientY };
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!swipeStart || screen !== "game" || paused || gameOver) return;
  const dx = e.clientX - swipeStart.x;
  const dy = e.clientY - swipeStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN_PX) return;

  queueDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "RIGHT" : "LEFT") : dy > 0 ? "DOWN" : "UP");
  swipeStart = { x: e.clientX, y: e.clientY };
});

const endSwipe = () => (swipeStart = null);
canvas.addEventListener("pointerup", endSwipe);
canvas.addEventListener("pointercancel", endSwipe);
canvas.addEventListener("pointerleave", endSwipe);

/* ================== INPUT UI ================== */
function startPlaying() {
  resetGame();
  screen = "game";
  setMusic(gameTrack());
}

function goToMenu() {
  screen = "menu";
  paused = false;
  setMusic("menu");
}

function buyUpgrade(i) {
  const u = UPGRADES[i];
  const lvl = upgrades[u.id];
  if (lvl >= u.max) return;
  const cost = u.costs[lvl];
  const now = performance.now();
  if (coins >= cost) {
    coins -= cost;
    upgrades[u.id] = lvl + 1;
    saveProgress();
    shopFlash = { i, ok: true, until: now + 380 };
    play(powerupSound);
  } else {
    shopFlash = { i, ok: false, until: now + 450 };
  }
}

function handleInput(x, y) {
  /* MENÚ PAUSA */
  if (screen === "game" && paused && !gameOver) {
    if (inRange(y, PAUSE_BTNS.resume)) {
      paused = false;
      return;
    }
    if (inRange(y, PAUSE_BTNS.restart)) {
      resetGame();
      setMusic(gameTrack());
      return;
    }
    if (inRange(y, PAUSE_BTNS.menu)) {
      goToMenu();
      return;
    }
  }

  /* MENÚ */
  if (screen === "menu") {
    if (inRange(y, MENU_BTNS.play)) startPlaying();
    else if (inRange(y, MENU_BTNS.shop)) screen = "shop";
    else if (inRange(y, MENU_BTNS.upgrades)) screen = "upgrades";
    return;
  }

  /* MEJORAS */
  if (screen === "upgrades") {
    UPGRADES.forEach((u, i) => {
      const uy = upgradeRowY(i);
      if (x > 30 && x < 420 && y > uy && y < uy + 52) buyUpgrade(i);
    });
    if (y > 390) screen = "menu";
    return;
  }

  /* SHOP */
  if (screen === "shop") {
    skins.forEach((s, i) => {
      const sy = shopRowY(i);
      if (x > 120 && x < 330 && y > sy && y < sy + 45) {
        if (!unlockedSkins[i] && coins >= s.price) {
          coins -= s.price;
          unlockedSkins[i] = true;
        }
        if (unlockedSkins[i]) skinIndex = i;
        saveProgress();
      }
    });
    if (y > 390) screen = "menu";
    return;
  }

  /* GAME OVER */
  if (gameOver) {
    if (inRange(y, OVER_BTNS.restart)) {
      resetGame();
      setMusic(gameTrack());
    } else if (inRange(y, OVER_BTNS.menu)) {
      goToMenu();
    }
  }
}

/* ================== DIBUJO ================== */
function drawBG(pad = 0) {
  const ice = screen === "game" && biome === "ice";
  const bg = ice ? bgIce : bgImage;
  if (bg.ok) {
    ctx.drawImage(bg.img, -pad, -pad, baseSize + pad * 2, baseSize + pad * 2);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, baseSize);
    g.addColorStop(0, ice ? "#021626" : "#220000");
    g.addColorStop(1, "#000");
    ctx.fillStyle = g;
    ctx.fillRect(-pad, -pad, baseSize + pad * 2, baseSize + pad * 2);
  }
}

function drawFood() {
  // Aparece con un "pop" y late suavemente
  const now = performance.now();
  const pop = Math.min(1, (now - foodBornAt) / 220);
  const ease = 1 - Math.pow(1 - pop, 3);
  const pulse = 1 + 0.07 * Math.sin(now / 160);
  const sc = reduceMotion ? 1 : ease * pulse;

  ctx.save();
  ctx.translate(food.x + box / 2, food.y + box / 2);
  ctx.scale(sc, sc);
  ctx.shadowColor = "#ff0000";
  setGlow(16);
  if (foodImg.ok) {
    const w = box * 1.9;
    ctx.drawImage(foodImg.img, -w / 2, -w / 2, w, w);
  } else {
    ctx.font = "20px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("💀", 0, 0);
  }
  ctx.restore();
}

function drawCoin() {
  if (!coin || !soul.ok) return;

  const w = box * COIN_SCALE;
  const bob = reduceMotion ? 0 : Math.sin(performance.now() / 260) * 1.5;

  ctx.save();
  ctx.shadowColor = "#00ffff";
  setGlow(20);
  ctx.drawImage(soul.img, coin.x - (w - box) / 2, coin.y - (w - box) / 2 + bob, w, w);
  ctx.restore();
}

function drawPowerup() {
  if (!powerup) return;
  const info = POWERUP_INFO[powerup.type];
  const left = powerup.expire - gameTime;
  if (left < 3000 && Math.floor(performance.now() / 120) % 2 === 0) return; // parpadea al final

  const now = performance.now();
  const pulse = 1 + 0.1 * Math.sin(now / 200);
  const w = box * 2.0 * (reduceMotion ? 1 : pulse);
  const cx = powerup.x + box / 2;
  const cy = powerup.y + box / 2;

  ctx.save();
  ctx.shadowColor = info.color;
  setGlow(22);
  const img = powerupImgs[powerup.type];
  if (img.ok) {
    ctx.drawImage(img.img, cx - w / 2, cy - w / 2, w, w);
  } else {
    ctx.fillStyle = info.color;
    ctx.beginPath();
    ctx.arc(cx, cy, w / 3, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawMagnetField() {
  if (!isActive("magnet")) return;
  const hp = segPos(0);
  const t = performance.now() / 1000;
  ctx.save();
  ctx.strokeStyle = "rgba(255, 77, 109, 0.35)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.lineDashOffset = -t * 20;
  ctx.beginPath();
  ctx.arc(hp.x + box / 2, hp.y + box / 2, MAGNET_RADIUS_CELLS * box, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

// Posición dibujada de un segmento: interpolada entre el paso anterior y el actual
function segPos(i) {
  const cur = snake[i];
  const from = prevSnake[i];
  if (!from) return cur;
  if (Math.abs(cur.x - from.x) > box * 1.5 || Math.abs(cur.y - from.y) > box * 1.5) return cur; // salto (fantasma)
  return { x: from.x + (cur.x - from.x) * stepAlpha, y: from.y + (cur.y - from.y) * stepAlpha };
}

function drawSnake() {
  const skin = skins[skinIndex];
  const ghost = isActive("ghost");

  const headScale = 2.5; // ancho de la cabeza en celdas (el alto sale de la proporción de la imagen)
  const bodyScale = 1.8;
  const spacing = 0.7;

  for (let i = snake.length - 1; i >= 0; i--) {
    const p = snake[i];
    const pos = segPos(i);

    ctx.save();
    ctx.shadowColor = "transparent";
    setGlow(0);

    if (abilityActive) {
      if (skin.ability === "golden_shield") {
        ctx.shadowColor = "#FFD700";
        setGlow(35);
        ctx.globalAlpha = 0.95;

        if (i === 0) {
          ctx.strokeStyle = "rgba(255, 215, 0, 0.6)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(pos.x + box / 2, pos.y + box / 2, box * 1.8, 0, TAU);
          ctx.stroke();
        }
      } else if (skin.ability === "infernal_burst") {
        ctx.shadowColor = "#ff4400";
        setGlow(40);

        if (i === 0) {
          ctx.fillStyle = "rgba(255, 68, 0, 0.4)";
          for (let j = 0; j < 6; j++) {
            const a = ((Date.now() / 100 + j) * Math.PI) / 3;
            const fx = pos.x + box / 2 + Math.cos(a) * box * 1.5;
            const fy = pos.y + box / 2 + Math.sin(a) * box * 1.5;
            ctx.beginPath();
            ctx.arc(fx, fy, 8, 0, TAU);
            ctx.fill();
          }
        }
      }
    } else if (skin.infernal) {
      ctx.shadowColor = skin.glow;
      setGlow(20);
    }

    if (ghost) {
      // Fantasma: translúcido con aura verde; parpadea en el último segundo
      const left = effects.ghost - gameTime;
      const blink = left < 1200 && Math.floor(performance.now() / 110) % 2 === 0;
      ctx.globalAlpha = blink ? 0.9 : 0.5;
      ctx.shadowColor = "#7CFFB2";
      setGlow(24);
    }

    let angle = 0;
    if (i === 0) {
      angle = headAngle;
    } else {
      const prev = snake[i - 1];
      if (p.x < prev.x) angle = Math.PI;
      if (p.x > prev.x) angle = 0;
      if (p.y < prev.y) angle = -Math.PI / 2;
      if (p.y > prev.y) angle = Math.PI / 2;
    }

    ctx.translate(pos.x + box / 2, pos.y + box / 2);
    ctx.rotate(angle);

    if (i === 0 && snakeHeads[skinIndex].ok) {
      const im = snakeHeads[skinIndex].img;
      const w = box * headScale;
      const h = (w * im.naturalHeight) / im.naturalWidth;
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
    } else if (i !== 0 && snakeBodies[skinIndex].ok) {
      const im = snakeBodies[skinIndex].img;
      const w = box * bodyScale;
      const h = (w * im.naturalHeight) / im.naturalWidth;
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
    } else {
      const size = box * (i === 0 ? headScale : bodyScale) * spacing;
      ctx.fillStyle = i === 0 ? skin.head : skin.body;
      ctx.fillRect(-size / 2, -size / 2, size, size);
    }

    ctx.restore();
  }
}

function drawObstacles() {
  const now = performance.now();

  obstacles.forEach((o) => {
    ctx.save();

    if (o.kind === "rock") {
      const iceB = biome === "ice";
      const rockImg = iceB ? iceRockImg : stalactite;
      // Halo de peligro bajo la roca: la roca es oscura y se pierde con el suelo, así que se resalta
      const cx = o.x + box / 2;
      const cy = o.y + box / 2;
      const pulse = reduceMotion ? 0 : 0.5 + 0.5 * Math.sin(now / 420 + o.x * 0.05);
      const halo = ctx.createRadialGradient(cx, cy, box * 0.2, cx, cy, box * 1.45);
      const hc = iceB ? "120, 210, 255" : "255, 120, 40";
      halo.addColorStop(0, `rgba(${hc}, ${(0.55 + 0.17 * pulse).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${hc}, 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, box * 1.45, 0, TAU);
      ctx.fill();

      ctx.shadowColor = iceB ? "#8fe0ff" : "#ff8a3d";
      setGlow(20);
      if (rockImg.ok) {
        const w = box * (iceB ? ICE_ROCK_SCALE : OBSTACLE_SCALE);
        ctx.drawImage(rockImg.img, o.x + (box - w) / 2, o.y + (box - w) / 2, w, w);
      } else {
        ctx.fillStyle = iceB ? "#7fc8f0" : "#cc1f1f";
        ctx.fillRect(o.x, o.y, box, box);
      }
    } else if (o.kind === "lava") {
      const st = lavaState(o);
      const w = box * LAVA_SCALE;
      const x = o.x + (box - w) / 2;
      const y = o.y + (box - w) / 2;

      if (lavaDormantImg.ok) ctx.drawImage(lavaDormantImg.img, x, y, w, w);
      else {
        ctx.fillStyle = "#3a1f1a";
        ctx.fillRect(o.x, o.y, box, box);
      }

      if (st !== "dormant") {
        // Aviso: parpadea; luego queda encendida
        ctx.globalAlpha = st === "warn" ? 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(now / 55)) : 1;
        ctx.shadowColor = "#ff7a18";
        setGlow(st === "active" ? 22 : 8);
        if (lavaActiveImg.ok) ctx.drawImage(lavaActiveImg.img, x, y, w, w);
        else {
          ctx.fillStyle = "#ff7a18";
          ctx.fillRect(o.x, o.y, box, box);
        }
      }
    } else if (o.kind === "fireball") {
      // Se desliza entre celdas y gira
      const a = clamp(o.timer / FIREBALL_STEP_MS, 0, 1);
      const cx = o.fx + (o.x - o.fx) * a + box / 2;
      const cy = o.fy + (o.y - o.fy) * a + box / 2;
      const iceB = biome === "ice";
      const w = box * (iceB ? FROSTWISP_SCALE : FIREBALL_SCALE);
      const ballImg = iceB ? frostwispImg : fireballImg;

      // Riel tenue para que se vea por dónde patrulla
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = iceB ? "#6fd0ff" : "#ff7a18";
      o.path.forEach((c) => ctx.fillRect(c.x + 5, c.y + 5, box - 10, box - 10));
      ctx.globalAlpha = 1;

      ctx.translate(cx, cy);
      ctx.rotate(now / (iceB ? 520 : 260));
      ctx.shadowColor = iceB ? "#5fc8ff" : "#ff5a00";
      setGlow(22);
      if (ballImg.ok) ctx.drawImage(ballImg.img, -w / 2, -w / 2, w, w);
      else {
        ctx.fillStyle = iceB ? "#9fe0ff" : "#ff8a1a";
        ctx.beginPath();
        ctx.arc(0, 0, w / 3, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();
  });
}

function drawBoss() {
  if (bosses.length === 0) return;

  // Rayo
  if (lightningEffect) {
    ctx.save();
    const color = lightningEffect.blocked ? "#ff0000" : "#00ffff";
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.lineWidth = 4;
    setGlow(20);

    ctx.beginPath();
    ctx.moveTo(lightningEffect.x, lightningEffect.y);
    const steps = 5;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      ctx.lineTo(
        lightningEffect.x + (lightningEffect.targetX - lightningEffect.x) * t + (Math.random() - 0.5) * 30,
        lightningEffect.y + (lightningEffect.targetY - lightningEffect.y) * t + (Math.random() - 0.5) * 30,
      );
    }
    ctx.lineTo(lightningEffect.targetX, lightningEffect.targetY);
    ctx.stroke();

    if (lightningEffect.blocked) {
      ctx.fillStyle = "#ff0000";
      ctx.font = "bold 14px Arial";
      ctx.textAlign = "center";
      ctx.fillText("BLOQUEADO!", lightningEffect.targetX, lightningEffect.targetY - 30);
    }
    ctx.restore();
  }

  bosses.forEach((boss) => {
    ctx.save();

    const isPoisoned = poisonedBosses.some((p) => p.boss === boss);
    const isBurning = burningBosses.some((b) => b.boss === boss);
    const hasShield = boss.abilityActive && boss.ability === "teleport_shield";

    if (isBurning) {
      ctx.shadowColor = "#ff4400";
      setGlow(45);
    } else if (isPoisoned) {
      ctx.shadowColor = "#9C27B0";
      setGlow(40);
    } else if (hasShield) {
      ctx.shadowColor = "#00ffff";
      setGlow(50);
    } else if (boss.type === "soul") {
      ctx.shadowColor = "#00ffff";
      setGlow(35);
    } else {
      ctx.shadowColor = "#ff0000";
      setGlow(30);
    }

    if (hasShield) {
      ctx.strokeStyle = "rgba(0, 255, 255, 0.6)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(boss.x + boss.width / 2, boss.y + boss.height / 2, boss.width / 2 + 15, 0, TAU);
      ctx.stroke();

      const pulse = Math.sin(Date.now() / 100) * 5;
      ctx.beginPath();
      ctx.arc(boss.x + boss.width / 2, boss.y + boss.height / 2, boss.width / 2 + 20 + pulse, 0, TAU);
      ctx.stroke();
    }

    const bossImg = boss.type === "soul" ? (bossSoul.ok ? bossSoul : soul) : bossSkull;
    if (bossImg && bossImg.ok) {
      // El arte se dibuja un poco más grande que la caja de colisión para que se aprecie el detalle
      const bw = boss.width * BOSS_ART_SCALE;
      const bh = boss.height * BOSS_ART_SCALE;
      ctx.drawImage(bossImg.img, boss.x + (boss.width - bw) / 2, boss.y + (boss.height - bh) / 2, bw, bh);
    } else {
      ctx.font = boss.type === "soul" ? "80px Arial" : "60px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(boss.type === "soul" ? "👻" : "💀", boss.x + boss.width / 2, boss.y + boss.height / 2);
    }

    if (isPoisoned) {
      ctx.fillStyle = "rgba(156, 39, 176, 0.4)";
      for (let i = 0; i < 3; i++) {
        const bx = boss.x + boss.width / 2 + Math.sin(Date.now() / 200 + i) * 20;
        const by = boss.y + boss.height / 2 + Math.cos(Date.now() / 200 + i) * 20;
        ctx.beginPath();
        ctx.arc(bx, by, 5, 0, TAU);
        ctx.fill();
      }
    }

    if (isBurning) {
      ctx.fillStyle = "rgba(255, 68, 0, 0.6)";
      for (let i = 0; i < 5; i++) {
        const fx = boss.x + boss.width / 2 + (Math.random() - 0.5) * boss.width;
        const fy = boss.y + boss.height + Math.sin(Date.now() / 100 + i) * 10;
        ctx.beginPath();
        ctx.arc(fx, fy, 8, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();

    // Barra de vida (nunca negativa)
    const barWidth = 120;
    const barHeight = 8;
    const barX = boss.x + boss.width / 2 - barWidth / 2;
    const barY = boss.y - 15;

    ctx.fillStyle = "#333";
    ctx.fillRect(barX, barY, barWidth, barHeight);

    const healthPercent = Math.max(0, boss.health) / boss.maxHealth;
    let barColor;
    if (hasShield) barColor = "#00ffff";
    else if (isBurning) barColor = "#ff4400";
    else if (isPoisoned) barColor = "#9C27B0";
    else if (boss.type === "soul") barColor = healthPercent > 0.5 ? "#00ffff" : healthPercent > 0.25 ? "#0099ff" : "#0066ff";
    else barColor = healthPercent > 0.5 ? "#4CAF50" : healthPercent > 0.25 ? "#FFA500" : "#ff0000";

    ctx.fillStyle = barColor;
    ctx.fillRect(barX, barY, barWidth * healthPercent, barHeight);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barWidth, barHeight);
  });

  // Título de batalla
  ctx.fillStyle = "#fff";
  ctx.font = "16px Arial";
  ctx.textAlign = "center";
  ctx.shadowColor = "transparent";
  setGlow(0);

  const skullCount = bosses.filter((b) => b.type === "skull").length;
  const soulCount = bosses.filter((b) => b.type === "soul").length;
  let battleText = "BOSS BATTLE!";
  if (bosses.length === 2) {
    if (skullCount === 2) battleText = "¡CALAVERAS GEMELAS!";
    else if (soulCount === 2) battleText = "¡ALMAS GEMELAS!";
    else battleText = "¡BATALLA MIXTA!";
  }
  ctx.fillText(battleText, baseSize / 2, 15);

  // Proyectiles
  ctx.save();
  bossProjectiles.forEach((p) => {
    if (p.type === "energy") {
      ctx.shadowColor = "#00ffff";
      setGlow(20);
      ctx.fillStyle = "#00ccff";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    } else if (p.type === "stalactite") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation || 0);
      ctx.shadowColor = "#79551f";
      setGlow(15);

      if (stalactite.ok) {
        const w = p.size * 2.5;
        ctx.drawImage(stalactite.img, -w / 2, -w / 2, w, w);
      } else {
        ctx.fillStyle = "#8B4513";
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size / 2, p.size);
        ctx.lineTo(-p.size / 2, p.size);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  });
  ctx.restore();
}

function drawParticles() {
  if (particles.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawFloaters() {
  if (floaters.length === 0) return;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  for (const f of floaters) {
    const a = Math.min(1, (f.life / f.maxLife) * 1.6);
    ctx.globalAlpha = a;
    ctx.font = `bold ${f.size}px Arial`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.restore();
}

// Íconos de power-ups activos con su tiempo restante (abajo a la izquierda)
function drawEffectsHUD() {
  let x = 8;
  const y = baseSize - 34;
  ctx.save();
  if (shields > 0) {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(x - 2, y - 2, 30, 34);
    ctx.fillStyle = "#8fdcff";
    ctx.strokeStyle = "#e8f8ff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 13, y + 2);
    ctx.lineTo(x + 24, y + 6);
    ctx.lineTo(x + 22, y + 17);
    ctx.quadraticCurveTo(x + 18, y + 24, x + 13, y + 26);
    ctx.quadraticCurveTo(x + 8, y + 24, x + 4, y + 17);
    ctx.lineTo(x + 2, y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0b2a40";
    ctx.font = "bold 12px Arial";
    ctx.textAlign = "center";
    ctx.fillText(String(shields), x + 13, y + 18);
    x += 34;
  }
  for (const k of Object.keys(effects)) {
    if (!isActive(k)) continue;
    const left = effects[k] - gameTime;
    const frac = clamp(left / powerDuration(k), 0, 1);
    const info = POWERUP_INFO[k];
    const blink = left < 1500 && Math.floor(performance.now() / 120) % 2 === 0;
    ctx.globalAlpha = blink ? 0.4 : 1;

    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(x - 2, y - 2, 30, 34);
    const img = powerupImgs[k];
    if (img.ok) ctx.drawImage(img.img, x, y, 26, 26);
    ctx.fillStyle = "#222";
    ctx.fillRect(x, y + 27, 26, 3);
    ctx.fillStyle = info.color;
    ctx.fillRect(x, y + 27, 26 * frac, 3);
    x += 34;
  }
  ctx.restore();
}

function drawComboHUD() {
  if (combo < 2 || comboTimer <= 0) return;
  const mult = comboMult(combo);
  const frac = clamp(comboTimer / comboWindow(), 0, 1);
  const color = mult >= 4 ? "#ff4d6d" : mult >= 3 ? "#ffb300" : mult >= 2 ? "#00e5ff" : "#ffffff";

  ctx.save();
  ctx.textAlign = "right";
  ctx.font = "bold 16px Arial";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  const label = mult > 1 ? `COMBO ${combo}  x${mult}` : `COMBO ${combo}`;
  ctx.strokeText(label, baseSize - 10, baseSize - 16);
  ctx.fillStyle = color;
  ctx.fillText(label, baseSize - 10, baseSize - 16);

  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(baseSize - 110, baseSize - 11, 100, 4);
  ctx.fillStyle = color;
  ctx.fillRect(baseSize - 110, baseSize - 11, 100 * frac, 4);
  ctx.restore();
}

/* ================== GAME ================== */
function triggerGameOver() {
  if (gameOver) return;
  setMusic(null);
  play(hitSound);

  // Pequeño delay para que se escuche el golpe antes del game over
  setTimeout(() => {
    if (gameOver) play(gameOverSound);
  }, 200);

  const head = snake[0];
  const skin = skins[skinIndex];
  burst(head.x + box / 2, head.y + box / 2, skin.glow, 40, 190, 800, 4);
  burst(head.x + box / 2, head.y + box / 2, "#ffffff", 14, 120, 500, 2.5);
  addShake(9, 420);
  vibrate([80, 40, 120]);

  gameOver = true;
  lastEarned = Math.round(score * harvestMult());
  coins += lastEarned;
  if (score > highScore) {
    highScore = score;
    newRecord = true;
  }
  saveProgress();
}

// Un paso de la serpiente (una celda)
function stepSnake() {
  if (pendingDir) {
    // En el hielo el giro se aplica una celda después de pedirlo
    direction = pendingDir;
    pendingDir = null;
  } else if (inputQueue.length) {
    const next = inputQueue.shift();
    if (biome === "ice" && ICE_SLIDE_STEPS > 0) {
      pendingDir = next;
      const hh = snake[0];
      burst(hh.x + box / 2, hh.y + box / 2, "#dff6ff", 6, 70, 320, 2);
    } else {
      direction = next;
    }
  }

  const ghost = isActive("ghost");
  const h = { ...snake[0] };
  if (direction === "UP") h.y -= box;
  if (direction === "DOWN") h.y += box;
  if (direction === "LEFT") h.x -= box;
  if (direction === "RIGHT") h.x += box;

  // Fantasma (o escudo recién gastado): atraviesa las paredes y reaparece por el lado contrario
  const shielded = invulnUntil > gameTime;
  const phase = ghost || shielded;
  if (phase) wrapCell(h);

  const hitWall = h.x < 0 || h.y < 0 || h.x >= baseSize || h.y >= baseSize;
  const hitSelf = !shielded && snake.some((p) => same(p, h));
  const hitObstacle = !phase && (obstacles.some((o) => obstacleKills(o, h)) || icefallKills(h));
  const hitBossProjectile = !shielded && bosses.length > 0 && checkBossCollision(h);

  if (hitWall || hitSelf || hitObstacle || hitBossProjectile) {
    if (takeHit()) return;
    wrapCell(h); // el escudo absorbió el golpe: se sigue por el otro lado si era una pared
  }

  prevSnake = snake.map((s) => ({ x: s.x, y: s.y }));
  snake.unshift(h);

  if (same(h, food)) {
    score++;
    scoreEl.textContent = score;

    const fx = food.x + box / 2;
    const fy = food.y + box / 2;
    burst(fx, fy, "#ff6a3d", 12, 100, 450, 3);
    vibrate(8);

    // Combo: comer seguido da almas extra
    const prevMult = comboTimer > 0 ? comboMult(combo) : 1;
    combo = comboTimer > 0 ? combo + 1 : 1;
    comboTimer = comboWindow();
    const mult = comboMult(combo);
    if (mult > 1) {
      const bonus = mult - 1;
      coins += bonus;
      saveProgress();
      floatText(`+${bonus} ALMA${bonus > 1 ? "S" : ""}`, fx, food.y - 4, "#00e5ff", 13);
      if (mult > prevMult) {
        floatText(`¡COMBO x${mult}!`, h.x + box / 2, h.y - 20, "#ffd54f", 17);
        burst(fx, fy, "#00e5ff", 16, 130, 600, 3);
      }
    }

    rechargeEnergy(bosses.length > 0 ? 15 : 10);

    // En pelea de boss la serpiente no crece y la comida daña al boss
    if (bosses.length > 0) {
      snake.pop();
      hitBoss();
    }

    play(eatSound);
    spawnFood();

    // Un power-up cada POWERUP_EVERY_FOODS comidas
    foodsSincePowerup++;
    if (!powerup && foodsSincePowerup >= POWERUP_EVERY_FOODS) spawnPowerup();

    // Subir de nivel cada 5 puntos (solo si no hay boss activo)
    if (score % 5 === 0 && level === lastLevelGenerated && bosses.length === 0) {
      level++;
      lastLevelGenerated = level;
      levelEl.textContent = level;
      const nextBiome = biomeFor(level);
      if (nextBiome !== biome) enterBiome(nextBiome);
      floatText(`NIVEL ${level}`, baseSize / 2, baseSize / 2, "#ffffff", 22);
      updateMusicRate();

      if (level <= 7) speed = Math.max(40, speed - 8);

      if (level % 5 === 0 && bosses.length === 0) {
        createBoss(level);
      } else if (level % 2 === 0 && level % 5 !== 0) {
        spawnCoin(); // alma en niveles pares que no sean múltiplos de 5
      }

      if (bosses.length === 0) generateObstacles();
    }
  } else {
    snake.pop();
  }

  // Alma: se recoge también en las celdas contiguas (el sprite es más grande que la celda)
  if (coin && Math.abs(h.x - coin.x) <= box && Math.abs(h.y - coin.y) <= box) {
    coins++;
    saveProgress();
    burst(coin.x + box / 2, coin.y + box / 2, "#00ffff", 14, 110, 500, 3);
    floatText("+1", coin.x + box / 2, coin.y - 4, "#00ffff", 15);
    vibrate(15);
    coin = null;
    play(soulSound);
  }

  // Power-up: también desde celdas contiguas
  if (powerup && Math.abs(h.x - powerup.x) <= box && Math.abs(h.y - powerup.y) <= box) {
    activatePowerup(powerup);
  }
}

function expireTimedEffects() {
  if (abilityActive && gameTime >= abilityEndTime) abilityActive = false;
  if (lightningEffect && gameTime >= lightningEffect.endTime) lightningEffect = null;
  syncSlowAudio();
}

/* ================== RENDER ================== */
function drawCoinsBadge() {
  ctx.save();
  ctx.textAlign = "right";
  ctx.font = "bold 18px Arial";
  ctx.fillStyle = "#00e5ff";
  ctx.fillText(String(coins), baseSize - 14, 40);
  if (soul.ok) ctx.drawImage(soul.img, baseSize - 14 - ctx.measureText(String(coins)).width - 34, 16, 30, 30);
  ctx.restore();
}

function render() {
  ctx.shadowColor = "transparent";
  setGlow(0);
  ctx.textAlign = "center";

  if (screen === "menu") {
    drawBG(0);
    ctx.fillStyle = "#f5f5f5";
    ctx.font = "30px Arial";
    ctx.fillText("SNAKE INFERNAL", baseSize / 2, 90);
    ctx.font = "16px Arial";
    ctx.fillText(`BEST: ${highScore}`, baseSize / 2, 130);
    ctx.font = "24px Arial";
    ctx.fillText("PLAY", baseSize / 2, 220);
    ctx.fillText("SKINS", baseSize / 2, 275);
    ctx.fillText("UPGRADES", baseSize / 2, 330);
    if (soul.ok) ctx.drawImage(soul.img, baseSize / 2 - 45, 352, 60, 60);
    ctx.fillText(`${coins}`, baseSize / 2 + 25, 390);
    return;
  }

  if (screen === "upgrades") {
    drawBG(0);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(0, 0, baseSize, baseSize);
    ctx.fillStyle = "#f5f5f5";
    ctx.font = "24px Arial";
    ctx.fillText("UPGRADES", baseSize / 2, 44);
    drawCoinsBadge();
    const nowMs = performance.now();
    UPGRADES.forEach((u, i) => {
      const y = upgradeRowY(i);
      const lvl = upgrades[u.id];
      const maxed = lvl >= u.max;
      const cost = maxed ? 0 : u.costs[lvl];
      const afford = !maxed && coins >= cost;
      const flash = shopFlash && shopFlash.i === i && shopFlash.until > nowMs ? shopFlash : null;

      ctx.fillStyle = flash ? (flash.ok ? "#2f7d3a" : "#8a2020") : maxed ? "#1d3b1d" : afford ? "#34322a" : "#1c1c1c";
      ctx.fillRect(30, y, 390, 52);
      ctx.strokeStyle = maxed ? "#4caf50" : afford ? "#d4a73a" : "#444";
      ctx.lineWidth = 2;
      ctx.strokeRect(30, y, 390, 52);

      ctx.textAlign = "left";
      ctx.fillStyle = "#f5f5f5";
      ctx.font = "bold 16px Arial";
      ctx.fillText(u.name, 42, y + 21);
      ctx.fillStyle = "#aaa";
      ctx.font = "11px Arial";
      ctx.fillText(u.desc, 42, y + 40);

      // Pips de nivel
      for (let k = 0; k < u.max; k++) {
        ctx.fillStyle = k < lvl ? "#00e5ff" : "#333";
        ctx.fillRect(330 + k * 17, y + 8, 13, 8);
      }
      // Precio
      ctx.textAlign = "right";
      if (maxed) {
        ctx.fillStyle = "#7bd67f";
        ctx.font = "bold 15px Arial";
        ctx.fillText("MAX", 408, y + 40);
      } else {
        ctx.fillStyle = afford ? "#f5f5f5" : "#888";
        ctx.font = "16px Arial";
        ctx.fillText(String(cost), 408, y + 41);
        if (soul.ok) ctx.drawImage(soul.img, 408 - ctx.measureText(String(cost)).width - 24, y + 25, 21, 21);
      }
      ctx.textAlign = "center";
    });
    ctx.fillStyle = "#aaa";
    ctx.font = "12px Arial";
    ctx.fillText("Toca una mejora para comprarla", baseSize / 2, 380);
    ctx.font = "24px Arial";
    ctx.fillText("BACK", baseSize / 2, 420);
    return;
  }

  if (screen === "shop") {
    drawBG(0);
    ctx.fillStyle = "#f5f5f5";
    ctx.font = "24px Arial";
    ctx.fillText("SKINS", baseSize / 2, 60);
    drawCoinsBadge();
    skins.forEach((s, i) => {
      const y = shopRowY(i);
      ctx.fillStyle = unlockedSkins[i] ? s.head : "#333";
      ctx.fillRect(120, y, 210, 45);
      ctx.fillStyle = "#f5f5f5";
      ctx.font = "18px Arial";
      ctx.fillText(s.name, 165, y + 15);

      if (s.ability !== "none") {
        ctx.font = "11px Arial";
        ctx.fillStyle = "#aaffaa";
        ctx.fillText(s.abilityDesc || s.abilityName, 165, y + 32);
      }

      if (soul.ok) ctx.drawImage(soul.img, 240, y + 9, 21, 21);

      ctx.font = "18px Arial";
      ctx.fillStyle = "#f5f5f5";
      ctx.fillText(s.price, 270, y + 25);
    });
    ctx.fillStyle = "#aaa";
    ctx.font = "24px Arial";
    ctx.fillText("BACK", baseSize / 2, 420);
    return;
  }

  // ---- Escena de juego (con temblor de pantalla) ----
  const shaking = shake.time > 0 && !paused;
  ctx.save();
  if (shaking) ctx.translate(shake.ox, shake.oy);

  drawBG(shaking ? 14 : 0);
  drawObstacles();
  drawIcefalls();
  drawPowerup();
  drawFood();
  drawCoin();
  drawMagnetField();
  const blinking = invulnUntil > gameTime;
  if (blinking) {
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.35 * Math.sin(performance.now() / 70);
  }
  drawSnake();
  if (blinking) ctx.restore();
  drawShieldAura();
  drawBoss();

  if (isActive("slow")) {
    ctx.fillStyle = "rgba(140, 100, 255, 0.10)";
    ctx.fillRect(-14, -14, baseSize + 28, baseSize + 28);
  }

  drawSnow();
  drawParticles();
  drawFloaters();
  ctx.restore();

  if (biomeFlash > 0 && !reduceMotion) {
    ctx.fillStyle = `rgba(255,255,255,${(biomeFlash * 0.55).toFixed(3)})`;
    ctx.fillRect(0, 0, baseSize, baseSize);
  }

  ctx.shadowColor = "transparent";
  setGlow(0);
  ctx.textAlign = "center";

  drawEffectsHUD();
  drawComboHUD();

  updateHTMLUI();
  updateAbilityButton();

  if (paused && !gameOver) {
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(0, 0, baseSize, baseSize);
    ctx.fillStyle = "#f31414";
    ctx.font = "28px Arial";
    ctx.fillText("PAUSED", baseSize / 2, 135);
    ctx.font = "24px Arial";
    ctx.fillText("RESUME", baseSize / 2, 203);
    ctx.fillText("RESTART", baseSize / 2, 255);
    ctx.fillText("MENU", baseSize / 2, 308);
  }

  if (gameOver) {
    ctx.fillStyle = "rgba(0,0,0,0.8)";
    ctx.fillRect(0, 0, baseSize, baseSize);
    ctx.fillStyle = "#f5f5f5";
    ctx.font = "32px Arial";
    ctx.fillText("GAME OVER", baseSize / 2, 170);
    ctx.font = "18px Arial";
    ctx.fillStyle = newRecord ? "#FFD700" : "#f5f5f5";
    ctx.fillText(newRecord ? `¡NUEVO RÉCORD! ${score}` : `SCORE ${score}  ·  BEST ${highScore}`, baseSize / 2, 205);
    ctx.fillStyle = "#00e5ff";
    ctx.font = "14px Arial";
    ctx.fillText(`+${lastEarned} ALMAS`, baseSize / 2, 228);
    ctx.fillStyle = "#f5f5f5";
    ctx.font = "24px Arial";
    ctx.fillText("RESTART", baseSize / 2, 255);
    ctx.fillText("MENU", baseSize / 2, 310);
  }
}

/* ================== CONTROLES TÁCTILES ================== */
document.querySelectorAll(".controls button[data-dir]").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    queueDirection(btn.dataset.dir);
  });
});

abilityBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (screen === "game" && !gameOver && !paused) useAbility();
});

/* ================== LOOP ================== */
function frame(t) {
  const dt = Math.min(t - lastFrame, 100); // tope para no "saltar" al volver de una pestaña inactiva
  lastFrame = t;
  frameDt = dt;

  if (screen === "game" && !paused && !gameOver) {
    gameTime += dt;
    // Cámara lenta: el mundo (serpiente, bosses, obstáculos) corre más despacio
    const sdt = dt * (isActive("slow") ? SLOW_FACTOR : 1);
    worldTime += sdt;

    expireTimedEffects();
    updateBoss(sdt);
    updateObstacles(sdt);
    if (!gameOver) updateIcefalls(sdt);
    if (!gameOver) updateMagnet(sdt);

    if (powerup && gameTime >= powerup.expire) powerup = null;
    if (comboTimer > 0) {
      comboTimer = Math.max(0, comboTimer - dt);
      if (comboTimer === 0) combo = 0;
    }

    // Paso fijo de la serpiente, independiente de la tasa de refresco de la pantalla
    accumulator += sdt;
    let steps = 0;
    while (accumulator >= speed && steps < 3 && !gameOver) {
      stepSnake();
      accumulator -= speed;
      steps++;
    }
    if (steps === 3) accumulator = 0;
    stepAlpha = Math.min(1, accumulator / speed);
  }

  // Partículas, textos y temblor siguen vivos tras morir (pero se congelan en pausa)
  if (screen === "game" && !paused) {
    updateFX(dt);
    updateAmbient(dt);
  }
  if (screen === "game") updateHeadAngle(dt);

  render();
  requestAnimationFrame(frame);
}

/* ================== VISIBILIDAD, SILENCIO, VIBRACIÓN E INSTALACIÓN ================== */
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (screen === "game" && !gameOver) paused = true;
    if (currentTrack) tracks[currentTrack].pause();
  } else if (currentTrack) {
    tracks[currentTrack].play().catch(() => {});
  }
});

const muteBtn = document.getElementById("mute-btn");
if (muteBtn) {
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    storageSet("muted", muted ? "1" : "0");
    applyMute();
  });
}

const vibeBtn = document.getElementById("vibe-btn");
if (vibeBtn) {
  if (!navigator.vibrate) {
    vibeBtn.hidden = true; // iOS/Safari no soporta vibración
  } else {
    vibeBtn.addEventListener("click", () => {
      haptics = !haptics;
      storageSet("haptics", haptics ? "1" : "0");
      applyHaptics();
      if (haptics) vibrate(30);
    });
  }
}

const installBtn = document.getElementById("install-btn");
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (installBtn) installBtn.hidden = false;
});
if (installBtn) {
  installBtn.addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    try {
      await deferredInstall.userChoice;
    } catch (e) {
      /* el usuario cerró el diálogo */
    }
    deferredInstall = null;
    installBtn.hidden = true;
  });
}
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  if (installBtn) installBtn.hidden = true;
});

/* ================== INICIO ================== */
applyMute();
applyHaptics();
setMusic("menu"); // si el navegador lo bloquea, arranca en la primera interacción
requestAnimationFrame(frame);
