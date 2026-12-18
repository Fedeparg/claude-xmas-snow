import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

const enabled = atom({ plugin: 'xmas-snow', key: 'enabled' } as const, true)

// Imagen de reserva (sin shader o con movimiento reducido): copos quietos.
function buildStill(): string {
  let s = 7
  const r = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x7fffffff
  }
  let out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">'
  for (let i = 0; i < 60; i++) {
    out += `<circle cx="${Math.round(r() * 1000)}" cy="${Math.round(r() * 1000)}" r="${(1.5 + r() * 3).toFixed(1)}" fill="#bcd8f8" fill-opacity="${(0.3 + r() * 0.4).toFixed(2)}"/>`
  }
  return out + '</svg>'
}
const STILL = buildStill()

// Se duerme tras 3 minutos sin que pase nada en la sesión.
const SLEEP_MS = 3 * 60 * 1000

let working = 0
let sleep = 0
let lastActive = 0

async function wake($: EngineInterface, isWorking: number) {
  lastActive = await $.clock.now()
  if (working !== isWorking || sleep !== 0) {
    working = isWorking
    sleep = 0
    $.ui.invalidate('ui.render')
  }
}

// El tema pone la escena detrás de la conversación y deja los paneles casi
// transparentes para que se vea la nieve. Apagar la nieve lo quita entero, así
// que los mensajes y la caja del prompt vuelven a su aspecto normal.
async function applyTheme($: EngineInterface, on: boolean) {
  try {
    if (on) {
      await $.theme.set({ backdrop: { scene: 'xmas-snow', glass: { blur: 0, opacity: 0.12 } } })
    } else {
      await $.theme.clear()
    }
  } catch {
    // un build sin escenas
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    lastActive = await $.clock.now()
    $.clock.every(15000, async () => {
      const idle = (await $.clock.now()) - lastActive > SLEEP_MS && working === 0
      const want = idle ? 1 : 0
      if (want !== sleep) {
        sleep = want
        $.ui.invalidate('ui.render')
      }
    })
    await $.command.register({
      name: 'nieve',
      description: 'Enciende o apaga la nieve navideña y la mascota',
    })
    if (await read($, enabled)) await applyTheme($, true)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await wake($, 1).catch(() => undefined)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    await wake($, 1)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    await wake($, 0)
    return next(e)
  })

  on('command.run', { command: 'nieve' }, async $ => {
    const now = !(await read($, enabled))
    await update($, enabled, () => now)
    await applyTheme($, now)

    return { text: now ? 'Nieve encendida.' : 'Nieve apagada. /nieve la vuelve a encender.' }
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.props.scene !== 'xmas-snow' || !(await read($, enabled))) {
      return next(e)
    }
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)

    return (
      <Shader module="./snow.ts" values={{ working, sleep }}>
        <Svg source={STILL} alt="Nieve" />
      </Shader>
    )
  })
}
