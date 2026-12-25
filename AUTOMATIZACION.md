# Automatización y asistentes de IA

CircuitLab Studio se puede manejar con comandos además de con el mouse, ya sea desde un asistente como Claude, desde un guion o desde otro programa. Cada comando hace lo mismo que un control de la interfaz y usa el mismo código. En la lista, cada comando indica qué control es o qué le falta a la interfaz.

La automatización está apagada por defecto. Se enciende al iniciar CircuitLab Studio con una de estas opciones.

| Opción | Para qué |
|---|---|
| `--mcp` | Servidor MCP para Claude u otro asistente, por la entrada y salida estándar |
| `--automation` | Servidor local para comandos en vivo, con token |
| `--automation-port=9900` | El mismo servidor, en un puerto fijo |
| `--automation-script=plan.json` | Ejecuta una lista de comandos, guarda el resultado y cierra |
| `--automation-out=resultado.json` | Dónde guardar ese resultado |
| `--hidden` | Trabaja sin mostrar la ventana |
| `--user-data-dir=carpeta` | Usa otro perfil, por ejemplo para pruebas |

## Conectar Claude u otro asistente (MCP)

En **Ayuda → Conectar un asistente (MCP)…**, CircuitLab Studio muestra la configuración exacta para esta instalación y la copia al portapapeles. Tiene esta forma:

