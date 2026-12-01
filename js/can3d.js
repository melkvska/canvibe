/**
 * CanVibe – js/can3d.js
 * -----------------------------------------------------------------------------
 * Three.js "digital shelf" stage that renders a realistic 0.5 L aluminum can:
 *  - Studio reflections via PMREMGenerator + RoomEnvironment
 *  - Lathe-modelled shoulder, rolled rim, recessed lid and domed bottom
 *  - Pull-tab, rivet and score-line details
 *  - Condensation droplets (instanced, physically based "water" material)
 *  - Tilted hero pose, idle spin around the tilted axis and sine levitation
 *  - OrbitControls with damping, no zoom, auto-rotate, pause on grab and
 *    resume 2 s after release
 *  - Procedural HTML5 Canvas label textures, swapped with a spin transition
 *  - Colored rim light + CSS backlight that follow the active flavor color
 * -----------------------------------------------------------------------------
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ---------------------------------------------------------------------------
 * Can dimensions (scene units). A real 0.5 L can is ~66 mm wide and ~168 mm
 * tall, so the proportions below match a tall "energy" can.
 * ------------------------------------------------------------------------- */
const R = 0.66; // body radius
const BODY_H = 2.6; // printed label height
const TOP_Y = BODY_H / 2;
const BOTTOM_Y = -BODY_H / 2;
const LID_Y = TOP_Y + 0.29;

/* Label canvas size: width covers the full circumference, height the label. */
const LABEL_W = 2048;
const LABEL_H = Math.round((LABEL_W * BODY_H) / (2 * Math.PI * R));

const RESUME_DELAY_MS = 2000;

/* Every live stage, so all of them pause while the browser tab is hidden. */
const stages = new Set();
document.addEventListener('visibilitychange', () => stages.forEach((s) => s.updateLoop()));
const TRANSITION_MS = 1100;

/**
 * Checks whether the device can render WebGL with hardware acceleration.
 * Software renderers (SwiftShader, llvmpipe) technically work but drain the CPU and
 * make the page janky, so they get the static poster instead of the live 3D can.
 * @returns {{ ok: boolean, reason?: 'unsupported' | 'software' }}
 */
export function getWebGLSupport() {
  try {
    const canvas = document.createElement('canvas');
    const attrs = { failIfMajorPerformanceCaveat: true };
    const gl = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
    if (!gl) {
      const anyGl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      return { ok: false, reason: anyGl ? 'software' : 'unsupported' };
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/swiftshader|llvmpipe|softpipe|software/i.test(renderer)) return { ok: false, reason: 'software' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'unsupported' };
  }
}

