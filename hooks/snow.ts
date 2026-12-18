import {
  PI, abs, buffer, clamp, composer, dt, floor, fract, length, max, min, mix, mod,
  picture, pointers, shader, shapes, sign, sin, size, smoothstep, time, values,
  vec2, vec3, vec4,
} from 'claude-code/shader'
import type { Buffer } from 'claude-code/shader'

// Lo que el mod le cuenta al shader: si Claude está trabajando y si llevas un
// rato sin hacer nada (entonces se duerme).
const V = values({ working: [0, 1], sleep: [0, 1] })

// ---------------------------------------------------------------------------
// Dónde está la barra del prompt (el motor la da en 0..1, y hacia arriba).
const valid = () => composer.z - composer.x > 0.05 && composer.w > composer.y
const CL = () => (valid() ? composer.x : 0.23)
const CR = () => (valid() ? composer.z : 0.965)
const CT = () => (valid() ? composer.w : 0.175)

const PILE = 30 // altura máxima del montón, en puntos
const U = 5 // un "píxel" de la mascota, en puntos (las filas miden 2U: como en la terminal)
const SEG = 5 // cada acción dura 5 s

const hash = (n: number) => fract(sin(n * 12.9898) * 43758.5453)
const homeX = () => CR() * size.x - 62
const leftX = () => CL() * size.x + 70
const seg = () => floor(time / SEG)
const segT = () => time - seg() * SEG
const busy = () => V.working > 0.5 || V.sleep > 0.5
const sweepNow = () => abs(mod(seg(), 18) - 17) < 0.5 && !busy()
// 0 mirar, 1 saludar, 2 saltar, 3 bailar, 4 pasear, 5 bola de nieve
const action = () => floor(hash(seg() * 7.13 + 1.1) * 5.999)
const strolling = () => abs(action() - 4) < 0.5 && !busy() && !sweepNow()

const mascotX = () => {
  const t = segT()
  const h = homeX()
  const sweepX = mix(mix(h, leftX(), clamp(t / 1.9, 0, 1)), h, clamp((t - 2.2) / 1.1, 0, 1))
  const strollX = h - 90 * sin(PI * clamp(t / 4.6, 0, 1))
  return sweepNow() ? sweepX : strolling() ? strollX : h
}

// ---------------------------------------------------------------------------
// Alturas de la nieve a lo largo de la barra: una columna por texel.
const heights: Buffer = buffer({ size: [512, 1], float: 32, filter: 'nearest' }, p => {
  const u = p.uv.x
  const xpt = mix(CL(), CR(), u) * size.x
  let h = heights.at(p.cell).x
  const gust = 0.55 + 0.45 * hash(floor(u * 40) + floor(time * 1.5) * 0.37)
  h = min(h + dt * 0.012 * gust, 1)
  // la pala limpia lo que pisa
  if (sweepNow() && segT() < 3.3 && abs(xpt - mascotX()) < 120) {
    h = 0
  }
  // el ratón aparta la nieve
  const top = CT() * size.y
  for (const q of pointers) {
    if (q.at.y > top - 30 && q.at.y < top + 70) {
      h = h * (1 - smoothstep(55, 0, abs(xpt - q.at.x)) * clamp(dt * 9, 0, 1))
    }
  }
  return vec4(h, 0, 0, 1)
})

// ---------------------------------------------------------------------------
// Estado de la mascota, calculado una vez por fotograma en dos texels:
// 0 = (x, suelo, cerca del ratón, clic), 1 = (mirada x, mirada y, -, -)
const state: Buffer = buffer({ size: [2, 1], float: 32, filter: 'nearest' }, p => {
  const top = CT() * size.y
  const left = CL() * size.x
  const right = CR() * size.x
  const mx = mascotX()
  const um = clamp((mx - left) / (right - left), 0, 1) * 511
  const g0 = floor(um)
  const ground = top + mix(heights.at(vec2(g0, 0)).x, heights.at(vec2(g0 + 1, 0)).x, um - g0) * PILE
  let lookX = 0
  let lookY = 0
  let near = 0
  let poke = 0
  for (const q of pointers) {
    if (q.gone < 0.01) {
      const d = vec2(q.at.x - mx, q.at.y - (ground + 35))
      lookX = clamp(d.x / 220, -1, 1)
      lookY = clamp(d.y / 220, -1, 1)
      near = max(near, smoothstep(170, 90, length(d)))
      if (q.down > 0.5 && q.age < 0.75 && length(d) < 70) {
        const a = q.age / 0.75
        poke = 4 * a * (1 - a)
      }
    }
  }
  return p.cell.x < 0.5 ? vec4(mx, ground, near, poke) : vec4(lookX, lookY, 0, 1)
})