```json
{
  "mcpServers": {
    "circuitlab": {
      "command": "C:\\Users\\…\\Programs\\CircuitLab Studio\\CircuitLab Studio.exe",
      "args": ["C:\\Users\\…\\Programs\\CircuitLab Studio\\resources\\app.asar.unpacked\\desktop\\mcp.cjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

También funciona la forma corta `"command": "…\\CircuitLab Studio.exe", "args": ["--mcp"]`. Esa forma deja una línea vacía al comienzo de la salida, que la mayoría de los clientes descarta con un aviso en su registro.

El asistente recibe cinco herramientas:

- `circuitlab_commands`: lista los comandos con sus parámetros. Con `detail: true` agrega el control de la interfaz de cada uno.
- `circuitlab_run`: ejecuta un comando.
- `circuitlab_batch`: ejecuta varios en orden y responde solo cuántos corrió y cuáles fallaron. Con `details: true` devuelve cada resultado.
- `circuitlab_script`: ejecuta un plan guardado en un archivo `.json`, con el formato de `--automation-script`, y responde igual que la anterior.
- `circuitlab_capture`: devuelve una imagen de la ventana, para ver el esquema o el osciloscopio.

Si CircuitLab Studio está abierto, el asistente usa esa ventana y aparece un aviso. Si no está abierto, lo abre.

### Cuidar los tokens

Las respuestas del MCP están pensadas para gastar poco:

- **JSON compacto, con tope:** cada respuesta tiene como máximo unos 10.000 tokens. Si algo es más largo, se recorta la lista más grande y la respuesta lo avisa.
- **Pedir solo lo necesario:** `schematic.parts` y `schematic.netlist` aceptan `refs` y `limit`; `simulation.run` acepta `signals`, `refs` y `points`.
- **Imágenes aparte:** una captura va por `circuitlab_capture`, no como texto en base64.
- **Secuencias largas en un plan:** conviene escribir el plan en un archivo con un programa corto y ejecutarlo con `circuitlab_script`.

## Servidor local

Con `--automation`, CircuitLab Studio escucha solo en `127.0.0.1` y escribe la dirección y un token en `automation.json`, dentro de su perfil (`%APPDATA%\CircuitLab Desktop`). Rechaza los pedidos sin ese token y los que vienen de páginas web. El archivo se borra al cerrar.

- `GET /commands`: la lista de comandos.
- `POST /run` con `{"command": "simulation.run", "args": {}}`: ejecuta uno.
- `POST /batch` con `{"commands": [ … ], "continueOnError": false}`: ejecuta varios y se detiene en el primer error.

Cada respuesta es `{"ok": true, "result": …}` o `{"ok": false, "error": "…"}`.

```bash
curl -s -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d "{\"command\":\"app.info\"}" http://127.0.0.1:PUERTO/run
```

## Guiones

Un guion es una lista de comandos en JSON:

```json
[
  { "command": "file.openKicad", "args": { "path": "C:/proyectos/fuente/fuente.kicad_sch" } },
  { "command": "schematic.check" },
  { "command": "schematic.set", "args": { "ref": "R1", "values": { "value": "4k7" } } },
  { "command": "simulation.run", "args": { "duration": 0.02, "signals": ["V(OUT)"], "points": 50 } },
  { "command": "view.capture", "args": { "path": "C:/proyectos/fuente/captura.png" } }
]
```

```bash
"CircuitLab Studio.exe" --automation-script=plan.json --automation-out=resultado.json --hidden
```

El código de salida es 0 si todos los pasos salieron bien.

## Señales

`simulation.run` y `simulation.analyze` nombran las señales como el panel de análisis: `V(OUT)` es la tensión de la red OUT, `V(R1)` la caída en R1 e `I(R1)` su corriente. `schematic.signals` da la lista del circuito abierto, junto con las fuentes que sirven de estímulo y los parámetros que se pueden barrer. Los valores se escriben con número o con prefijo, por ejemplo `"4k7"`.

## Comandos

<!-- comandos:inicio -->

### Archivos

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `file.openKicad` | Abre un esquema de KiCad desde su ruta, con todas sus hojas, para simularlo. | Archivo → Abrir esquema de KiCad | `path`: ruta del .kicad_sch o .kicad_pro |

### Vista

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `view.capture` | Captura la ventana como PNG: la guarda en path o la devuelve en base64. | — | `path`: ruta .png · opcional |
| `view.refresh` | Espera a que la pantalla muestre el estado actual. | Se actualiza solo al editar | — |

### Ayuda

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `help` | Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo. | Ayuda | `name`: texto · opcional, un comando |

### Estado

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `app.info` | Estado: proyecto abierto, cantidad de partes y resultado de la última simulación. | Barra de estado | — |

### Proyecto

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `project.importKicad` | Abre un esquema de KiCad ya leído. La hoja principal va primero. | Archivo → Abrir esquema de KiCad | `bundle`: {name, sheets:[{name,text}]} |
| `project.get` | Devuelve el circuito abierto en el formato JSON de CircuitLab Studio. | Exportar → Archivo | — |
| `project.load` | Abre un circuito en el formato JSON de CircuitLab Studio, por ejemplo uno armado por un programa. | Archivo → Abrir | `project`: {version:1, id, name, components, wires} |
| `project.examples` | Lista los circuitos de ejemplo. | Ejemplos | — |
| `project.example` | Abre un circuito de ejemplo. | Ejemplos | `id`: identificador de project.examples |

### Esquema

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `schematic.parts` | Partes del esquema con su tipo, su valor y si tienen modelo de simulación. | Esquema y panel Propiedades | `refs`: lista de referencias · opcional<br>`limit`: cantidad máxima · opcional |
| `schematic.properties` | Propiedades de una parte que se pueden cambiar con schematic.set. | Panel Propiedades | `ref`: referencia |
| `schematic.set` | Cambia valores de una parte. Se puede deshacer. | Panel Propiedades | `ref`: referencia<br>`values`: {propiedad: valor}, por ejemplo {"value":"4k7"} |
| `schematic.netlist` | Redes del esquema con los terminales que une cada una. | Resaltar una red con un clic en su cable | `refs`: solo redes que tocan estas partes · opcional<br>`limit`: cantidad máxima de redes · opcional |
| `schematic.cable` | Convierte cables del dibujo en cables reales, con su resistencia, o los vuelve ideales. Se puede deshacer. | Panel Propiedades de un cable | `wires`: números de cable, como los nombra la interfaz · por defecto todos<br>`length`: metros<br>`section`: mm²<br>`kind`: 0 suelto, 1 trenzado, 2 blindado · opcional<br>`fast`: true agrega inductancia y capacidad · opcional<br>`ideal`: true los vuelve ideales · opcional |
| `schematic.check` | Revisa el circuito: terminales sueltos, falta de GND y partes sin modelo. | Pestaña Problemas | — |
| `schematic.signals` | Señales que se pueden medir, fuentes que sirven de estímulo y parámetros que se pueden barrer. | Análisis → Señales | — |
| `schematic.spice` | Devuelve el circuito como netlist SPICE. | Exportar → Netlist SPICE | — |

### Simulación

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `simulation.run` | Simula el circuito y devuelve las señales pedidas y la medición final de cada parte. Usa las opciones de cálculo del proyecto. | Simular (F5) y Osciloscopio | `mode`: transient \| dc · por defecto transient<br>`duration`: segundos<br>`steps`: cantidad de muestras, 2 a 4000<br>`signals`: lista de señales, como V(SALIDA) o I(R1) · opcional<br>`refs`: partes a medir · opcional, por defecto todas<br>`points`: muestras a devolver por señal · por defecto 100 |
| `simulation.parts` | Recomienda piezas reales: simula el circuito, mide lo que soporta cada componente y dice qué tiene que tener el que se compre. | Pestaña Componentes reales → Analizar el circuito | `refs`: partes que interesan · opcional, por defecto todas<br>`duration`: segundos · opcional |
| `simulation.analyze` | Corre un análisis: punto de operación, AC, barrido DC, ruido, Fourier, sensibilidad, barrido de parámetro, Monte Carlo o Thévenin. | Análisis (Ctrl+Shift+A) | `type`: op \| ac \| dc \| noise \| fourier \| sensitivity \| parameter \| montecarlo \| thevenin<br>`source`: referencia de la fuente de estímulo (ac, noise)<br>`start`: inicio<br>`stop`: fin<br>`points`: puntos<br>`signals`: señales a medir<br>`target`: parámetro a barrer, como R1.value (dc, parameter)<br>`values`: lista de valores (parameter)<br>`analysis`: análisis interno {type, …} (parameter, montecarlo)<br>`fundamental`: Hz (fourier)<br>`runs`: corridas (montecarlo)<br>`positive`: red (thevenin)<br>`negative`: red · opcional (thevenin)<br>`exclude`: referencia de la carga a quitar · opcional (thevenin) |

<!-- comandos:fin -->
