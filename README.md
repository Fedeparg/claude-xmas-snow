# ❄️ xmas-snow: un mod navideño para Claude Code

Convierte la app de escritorio de Claude Code en una escena de Navidad, dibujada en la GPU:

- **Nieve fina** que cae por toda la ventana y esquiva el cursor.
- **Nieve que se acumula** sobre la caja del prompt (y la apartas pasando el ratón por encima).
- **Clawd**, la mascota en pixel art, con gorro de Papá Noel encima de la caja del prompt:
  - en reposo mira a los lados, saluda, salta, baila, pasea y lanza bolas de nieve;
  - se sacude la nieve del gorro y, cuando hay mucha, sale con la pala a limpiarla;
  - mientras Claude trabaja, se sienta con su portátil;
  - si llevas un rato sin hacer nada, se queda dormido (y se despierta si le acercas el ratón);
  - te sigue con la mirada y salta si le haces clic.

`/nieve` lo apaga y lo vuelve a encender.

## Instalación

En una sesión de Claude Code en la terminal:

```
/plugin install xmas-snow --marketplace Fedeparg/claude-xmas-snow
```

Responde `y` para añadir el marketplace y elige el ámbito (el de usuario es el primero).

Desde una shell:

```
claude plugin install xmas-snow --marketplace Fedeparg/claude-xmas-snow
```

En la app de escritorio, donde `/plugin` no funciona: pulsa **+** junto a la caja del prompt → **Plugins** → **Add marketplace** con `Fedeparg/claude-xmas-snow` → **Add plugin**.

## Notas

- La escena se ve en la app de escritorio (y el fondo en la móvil); la terminal no dibuja fondos.
- Con "reducir movimiento" activado, o en GPUs que no pueden con el shader, se ven copos quietos.
- El mod deja los paneles de la app casi transparentes para que se vea la escena detrás.