/* ===========================================================================
 * Color helpers
 * ======================================================================== */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function shade(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => Math.max(0, Math.min(255, Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Relative luminance (0–1) used to pick readable glow colors. */
export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const ch = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Default glow color of a drink: its primary color, or its accent if the primary is near-white. */
function defaultGlow(drink) {
  return luminance(drink.colors.primary) > 0.75 ? drink.colors.accent : drink.colors.primary;
}

/* ===========================================================================
 * Procedural label generator (HTML5 Canvas)
 * ======================================================================== */
let fontsReady = null;
function ensureFonts() {
  if (!fontsReady) {
    fontsReady = (document.fonts && document.fonts.load
      ? Promise.all([
          document.fonts.load('400 120px "Anton"'),
          document.fonts.load('800 40px "Inter"'),
          document.fonts.load('600 30px "Inter"')
        ])
      : Promise.resolve()
    ).catch(() => undefined);
  }
  return fontsReady;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fits text into maxWidth by shrinking the font size. Returns the size used. */
function fitFont(ctx, text, family, weight, startSize, maxWidth) {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 4;
  } while (size > 20);
  return size;
}

/**
 * Draws the full wrap-around label for a drink.
 * x = LABEL_W / 2 is the side facing the camera at rest; the seam sits at x = 0.
 */
export async function createLabelCanvas(drink) {
  await ensureFonts();
  const { primary, secondary, accent, text } = drink.colors;
  const canvas = document.createElement('canvas');
  canvas.width = LABEL_W;
  canvas.height = LABEL_H;
  const ctx = canvas.getContext('2d');
  const W = LABEL_W;
  const H = LABEL_H;
  const cx = W / 2;

  // 1) Base gradient
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, shade(primary, 0.12));
  base.addColorStop(0.55, primary);
  base.addColorStop(1, shade(primary, -0.35));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // 2) Flowing accent ribbons that wrap around the can
  const ribbons = [
    { color: secondary, alpha: 0.55, y: H * 0.72, amp: 90, width: 120, phase: 0 },
    { color: accent, alpha: 0.75, y: H * 0.8, amp: 70, width: 26, phase: 1.3 },
    { color: secondary, alpha: 0.35, y: H * 0.22, amp: 60, width: 70, phase: 2.2 }
  ];
  ribbons.forEach((rb) => {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = rb.y + Math.sin((x / W) * Math.PI * 4 + rb.phase) * rb.amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(rb.color, rb.alpha);
    ctx.lineWidth = rb.width;
    ctx.lineCap = 'round';
    ctx.stroke();
  });

  // 3) Energy "V" slashes behind the title (original CanVibe motif)
  ctx.save();
  ctx.translate(cx, H * 0.47);
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 46;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const s = 1 + i * 0.32;
    ctx.beginPath();
    ctx.moveTo(-200 * s, -230 * s);
    ctx.lineTo(0, 180 * s);
    ctx.lineTo(200 * s, -230 * s);
    ctx.stroke();
  }
  ctx.restore();

  // 4) Soft radial highlight behind the front panel
  const halo = ctx.createRadialGradient(cx, H * 0.45, 20, cx, H * 0.45, 520);
  halo.addColorStop(0, 'rgba(255,255,255,0.28)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(cx - 600, 0, 1200, H);

  // 5) Fine brushed-metal lines for realism
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  for (let y = 0; y < H; y += 3) {
    if (Math.random() > 0.5) ctx.fillRect(0, y, W, 1);
  }
  ctx.globalAlpha = 1;

  // 6) Brand line
  ctx.fillStyle = text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 34px Inter, sans-serif';
  ctx.letterSpacing = '14px';
  ctx.fillText('CANVIBE · ' + drink.series.toUpperCase(), cx, H * 0.11);
  ctx.letterSpacing = '0px';

  // 7) Stylized flavor title (stacked words, auto-fit)
  const words = drink.name.toUpperCase().split(' ');
  const lines = words.length > 2 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : words;
  const lineH = lines.length === 1 ? 250 : 200;
  const startY = H * 0.43 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => {
    const size = fitFont(ctx, line, '"Anton", Impact, sans-serif', 400, lines.length === 1 ? 250 : 210, 540);
    const y = startY + i * lineH;
    ctx.font = `400 ${size}px "Anton", Impact, sans-serif`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    ctx.strokeStyle = rgba('#000000', 0.25);
    ctx.strokeText(line, cx + 8, y + 10);
    ctx.lineWidth = 10;
    ctx.strokeStyle = accent;
    ctx.strokeText(line, cx, y);
    ctx.fillStyle = text;
    ctx.fillText(line, cx, y);
  });

  // 8) Tagline
  ctx.font = '600 34px Inter, sans-serif';
  ctx.fillStyle = text;
  ctx.globalAlpha = 0.9;
  ctx.fillText(drink.tagline, cx, H * 0.72);
  ctx.globalAlpha = 1;

  // 9) Flavor notes pill
  const notes = drink.notes.map((n) => n.toUpperCase()).join('  •  ');
  ctx.font = '800 28px Inter, sans-serif';
  const nw = Math.min(ctx.measureText(notes).width + 70, 760);
  roundRect(ctx, cx - nw / 2, H * 0.8 - 30, nw, 60, 30);
  ctx.fillStyle = rgba('#000000', 0.28);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(notes, cx, H * 0.8 + 1, 720);

  // 10) Sugar badge (round seal on the right of the front panel)
  const bx = cx + 400;
  const by = H * 0.2;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(0.18);
  ctx.beginPath();
  ctx.arc(0, 0, 92, 0, Math.PI * 2);
  ctx.fillStyle = drink.sugarFree ? accent : rgba('#000000', 0.3);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 76, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = drink.sugarFree ? (luminance(accent) > 0.5 ? '#0b0b14' : '#ffffff') : '#ffffff';
  if (drink.sugarFree) {
    ctx.font = '400 74px "Anton", Impact, sans-serif';
    ctx.fillText('0', 0, -14);
    ctx.font = '800 20px Inter, sans-serif';
    ctx.fillText('SUGAR', 0, 40);
  } else {
    ctx.font = '800 22px Inter, sans-serif';
    ctx.fillText('REAL', 0, -14);
    ctx.fillText('SUGAR', 0, 16);
  }
  ctx.restore();

  // 11) Bottom spec line
  ctx.font = '800 30px Inter, sans-serif';
  ctx.fillStyle = text;
  ctx.letterSpacing = '6px';
  ctx.fillText(`ENERGY DRINK  ·  500 ML  ·  ${drink.caffeineMg} MG CAFFEINE`, cx, H * 0.92);
  ctx.letterSpacing = '0px';

  // 12) Left side panel: flavor profile + sweetness meter
  const lx = W * 0.2;
  ctx.textAlign = 'left';
  ctx.fillStyle = text;
  ctx.font = '800 30px Inter, sans-serif';
  ctx.fillText('FLAVOR PROFILE', lx - 150, H * 0.3);
  ctx.font = '400 64px "Anton", Impact, sans-serif';
  drink.profiles.slice(0, 3).forEach((p, i) => ctx.fillText(p.toUpperCase(), lx - 150, H * 0.39 + i * 74));
  ctx.font = '800 26px Inter, sans-serif';
  ctx.fillText('SWEETNESS', lx - 150, H * 0.66);
  for (let i = 0; i < 10; i++) {
    roundRect(ctx, lx - 150 + i * 32, H * 0.69, 24, 40, 6);
    ctx.fillStyle = i < drink.sweetness ? accent : rgba('#000000', 0.25);
    ctx.fill();
  }

  // 13) Right side panel: info box + barcode
  const rx = W * 0.8;
  roundRect(ctx, rx - 170, H * 0.26, 340, 330, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fill();
  ctx.fillStyle = '#0b0b14';
  ctx.font = '800 26px Inter, sans-serif';
  ctx.fillText('PER 500 ML', rx - 140, H * 0.26 + 44);
  ctx.font = '600 24px Inter, sans-serif';
  const rows = [
    ['Energy', `${drink.calories} kcal`],
    ['Caffeine', `${drink.caffeineMg} mg`],
    ['Sugar', drink.sugarFree ? '0 g' : 'Yes'],
    ['Fizz', drink.carbonation === 'still' ? 'Still' : 'Sparkling']
  ];
  rows.forEach(([k, v], i) => {
    const y = H * 0.26 + 100 + i * 52;
    ctx.textAlign = 'left';
    ctx.fillText(k, rx - 140, y);
    ctx.textAlign = 'right';
    ctx.fillText(v, rx + 140, y);
    ctx.fillRect(rx - 140, y + 24, 280, 2);
  });
  ctx.textAlign = 'left';
  // Barcode (purely decorative)
  const seed = [...drink.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  let bxPos = rx - 140;
  for (let i = 0; i < 44; i++) {
    const w = ((seed * (i + 3)) % 4) + 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bxPos, H * 0.68, w, 110);
    bxPos += w + 3;
  }

  // 14) Metallic bands at the top and bottom edges blend into the aluminum
  const band = (y, h) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#c9cfd6');
    g.addColorStop(0.5, '#f4f6f8');
    g.addColorStop(1, '#9aa3ad');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, W, h);
  };
  band(0, 22);
  band(H - 22, 22);

  return canvas;
}