const scene = picture(p => {
  const x = p.point.x
  const y = p.point.y
  const px = p.px
  const top = CT() * size.y
  const left = CL() * size.x
  const right = CR() * size.x
  const over = (c: vec4, rgb: vec3, a: number) => vec4(c * (1 - a) + vec4(rgb * a, a))
  // rectángulo de bordes vivos (x0..x1, y0..y1) con antialias de un píxel
  const ipx = 1 / px
  const box = (lx: number, ly: number, x0: number, x1: number, y0: number, y1: number) =>
    clamp(min(lx - x0, x1 - lx) * ipx + 0.5, 0, 1) * clamp(min(ly - y0, y1 - ly) * ipx + 0.5, 0, 1)
  const hAt = (u: number) => {
    const col = clamp(u, 0, 1) * 511
    const c0 = floor(col)
    return mix(heights.at(vec2(c0, 0)).x, heights.at(vec2(c0 + 1, 0)).x, col - c0) * PILE
  }

  let c = vec4(0)

  // ---------------- el montón de nieve ----------------
  if (y > top - 4 && y < top + PILE + 6 && x > left && x < right) {
    const u = (x - left) / (right - left)
    const hgt = hAt(u)
    const surf = top + hgt + 1.4 * sin(x * 0.13) + 0.9 * sin(x * 0.41)
    const a = clamp((surf - y) / px + 0.5, 0, 1) * smoothstep(0.4, 2.2, hgt)
    const shade = clamp((y - top) / PILE, 0, 1)
    // brillos sueltos en la superficie
    const glint = smoothstep(0.985, 1, hash(floor(x * 0.5) + floor(time * 3) * 13.1)) * smoothstep(3, 0, abs(y - surf + 2))
    c = over(c, vec3(mix(vec3(0.76, 0.86, 0.97), vec3(1, 1, 1), shade) + glint * 0.4), a * 0.97)
  }

  // ---------------- la mascota ----------------
  const s0 = state.at(vec2(0, 0))
  const s1 = state.at(vec2(1, 0))
  const mx = s0.x
  const ground = s0.y
  const near = s0.z
  const poke = s0.w
  const lookX = s1.x
  const lookY = s1.y
  const t = segT()
  const act = action()
  const sweeping = sweepNow()
  const strolling2 = strolling()
  const working = V.working > 0.5
  const asleep = V.sleep > 0.5 && !working && near < 0.5
  const idle = !working && !asleep && !sweeping

  // mirando a la izquierda (1) o a la derecha (-1)
  const face = sweeping ? (t < 2.2 ? 1 : -1) : strolling2 ? (t < 2.3 ? 1 : -1) : 1
  const moving = sweeping && t < 3.3 ? 1 : strolling2 && t < 4.6 ? 1 : 0
  const step = floor(time * (sweeping ? 10 : 6))
  const odd = mod(step, 2)

  // saltos (en escalones de 2 puntos, para que sea "de píxel")
  const hopT = (t - 0.5) / 1.0
  const hopping = idle && abs(act - 2) < 0.5 && t > 0.5 && t < 3.5
  const hop = hopping ? 4 * fract(hopT) * (1 - fract(hopT)) * 20 : 0
  const jump = floor((hop + poke * 22 + (moving > 0.5 ? odd * 2 : 0)) / 2) * 2

  // bailar: vaivén de un píxel
  const dancing = idle && abs(act - 3) < 0.5 && t < 4.5
  const sway = dancing ? (mod(floor(time * 4), 2) * 2 - 1) * U : 0

  // nieve en el gorro y sacudida
  const hm = mod(time, 31)
  const hatSnow = hm < 27.5 ? clamp(hm / 24, 0, 1) : hm < 29 ? 1 : 0
  const shaking = hm >= 27.5 && hm < 29 && !asleep && !working
  const shakeX = shaking ? (mod(floor(time * 14), 2) * 2 - 1) * 2 : 0

  const sitting = working || asleep
  const sit = sitting ? -2 * U : 0
  const breathe = asleep ? mod(floor(time * 0.8), 2) : 0

  const ox = mx + sway + shakeX
  const oy = ground + jump + sit + breathe
  const qx = (x - ox) * face
  const qy = y - oy
  const orange = vec3(0.843, 0.467, 0.341)
  const dark = vec3(0.12, 0.09, 0.08)
  const white = vec3(0.97, 0.98, 1)
  const red = vec3(0.8, 0.16, 0.14)

  const waving = idle && abs(act - 1) < 0.5 && t > 0.4 && t < 4.2
  const throwing = idle && abs(act - 5) < 0.5
  const windup = throwing && t > 0.7 && t < 1.4

  // columna de la cuadrícula a puntos (centro en la columna 9)
  const G = (g: number) => (g - 9) * U
  const cellU = (g0: number, g1: number, y0: number, y1: number) => box(qx, qy, G(g0), G(g1), y0, y1)

  if (abs(x - ox) < 64 && y > ground - 22 && y < ground + 125) {
    // naranja: patas, brazos y cuerpo, todo en una sola mezcla
    let aO = cellU(3, 15, 2 * U, 10 * U)
    if (!sitting) {
      for (const leg of [4, 6, 11, 13]) {
        const lift = moving > 0.5 ? mod(leg + step, 2) * 3 : dancing ? mod(leg + floor(time * 4), 2) * 3 : 0
        aO = max(aO, cellU(leg, leg + 1, lift, 2 * U))
      }
    }
    const typing = working ? mod(floor(time * 11), 2) * 3 : 0
    const typing2 = working ? 3 - typing : 0
    const leftUp = waving ? 2 + mod(floor(time * 5), 2) * 2 * U : dancing ? (sway < 0 ? 2 * U : 0) : windup ? 2 * U : 0
    const rightUp = dancing ? (sway > 0 ? 2 * U : 0) : 0
    aO = max(aO, cellU(1, 3, 4 * U + leftUp - typing, 6 * U + leftUp - typing))
    aO = max(aO, cellU(15, 17, 4 * U + rightUp - typing2, 6 * U + rightUp - typing2))
    c = over(c, orange, aO)

    // ojos: huecos verticales; miran al ratón, parpadean, se cierran al dormir
    const blink = mod(time, 4.3) < 0.13 || asleep
    const lookingAround = idle && abs(act - 0) < 0.5
    const eyeDx = lookingAround ? (t < 1.5 ? -0.8 : t < 3 ? 0.8 : 0) : working ? 0 : lookX * 0.8 * face
    const eyeDy = working ? -3 : lookingAround ? 0 : lookY * 3
    const eyeH = blink ? 2 : 2 * U
    const ey0 = 6 * U + eyeDy + (blink ? 1 : 0)
    c = over(c, dark, max(cellU(5 + eyeDx, 6 + eyeDx, ey0, ey0 + eyeH), cellU(12 + eyeDx, 13 + eyeDx, ey0, ey0 + eyeH)))

    // gorro de Papá Noel, de píxeles cuadrados (filas de U)
    const hy = qy - 10 * U
    const hx = qx + shakeX
    const sag = asleep ? 1 : 0
    const pom = idle ? mod(floor(time * 1.5), 2) : 0
    const hcell = (g0: number, g1: number, r0: number, r1: number) => box(hx, hy, G(g0), G(g1), r0 * U, r1 * U)
    let aR = hcell(4, 14, 2, 4)
    aR = max(aR, hcell(6, 14, 4, 6))
    aR = max(aR, hcell(8, 14, 6, 8 - sag))
    aR = max(aR, hcell(10 + sag, 15, 8 - sag, 9 - sag))
    aR = max(aR, hcell(12 + sag, 16 + sag, 9 - 2 * sag, 10 - 2 * sag))
    c = over(c, red, aR)
    let aW = hcell(2, 16, 0, 2)
    aW = max(aW, hcell(15 + pom + sag, 18 + pom + sag, 8 - 2 * sag, 11 - 2 * sag))
    // nieve acumulada en el gorro
    aW = max(aW, hcell(6, 6 + floor(hatSnow * 4), 6, 7) * step01(hatSnow, 0.15))
    aW = max(aW, hcell(9, 9 + floor(hatSnow * 3), 8, 9) * step01(hatSnow, 0.5))
    c = over(c, white, aW)
  }

  // las partes que salen del cuerpo, cada una en su caja
  {
    // pala: mango en escalera y hoja gris; tira nieve al barrer
    if (sweeping && t < 3.3 && abs(qx + 78) < 66 && qy > -6 && qy < 80) {
      for (const k of [0, 1, 2, 3]) {
        c = over(c, vec3(0.55, 0.35, 0.17), cellU(0 - k, 1 - k, 4.5 * U - k * U, 5.5 * U - k * U))
      }
      c = over(c, vec3(0.62, 0.66, 0.71), cellU(-8, -3, 0, U * 1.4))
      for (const k of [0, 1, 2, 3]) {
        const f = fract(time * 2.8 + k / 4)
        const sx = -9 - f * 9 - k * 0.6
        const sy = 4 + 40 * sin(f * PI) * (0.5 + hash(k + 2))
        c = over(c, white, cellU(sx, sx + 1, sy, sy + U) * (1 - f))
      }
    }

    // bola de nieve
    if (throwing && t > 1.4 && t < 2.7 && qx < 0 && qx > -260 && qy > 20 && qy < 110) {
      const s = (t - 1.4) / 1.3
      const bx = -1 - s * 46
      const by = 6 * U + 90 * sin(PI * s) * 0.6
      c = over(c, white, cellU(bx, bx + 2, by, by + 2 * U))
    }

    // trabajando: portátil delante y puntos de "escribiendo"
    if (working && abs(qx) < 80 && qy > 6 && qy < 70) {
      // sentado, el suelo queda en qy = 2U: tapa del portátil vista por detrás
      c = over(c, vec3(0.24, 0.26, 0.3), cellU(4, 14, 2 * U, 2 * U + 22))
      c = over(c, vec3(0.42, 0.44, 0.5), cellU(3, 15, 2 * U, 2 * U + 2))
      const glow = 0.6 + 0.4 * mod(floor(time * 2), 2)
      c = over(c, vec3(orange * glow), cellU(8, 10, 2 * U + 9, 2 * U + 14))
      for (const k of [0, 1, 2]) {
        const on = mod(floor(time * 3) - k, 3) < 0.5 ? 1 : 0.35
        c = over(c, vec3(white * on), cellU(17 + k * 2, 18 + k * 2, 12 * U, 13 * U) * on)
      }
    }

    // dormido: zetas de píxeles que suben
    if (asleep && qx > 20 && qx < 115 && qy > 50 && qy < 150) {
      for (const k of [0, 1]) {
        const f = fract(time * 0.33 + k / 2)
        const zs = 0.6 + f * 0.6
        const zx = 16 + f * 6
        const zy = 12 * U + f * 70
        const zc = (g0: number, g1: number, y0: number, y1: number) =>
          box(qx, qy, G(zx + g0 * zs), G(zx + g1 * zs), zy + y0 * zs * U, zy + y1 * zs * U)
        const za = (1 - f) * smoothstep(0, 0.15, f)
        c = over(c, white, zc(0, 3, 2, 3) * za)
        c = over(c, white, zc(1, 2, 1, 2) * za)
        c = over(c, white, zc(0, 3, 0, 1) * za)
      }
    }
  }
  return c
})

