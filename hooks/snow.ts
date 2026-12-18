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

// El motor da la caja en fracciones de la ventana, pero no siempre sirve:
// - mientras hay una tarjeta encima del prompt (la de "siguiente paso", por
//   ejemplo) la da como no válida;
// - al reescalar, a veces no la vuelve a medir, y la fracción vieja aplicada al
//   tamaño nuevo deja la nieve y la mascota a otra altura.
// Así que guardamos la última caja válida junto con el tamaño de la ventana de
// entonces, y la mantenemos anclada abajo y a la derecha (como la caja de
// verdad) hasta que llegue otra válida.
// texel 0 = (izquierda, derecha, arriba, -) en puntos; 1 = la caja guardada; 2 = el tamaño de entonces
const frameBox: Buffer = buffer({ size: [3, 1], float: 32, filter: 'nearest' }, p => {
  const oldC = frameBox.at(vec2(1, 0))
  const oldS = frameBox.at(vec2(2, 0))
  const ok = valid()
  const have = oldS.x >= 1
  const moved = abs(oldC.x - composer.x) + abs(oldC.y - composer.z) + abs(oldC.z - composer.w) > 0.00001
  const changed = ok && (!have || moved)
  const kc = changed ? vec4(composer.x, composer.z, composer.w, 0) : oldC
  const ks = changed ? vec4(size.x, size.y, 0, 0) : oldS
  const known = ok || have
  // sin ninguna medida todavía: una caja típica, en puntos, abajo a la derecha
  const right = known ? clamp(size.x - (1 - kc.y) * ks.x, min(160, size.x), size.x - 6) : size.x - 16
  const left = known ? clamp(right - (kc.y - kc.x) * ks.x, 0, max(right - 120, 0)) : max(right - 720, 0)
  const top = known ? clamp(kc.z * ks.y, 16, max(size.y - 150, 16)) : min(84, max(size.y - 150, 16))
  return p.cell.x < 0.5 ? vec4(left, right, top, 0) : p.cell.x < 1.5 ? kc : ks
})
const box0 = () => frameBox.at(vec2(0, 0))

const PILE = 30 // altura máxima del montón, en puntos
const U = 5 // un "píxel" de la mascota, en puntos (las filas miden 2U: como en la terminal)
const SEG = 5 // cada acción dura 5 s