/* ===========================================================================
 * Geometry builders
 * ======================================================================== */
function buildTopGeometry() {
  const p = [
    [R, TOP_Y],
    [R, TOP_Y + 0.04],
    [R * 0.975, TOP_Y + 0.11],
    [R * 0.92, TOP_Y + 0.2],
    [R * 0.865, TOP_Y + 0.28],
    [R * 0.86, TOP_Y + 0.33],
    [R * 0.855, TOP_Y + 0.36],
    [R * 0.835, TOP_Y + 0.375],
    [R * 0.81, TOP_Y + 0.365],
    [R * 0.8, TOP_Y + 0.33],
    [R * 0.785, TOP_Y + 0.295],
    [R * 0.75, LID_Y],
    [0.001, LID_Y]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(p, 128);
}

function buildBottomGeometry() {
  const p = [
    [0.001, BOTTOM_Y - 0.08],
    [R * 0.35, BOTTOM_Y - 0.11],
    [R * 0.56, BOTTOM_Y - 0.2],
    [R * 0.62, BOTTOM_Y - 0.215],
    [R * 0.7, BOTTOM_Y - 0.2],
    [R * 0.86, BOTTOM_Y - 0.13],
    [R * 0.96, BOTTOM_Y - 0.05],
    [R, BOTTOM_Y - 0.01],
    [R, BOTTOM_Y]
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(p, 128);
}

function buildPullTab(material) {
  const group = new THREE.Group();

  // Tab outline with finger hole
  const shape = new THREE.Shape();
  shape.absarc(0, 0.06, 0.11, Math.PI, 0, true);
  shape.lineTo(0.11, -0.16);
  shape.absarc(0, -0.16, 0.11, 0, Math.PI, true);
  shape.lineTo(-0.11, 0.06);
  const hole = new THREE.Path();
  hole.absarc(0, -0.13, 0.065, 0, Math.PI * 2, false);
  shape.holes.push(hole);
  const tabGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 24
  });
  tabGeo.rotateX(-Math.PI / 2);
  const tab = new THREE.Mesh(tabGeo, material);
  tab.position.set(0, LID_Y + 0.018, -0.02);
  tab.rotation.x = -0.04;
  group.add(tab);

  // Rivet
  const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.03, 24), material);
  rivet.position.set(0, LID_Y + 0.012, 0.02);
  group.add(rivet);

  // Score line around the drinking opening
  const score = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 8, 48), material);
  score.rotation.x = Math.PI / 2;
  score.scale.set(1, 1.35, 1);
  score.position.set(0, LID_Y + 0.004, 0.27);
  group.add(score);

  return group;
}