// 0 por debajo del umbral, 1 desde él
function step01(v: number, edge: number) {
  return v >= edge ? 1 : 0
}

// ---------------------------------------------------------------------------
// Copos finos que caen, esquivan el ratón y se posan sobre la barra.
const flakes = shapes(
  { count: 1, instances: 180, cover: 2, draw: 'points' },
  (v, i) => {
    const r1 = hash(i * 1.7 + 3)
    const r2 = hash(i * 3.1 + 7)
    const r3 = hash(i * 5.3 + 1)
    const speed = 24 + r2 * 46
    const top = CT() * size.y
    const y = size.y + 8 - mod(time * speed + r3 * size.y * 1.3, size.y + 16)
    let x = r1 * size.x + sin(time * (0.6 + r3) + r3 * 6.28) * (8 + r2 * 14)
    for (const q of pointers) {
      const d = vec2(x - q.at.x, y - q.at.y)
      x = x + sign(d.x) * smoothstep(110, 0, length(d)) * 60
    }
    const landed = x > CL() * size.x && x < CR() * size.x && y < top + 6
    return {
      at: vec4(x / size.x * 2 - 1, y / size.y * 2 - 1, 0, 1),
      size: 1.6 + r2 * r2 * 4.4,
      hide: landed,
    }
  },
  spot => {
    const d = length(spot.coord - 0.5) * 2
    const a = (1 - smoothstep(0.3, 1, d)) * 0.9
    return vec4(vec3(0.94, 0.97, 1) * a, a)
  },
)

export default shader({ fps: 60, passes: [heights, state, scene, flakes] })