const hash = (n: number) => fract(sin(n * 12.9898) * 43758.5453)
const homeX = () => box0().y - 62
const leftX = () => box0().x + 70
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
  const b = box0()
  const xpt = mix(b.x, b.y, u)
  let h = heights.at(p.cell).x
  const gust = 0.55 + 0.45 * hash(floor(u * 40) + floor(time * 1.5) * 0.37)
  h = min(h + dt * 0.012 * gust, 1)
  // la pala limpia lo que pisa
  if (sweepNow() && segT() < 3.3 && abs(xpt - mascotX()) < 120) {
    h = 0
  }
  // el ratón aparta la nieve
  const top = b.z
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
  const b = box0()
  const top = b.z
  const left = b.x
  const right = b.y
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
  const b = box0()
  const top = b.z
  const left = b.x
  const right = b.y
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
    const hgt = hAt(u) * smoothstep(0, 22, x - left) * smoothstep(0, 22, right - x)
    const surf = top + hgt + 1.7 * sin(x * 0.13)
    const a = clamp((surf - y) / px + 0.5, 0, 1) * smoothstep(0.4, 2.2, hgt)
    const shade = clamp((y - top) / PILE, 0, 1)
    c = over(c, vec3(mix(vec3(0.76, 0.86, 0.97), vec3(1, 1, 1), shade)), a * 0.97)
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

  const sitting = asleep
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

  if (abs(x - ox) < 52 && y > ground - 2 && y < ground + 118) {
    // naranja: patas, brazos y cuerpo, todo en una sola mezcla
    let aO = cellU(working ? 5 : 3, 15, 2 * U, 10 * U)
    if (!sitting) {
      for (const leg of [4, 6, 11, 13]) {
        const lift = moving > 0.5 ? mod(leg + step, 2) * 3 : dancing ? mod(leg + floor(time * 4), 2) * 3 : 0
        const lg = leg + (working && leg < 9 ? 1 : 0)
        aO = max(aO, cellU(lg, lg + 1, lift, 2 * U))
      }
    }
    const typing = working ? mod(floor(time * 11), 2) * 3 : 0
    const typing2 = working ? 3 - typing : 0
    const leftUp = waving ? 2 + mod(floor(time * 5), 2) * 2 * U : dancing ? (sway < 0 ? 2 * U : 0) : windup ? 2 * U : 0
    const rightUp = dancing ? (sway > 0 ? 2 * U : 0) : 0
    aO = max(aO, cellU(1, 3, 4 * U + leftUp - typing, 6 * U + leftUp - typing) * (working ? 0 : 1))
    aO = max(aO, cellU(15, 17, 4 * U + rightUp - typing2, 6 * U + rightUp - typing2) * (working ? 0 : 1))
    c = over(c, orange, aO)
    if (working) {
      // lateral en sombra y el brazo que teclea, alargado hacia el portátil
      const side = vec3(0.7, 0.37, 0.27)
      c = over(c, side, max(cellU(3, 5, 2 * U, 10 * U), cellU(1, 3, 3 * U - typing, 4.6 * U - typing)))
    }

    // ojos: huecos verticales; miran al ratón, parpadean, se cierran al dormir
    const blink = mod(time, 4.3) < 0.13 || asleep
    const lookingAround = idle && abs(act - 0) < 0.5
    const eyeDx = lookingAround ? (t < 1.5 ? -0.8 : t < 3 ? 0.8 : 0) : working ? -0.8 : lookX * 0.8 * face
    const eyeDy = working ? -3 : lookingAround ? 0 : lookY * 3
    const eyeH = blink ? 2 : 2 * U
    const ey0 = 6 * U + eyeDy + (blink ? 1 : 0)
    const eL = working ? 6.5 : 5
    const eR = working ? 11 : 12
    c = over(c, dark, max(cellU(eL + eyeDx, eL + 1 + eyeDx, ey0, ey0 + eyeH), cellU(eR + eyeDx, eR + 1 + eyeDx, ey0, ey0 + eyeH)))

    // gorro de Papá Noel suave: cono curvo que cae hacia un lado, ribete y pompón redondos
    const hy = qy - 10 * U
    const hx = qx + shakeX
    const soft = (d: number) => clamp(0.5 - d * ipx, 0, 1)
    const sag = asleep ? 1 : 0
    const tipDrop = 12 * sag
    const ht = clamp((hy - 6) / 46, 0, 1)
    const drift = (22 + 6 * sag) * ht * ht
    const halfW = mix(31, 3.5, ht)
    const coneD = max(abs(hx - drift) - halfW, max(6 - hy, hy - (52 - tipDrop * ht)))
    c = over(c, red, soft(coneD))
    // ribete blanco con esquinas redondas
    const bq = vec2(abs(hx) - 33, abs(hy - 5) - 1.5)
    const brimD = length(vec2(max(bq, 0))) + min(max(bq.x, bq.y), 0) - 5
    // pompón que se balancea
    const sw = idle ? 2 * sin(time * 2.2) : 0
    const pomD = length(vec2(hx - (24 + 6 * sag + sw), hy - (53 - tipDrop))) - 7.5
    // nieve acumulada encima del cono
    const lump = hatSnow * 4.5
    const onSlope = hx - drift < 0 && hy > 13 && hy < 50 - tipDrop * ht ? 1 : 0
    const snowD = hatSnow > 0.05 && onSlope > 0.5 ? max(-coneD, coneD - lump) : 99
    c = over(c, white, soft(min(min(brimD, pomD), snowD)))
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

    // bola de nieve: redonda, hace un arco y se deshace al caer en el suelo
    if (throwing && t > 1.4 && t < 3.1 && qx < 10 && qx > -330 && qy > -10 && qy < 130) {
      const s = clamp((t - 1.4) / 1.25, 0, 1)
      const bx = -45 - s * 250
      const by = mix(38, 5, s) + 70 * sin(PI * s)
      if (t < 2.65) {
        c = over(c, white, clamp(0.5 - (length(vec2(qx - bx, qy - by)) - 5.5) * ipx, 0, 1))
      } else {
        const f = clamp((t - 2.65) / 0.45, 0, 1)
        for (const k of [0, 1]) {
          const a = PI * (0.25 + k * 0.5)
          const cx = bx + 26 * f * sin(a - PI / 2) * -1
          const cy = 4 + 18 * f * sin(a) - 30 * f * f
          c = over(c, white, clamp(0.5 - (length(vec2(qx - cx, qy - max(cy, 1))) - 2.6) * ipx, 0, 1) * (1 - f))
        }
      }
    }

    // trabajando: portátil delante y puntos de "escribiendo"
    if (working && qx > -90 && qx < 80 && qy > -4 && qy < 70) {
      // portátil de perfil a su izquierda: base plana y tapa en escalera,
      // con el brillo de la pantalla del lado de Clawd
      const lap = vec3(0.56, 0.58, 0.63)
      let aL = cellU(-3, 1, 0, 0.8 * U)
      for (const k of [0, 1, 2, 3]) {
        aL = max(aL, cellU(-3 - k * 0.8, -2.2 - k * 0.8, 0.8 * U + k * U, 1.8 * U + k * U))
      }
      c = over(c, lap, aL)
      const glow = 0.5 + 0.5 * mod(floor(time * 3), 2)
      let aG = 0
      for (const k of [1, 2]) {
        aG = max(aG, cellU(-2.2 - k * 0.8, -2 - k * 0.8, 0.8 * U + k * U, 1.8 * U + k * U))
      }
      c = over(c, vec3(orange), aG * glow)
      for (const k of [0, 1, 2]) {
        const on = mod(floor(time * 3) - k, 3) < 0.5 ? 1 : 0.35
        c = over(c, vec3(white * on), cellU(17 + k * 2, 18 + k * 2, 12 * U, 13 * U) * on)
      }
    }

    // dormido: zetas de píxeles que suben
    if (asleep && qx > 20 && qx < 115 && qy > 50 && qy < 150) {
      for (const k of [0]) {
        const f = fract(time * 0.45 + k)
        const zs = 0.6 + f * 0.6
        const zx = 16 + f * 6
        const zy = 12 * U + f * 70
        const zc = (g0: number, g1: number, y0: number, y1: number) =>
          box(qx, qy, G(zx + g0 * zs), G(zx + g1 * zs), zy + y0 * zs * U * 0.6, zy + y1 * zs * U * 0.6)
        const za = (1 - f) * smoothstep(0, 0.15, f)
        // Z de verdad: barra arriba, diagonal de tres bloques y barra abajo
        const zA = max(max(zc(0, 3, 4, 5), zc(0, 3, 0, 1)), max(zc(2, 3, 3, 4), max(zc(1, 2, 2, 3), zc(0, 1, 1, 2))))
        c = over(c, white, zA * za)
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
  { count: 1, instances: 150, cover: 2, draw: 'points' },
  (v, i) => {
    const r1 = hash(i * 1.7 + 3)
    const r2 = hash(i * 3.1 + 7)
    const r3 = hash(i * 5.3 + 1)
    const speed = 24 + r2 * 46
    const b = box0()
    const top = b.z
    // la fase depende solo del tiempo: al cambiar el alto de la ventana los copos
    // se estiran con ella en vez de saltar a otro sitio
    const y = size.y + 8 - fract(time * speed / 900 + r3 * 1.3) * (size.y + 16)
    let x = r1 * size.x + sin(time * (0.6 + r3) + r3 * 6.28) * (8 + r2 * 14)
    for (const q of pointers) {
      const d = vec2(x - q.at.x, y - q.at.y)
      x = x + sign(d.x) * smoothstep(110, 0, length(d)) * 60
    }
    const landed = x > b.x && x < b.y && y < top + 6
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

export default shader({ fps: 60, passes: [frameBox, heights, state, scene, flakes] })