/** Instanced condensation droplets spread over the can body. */
function buildDroplets(count) {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.04,
    transmission: 1,
    thickness: 0.06,
    ior: 1.33,
    transparent: true,
    opacity: 0.85,
    envMapIntensity: 1.6,
    clearcoat: 1
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const outward = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const y = BOTTOM_Y + 0.08 + Math.random() * (BODY_H - 0.16);
    const big = Math.random() < 0.12;
    const s = big ? 0.03 + Math.random() * 0.025 : 0.008 + Math.pow(Math.random(), 2) * 0.022;
    const x = Math.sin(theta) * (R + s * 0.15);
    const z = Math.cos(theta) * (R + s * 0.15);
    dummy.position.set(x, y, z);
    outward.set(x * 2, y, z * 2);
    dummy.lookAt(outward);
    // Big drops sag downward like real condensation runs
    dummy.scale.set(s, s * (big ? 1.7 : 1.1), s * 0.45);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function buildShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ===========================================================================
 * CanStage – one renderer + scene bound to a DOM container
 * ======================================================================== */
export class CanStage {
  /**
   * @param {HTMLElement} container element that receives the WebGL canvas
   * @param {{ glowEl?: HTMLElement, cameraZ?: number, droplets?: number, poster?: (drink: object) => string }} [options]
   *   poster: returns static HTML (an SVG can) used when live 3D is unavailable
   */
  constructor(container, options = {}) {
    this.container = container;
    this.glowEl = options.glowEl || null;
    this.poster = options.poster || null;
    this.failReason = null;
    this.cameraZ = options.cameraZ || 8.4;
    this.enabled = true;
    this.visible = true;
    this.running = false;
    this.failed = false;
    this.userInteracting = false;
    this.idleFactor = 1;
    this.resumeTimer = null;
    this.transition = null;
    this.textureCache = new Map();
    this.requestToken = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rimTarget = new THREE.Color('#c6ff3d');

    const support = getWebGLSupport();
    if (!support.ok) {
      this.fail(support.reason);
      return;
    }
    try {
      this.init(options);
    } catch (err) {
      console.warn('[CanVibe] 3D stage unavailable:', err);
      this.fail('unsupported');
    }
  }

  /** Graceful fallback: a static SVG poster of the can plus a short explanation. */
  fail(reason = 'unsupported', drink = null) {
    this.failed = true;
    this.failReason = reason;
    const note = reason === 'software'
      ? 'Static preview: live 3D is paused because this device has no hardware graphics acceleration.'
      : 'Static preview: live 3D needs WebGL. Try a recent browser or enable hardware acceleration.';
    const art = drink && this.poster
      ? this.poster(drink)
      : '<svg class="h-24 w-24" aria-hidden="true"><use href="#cv-logo"></use></svg>';
    this.container.innerHTML =
      '<div class="poster-frame relative flex h-full w-full items-center justify-center px-6 pb-24 pt-6 text-center">' +
      `<div>${art}</div>` +
      `<p class="absolute inset-x-0 bottom-16 mx-auto max-w-xs rounded-xl bg-white/90 px-3 py-1.5 text-sm text-slate-600 dark:bg-ink-900/85 dark:text-slate-300">${note}</p></div>`;
  }

  init(options) {
    const { container } = this;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);
    container.innerHTML = ''; // remove the static poster shown while Three.js was loading
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');

    // If the GPU drops the context (driver reset, too many tabs) fall back to the poster
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.renderer.setAnimationLoop(null);
      this.fail('unsupported', this.currentDrink);
    });

    // Scene & studio environment reflections
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(this.renderer), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.camera.position.set(0, 0.4, this.cameraZ);

    // Lights: key, fill and a colored rim light that follows the flavor
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 5, 4);
    const fill = new THREE.DirectionalLight(0xbfd7ff, 0.5);
    fill.position.set(-4, 1, 3);
    this.rimLight = new THREE.PointLight(this.rimTarget.clone(), 18, 12, 1.6);
    this.rimLight.position.set(0, 0.6, -2.4);
    this.scene.add(key, fill, this.rimLight, new THREE.AmbientLight(0xffffff, 0.15));

    // Materials
    this.aluminum = new THREE.MeshStandardMaterial({
      color: 0xdfe3e8,
      metalness: 1,
      roughness: 0.22,
      envMapIntensity: 1.25,
      side: THREE.DoubleSide
    });
    this.labelMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.45,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.1
    });

    // Scene graph: canGroup (tilt + levitation) > spinGroup (idle spin) > flipGroup (label transition)
    this.canGroup = new THREE.Group();
    this.canGroup.rotation.z = 0.22;
    this.canGroup.rotation.x = 0.1;
    this.spinGroup = new THREE.Group();
    this.flipGroup = new THREE.Group();
    this.canGroup.add(this.spinGroup);
    this.spinGroup.add(this.flipGroup);
    this.scene.add(this.canGroup);

    // Body: thetaStart = -PI puts label x = width/2 facing the camera
    const bodyGeo = new THREE.CylinderGeometry(R, R, BODY_H, 160, 1, true, -Math.PI, Math.PI * 2);
    this.body = new THREE.Mesh(bodyGeo, this.labelMaterial);
    this.flipGroup.add(this.body);
    this.flipGroup.add(new THREE.Mesh(buildTopGeometry(), this.aluminum));
    this.flipGroup.add(new THREE.Mesh(buildBottomGeometry(), this.aluminum));
    this.flipGroup.add(buildPullTab(this.aluminum));
    this.droplets = buildDroplets(options.droplets || 170);
    this.flipGroup.add(this.droplets);

    // Soft contact shadow
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 2.6),
      new THREE.MeshBasicMaterial({ map: buildShadowTexture(), transparent: true, depthWrite: false })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -2.15;
    this.scene.add(this.shadow);

    // OrbitControls: damping, no zoom (never hijack page scroll), auto-rotate
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.enableZoom = false;
    this.controls.enablePan = false;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = this.reducedMotion ? 0.4 : 1.6;
    this.controls.minPolarAngle = Math.PI * 0.18;
    this.controls.maxPolarAngle = Math.PI * 0.82;
    this.controls.rotateSpeed = 0.9;
    this.controls.target.set(0, 0, 0);

    this.controls.addEventListener('start', () => {
      // Immediately hand full control to the user
      clearTimeout(this.resumeTimer);
      this.userInteracting = true;
      this.idleFactor = 0;
      this.controls.autoRotate = false;
    });
    this.controls.addEventListener('end', () => {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => {
        this.userInteracting = false;
        this.controls.autoRotate = true;
      }, RESUME_DELAY_MS);
    });

    this.clock = new THREE.Clock();
    this.tick = this.tick.bind(this);

    // Resize handling
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    // Only render while on screen
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        this.visible = entries[0].isIntersecting;
        this.updateLoop();
      },
      { threshold: 0.01 }
    );
    this.intersectionObserver.observe(container);
    stages.add(this);
    this.updateLoop();
  }

  resize() {
    if (this.failed) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Pull the camera back on narrow (portrait) stages so the can always fits
    const z = this.camera.aspect < 0.85 ? this.cameraZ / Math.max(this.camera.aspect / 0.85, 0.6) : this.cameraZ;
    this.camera.position.setLength(z);
    this.camera.updateProjectionMatrix();
    if (!this.running) this.renderer.render(this.scene, this.camera);
  }

  /** Called by the router: pause rendering when the view is hidden. */
  setEnabled(enabled) {
    this.enabled = enabled;
    if (enabled) requestAnimationFrame(() => this.resize());
    this.updateLoop();
  }

  updateLoop() {
    if (this.failed || !this.renderer) return;
    const shouldRun = this.enabled && this.visible && !document.hidden;
    if (shouldRun === this.running) return;
    this.running = shouldRun;
    if (shouldRun) this.clock.getDelta();
    this.renderer.setAnimationLoop(shouldRun ? this.tick : null);
  }

  tick() {
    const delta = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // Idle: smooth spin around the tilted axis, eased back in after interaction
    const target = this.userInteracting ? 0 : 1;
    this.idleFactor += (target - this.idleFactor) * Math.min(delta * 2.2, 1);
    const spinSpeed = this.reducedMotion ? 0.12 : 0.45;
    this.spinGroup.rotation.y += spinSpeed * this.idleFactor * delta;

    // Levitation (sine wave) + matching shadow breathing
    const lift = this.reducedMotion ? 0 : Math.sin(t * 1.5) * 0.08;
    this.canGroup.position.y = lift;
    const shadowScale = 1 - lift * 1.4;
    this.shadow.scale.set(shadowScale, shadowScale, 1);
    this.shadow.material.opacity = 0.75 - lift * 2;

    // Label swap transition: full spin with a little "pop"
    if (this.transition) {
      const p = Math.min((performance.now() - this.transition.start) / TRANSITION_MS, 1);
      const e = easeInOutCubic(p);
      this.flipGroup.rotation.y = this.transition.from + e * Math.PI * 2;
      const pop = 1 + Math.sin(p * Math.PI) * 0.06;
      this.flipGroup.scale.setScalar(pop);
      if (!this.transition.swapped && p >= 0.5) {
        this.applyTexture(this.transition.texture);
        this.transition.swapped = true;
      }
      if (p >= 1) {
        this.flipGroup.rotation.y = this.transition.from % (Math.PI * 2);
        this.flipGroup.scale.setScalar(1);
        this.transition = null;
      }
    }

    // Rim light follows flavor color
    this.rimLight.color.lerp(this.rimTarget, Math.min(delta * 3, 1));

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  applyTexture(texture) {
    this.labelMaterial.map = texture;
    this.labelMaterial.needsUpdate = true;
  }

  async getTexture(drink) {
    if (this.textureCache.has(drink.id)) return this.textureCache.get(drink.id);
    const canvas = await createLabelCanvas(drink);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.textureCache.set(drink.id, texture);
    return texture;
  }

  /**
   * Loads a drink onto the can: builds its label, spins the can to swap it
   * and fades the rim light / CSS backlight to the flavor color.
   */
  async setDrink(drink, { animate = true, glow = defaultGlow(drink) } = {}) {
    this.currentDrink = drink;
    if (this.glowEl) this.glowEl.style.backgroundColor = glow;
    if (this.failed) {
      this.fail(this.failReason, drink);
      return;
    }
    const token = ++this.requestToken;
    const texture = await this.getTexture(drink);
    if (token !== this.requestToken) return; // a newer request won the race
    this.rimTarget.set(glow);

    if (!animate || !this.labelMaterial.map || this.reducedMotion) {
      this.applyTexture(texture);
      if (!this.running) this.renderer.render(this.scene, this.camera);
      return;
    }
    this.transition = {
      start: performance.now(),
      from: this.flipGroup.rotation.y,
      texture,
      swapped: false
    };
  }

  dispose() {
    if (this.failed) return;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    this.controls.dispose();
    this.textureCache.forEach((t) => t.dispose());
    this.envTexture.dispose();
    this.renderer.dispose();
    stages.delete(this);
  }
}

