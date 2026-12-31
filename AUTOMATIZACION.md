# Automatización y asistentes de IA

CircuitLab Studio se puede manejar con comandos además de con el mouse, ya sea desde un asistente como Claude o Codex, desde un guion o desde otro programa. Un comando usa el mismo código que la interfaz, y en la lista del final cada uno indica qué control hace lo mismo.

La automatización está apagada por defecto. Se enciende sola cuando un asistente configurado la necesita, o al iniciar CircuitLab Studio con una de estas opciones.

| Opción | Para qué |
|---|---|
| `--mcp` | Servidor MCP para Claude, Codex u otro asistente, por la entrada y salida estándar |
| `--automation` | Servidor local para comandos en vivo, con token |
| `--automation-port=9900` | El mismo servidor, en un puerto fijo |
| `--automation-script=plan.json` | Ejecuta una lista de comandos, guarda el resultado y cierra |
| `--automation-out=resultado.json` | Dónde guardar ese resultado |
| `--hidden` | Trabaja sin mostrar la ventana |
| `--user-data-dir=carpeta` | Usa otro perfil, por ejemplo para pruebas |

Si CircuitLab Studio ya está abierto, el pedido va a esa ventana: con `--automation-port` atiende también en ese puerto, y con `--automation-script` ejecuta la lista ahí y la ventana queda abierta. El proceso que la pidió espera, escribe dónde quedó el resultado y termina con 0 si salió bien, 1 si algún comando falló y 2 si no se pudo ejecutar.

## Conectar un asistente (MCP)

En **Ayuda → Conectar un asistente (MCP)…** elegí el tuyo —Claude Code, Claude de escritorio, Codex, VS Code u otro— y copiá lo que muestra. Ya viene con la ruta de esta instalación. La próxima vez que uses el asistente se conecta solo: si CircuitLab Studio está abierto usa esa ventana, y si no, la abre.

Lo que se copia depende de cómo esté instalado:

| Instalación | Servidor |
|---|---|
| Windows, con el instalador | El programa instalado, con `ELECTRON_RUN_AS_NODE=1` y la ruta de `mcp.cjs` |
| Windows, portátil | `node` y una copia del servidor en tu perfil. Hace falta Node.js 18 o posterior: el portátil se extrae en una carpeta temporal y no puede atender por sí solo. Si movés el archivo, copiá la configuración otra vez |
| Linux, `.deb` | `/usr/bin/circuitlab-studio --mcp` |
| Linux, AppImage | La ruta del AppImage, con `--mcp` |
| Linux, Nix | El enlace del perfil donde quedó instalado, como `~/.nix-profile/bin/circuitlab-studio --mcp`. Con `nix run`, la carpeta de esa versión: deja de valer cuando Nix la limpia |

En Windows también funciona `"CircuitLab Studio.exe" --mcp`. Esa forma deja una línea vacía al comienzo de la salida, que la mayoría de los asistentes descarta con un aviso en su registro.

El servidor también entiende estas variables de entorno:

| Variable | Para qué |
|---|---|
| `CIRCUITLAB_HIDDEN=1` | El asistente trabaja en una ventana que no se ve, y se cierra cuando se va |
| `CIRCUITLAB_PROFILE=carpeta` | Usa otro perfil, para que trabaje aparte de tu ventana |
| `CIRCUITLAB_APP=programa` | Qué programa abrir, si el servidor corre con Node |

En Linux, muchos asistentes no le dicen al servidor en qué pantalla estás. La busca en el programa que lo arrancó. Si igual contesta que no hay una sesión gráfica, agregá `DISPLAY` o `WAYLAND_DISPLAY` a sus variables, con el valor que muestra `echo $DISPLAY` en una terminal.

### Qué ve la persona

Mientras hay un asistente, la barra de estado lo dice y muestra qué está haciendo. Con un clic ahí se le corta el acceso; en ese caso, el asistente recibe un mensaje que lo explica y no abre otra ventana. Todo lo que cambia en el circuito se puede deshacer con Ctrl+Z, y el circuito que estaba abierto queda en Proyectos. Un archivo que ya existe no se reemplaza si no lo pide expresamente.

### Qué recibe el asistente

- `circuitlab_build`: arma y dibuja un circuito a partir de sus partes y de la red de cada terminal, sin coordenadas.
- `circuitlab_simulate`: lo simula en la ventana y responde las medidas de cada señal, qué partes se dañaron y cuáles están exigidas de más.
- `circuitlab_capture`: devuelve una imagen de la ventana, del esquema a un tamaño legible, de unas partes o de un panel.
- `circuitlab_commands`: lista los comandos; con `prefix`, agrega sus parámetros.
- `circuitlab_run`: ejecuta un comando.
- `circuitlab_batch`: ejecuta varios en orden y responde cuántos corrió y cuáles fallaron. Con `details: true` devuelve cada resultado.
- `circuitlab_script`: ejecuta un plan guardado en un archivo `.json`, con el formato de los guiones.

También ofrece tres pedidos listos (diseñar un circuito, revisar el abierto y explicarlo) y dos recursos: el circuito abierto en palabras y la lista de comandos.

El servidor habla la revisión 2026-07-28 de MCP y las anteriores hasta 2024-11-05: cada asistente usa la suya. Un pedido se puede cancelar, y eso corta el cálculo en la ventana. Los que piden avance lo reciben mientras dura. Una simulación que pasa de 45 segundos contesta que sigue, y `simulation.result` la espera.

### Cuidar los tokens

- **Medidas en vez de muestras:** una simulación responde mínimo, máximo, media, eficaz, valor final, frecuencia y ciclo útil. Las muestras vienen solo con `points`, y `from` y `to` eligen el tramo.
- **JSON compacto, con tope:** cada respuesta tiene como máximo unos 10.000 tokens. Si algo es más largo, se recortan las listas más grandes, o el texto si es un programa, y la respuesta lo avisa en `truncated`: sigue siendo JSON. Un programa largo se lee de a partes con `firmware.get`, `from` y `lines`.
- **Pedir solo lo necesario:** casi todo acepta `refs`, `signals` o `limit`.
- **Secuencias largas en un plan:** conviene escribirlo en un archivo con un programa corto y ejecutarlo con `circuitlab_script`.

## Armar un circuito con palabras

`project.build` y `circuitlab_build` reciben las partes con la red de cada terminal. El dibujo se hace solo.

```json
{
  "name": "Filtro",
  "parts": [
    { "ref": "V1", "type": "ac", "value": 1, "frequency": 1000, "pins": ["IN", "GND"] },
    { "ref": "R1", "type": "resistor", "value": "4k7", "pins": ["IN", "OUT"] },
    { "ref": "C1", "type": "capacitor", "value": "100n", "pins": ["OUT", "GND"] },
    { "ref": "Q1", "type": "npn", "part": "2N3904", "pins": { "B": "OUT", "C": "VCC", "E": "SALIDA" } }
  ]
}
```

- `pins` es una lista en el orden de los terminales, o un objeto por nombre o número. `library.search` da los tipos con sus terminales.
- `GND` es la tierra. Las demás redes llevan el nombre que se les dé; las que empiezan con `_` no llevan etiqueta.
- Los valores se escriben con número o con prefijo: `4700`, `"4k7"`, `"100n"`.
- `part` pone un modelo comercial, `ratings` cambia los límites y `sheet` reparte un circuito grande en hojas.

`project.describe` devuelve el circuito abierto en ese mismo formato, y con él se vuelve a armar igual: valores propios, límites y terminales incluidos. Un programa largo de una placa no va, salvo que se pida con `programs: true`, y la respuesta lo dice. Un terminal que comparte su nombre con otro de otra red se escribe por su lugar: `#31`. Para cambiarlo están `schematic.set`, `add`, `connect`, `disconnect`, `remove`, `move` y `rename`: lo que ya estaba dibujado no se mueve, y si un cable no tiene por dónde pasar, el comando lo dice y no cambia nada.

## Programar las placas

`firmware.set` comprueba un programa y lo carga. Si tiene un error, dice en qué línea y no cambia nada.

```json
{ "command": "firmware.set", "args": { "ref": "U1", "language": "c", "source": "#include <avr/io.h>\nint main(void) { DDRB = 32; for (;;) PORTB ^= 32; }" } }
```

| `language` | En qué placas | Qué es |
|---|---|---|
| `arduino` | Todas | Un sketch. En un AVR también puede usar registros e `ISR()` |
| `c` | AVR (Uno, Mega, Leonardo, ATmega328P, ATtiny85) | C con avr-libc. Empieza en `main()` |
| `c` | ESP32, ESP32-C3, ESP32-S3 | C con ESP-IDF 5. Empieza en `app_main()` |
| `c` | Raspberry Pi Pico | C con su SDK, con PIO y DMA. Empieza en `main()`; un `.pio` va como biblioteca |
| `asm` | AVR | Ensamblador, con la sintaxis de Microchip o la de avr-gcc |
| `hex` | AVR | Un programa ya compilado, en formato Intel HEX |

Sin `source`, `language` trae el ejemplo de ese lenguaje. Al armar un circuito, los mismos `language` y `firmware` van en la parte. Desde un archivo se usa `firmware.load`, que toma el lenguaje de la extensión.

Después de simular, `firmware.serial` devuelve lo que la placa escribió, y `firmware.processor`, sus ciclos, si duerme, los registros y la línea por la que va, o las tareas de FreeRTOS. `firmware.listing` muestra las instrucciones de un programa en ensamblador o compilado, y `firmware.save` lo guarda, también como `.hex`.

## Señales

| Señal | Qué mide |
|---|---|
| `V(OUT)` | Tensión de la red OUT contra GND |
| `V(U1.OUT)` | Tensión de un terminal |
| `V(A,B)` | Tensión entre dos redes o terminales |
| `V(R1)`, `I(R1)`, `P(R1)` | Caída, corriente y potencia de una parte |
| `I(Q1.C)` | Corriente que entra por un terminal |

`schematic.signals` da la lista del circuito abierto, junto con las fuentes que sirven de estímulo y los parámetros que se pueden barrer.

## Servidor local

Con `--automation`, CircuitLab Studio escucha solo en `127.0.0.1` y escribe la dirección y un token en `automation.json`, dentro de su perfil: `%APPDATA%\CircuitLab Desktop` en Windows y `~/.config/CircuitLab Desktop` en Linux. Rechaza los pedidos sin ese token y los que vienen de páginas web. El archivo se borra al cerrar.

- `POST /run` con `{"command": "simulation.run", "args": {}}`: ejecuta uno. Si el que lo pidió cuelga, se cancela.
- `POST /batch` con `{"commands": [ … ], "continueOnError": false}`: ejecuta varios y se detiene en el primer error. Sin `commands`, o si no es una lista, responde 400.
- `GET /commands`: la lista de comandos.
- `GET /health` y `GET /status`: qué está haciendo; el segundo agrega cuánto avanzó el cálculo. Contestan aunque haya otro pedido en curso.
- `POST /quit`: cierra la ventana, solo si es una oculta. Una ventana oculta también se cierra después de 30 minutos sin pedidos.

Los pedidos se atienden de a uno, en orden, salvo `simulation.cancel`, `app.info` y `help`, que contestan enseguida. Cada respuesta es `{"ok": true, "result": …}` o `{"ok": false, "error": "…"}`.

```bash
curl -s -H "Authorization: Bearer TOKEN" -d '{"command":"app.info"}' http://127.0.0.1:PUERTO/run
```

## Guiones

Un guion es una lista de comandos en JSON:

```json
[
  { "command": "file.open", "args": { "path": "C:/proyectos/fuente/fuente.kicad_sch" } },
  { "command": "schematic.check" },
  { "command": "schematic.set", "args": { "ref": "R1", "values": { "value": "4k7" } } },
  { "command": "simulation.run", "args": { "duration": "20m", "signals": ["V(OUT)"] } },
  { "command": "file.export", "args": { "path": "C:/proyectos/fuente/esquema.png" } }
]
```

```bash
"CircuitLab Studio.exe" --automation-script=plan.json --automation-out=resultado.json --hidden
```

El código de salida es 0 si todos los pasos salieron bien.

## Comprobar que todo funciona

`qa/automation/asistente.mjs` usa el programa como lo haría un asistente, desde armar un circuito hasta programar una placa, y revisa cada respuesta. Sirve para cualquier instalación:

```bash
node qa/automation/asistente.mjs --salida=prueba -- circuitlab-studio --mcp
```

## Comandos

<!-- comandos:inicio -->

### Archivos

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `file.open` | Abre un archivo desde su ruta: un proyecto .circuitlab o .json, un esquema de KiCad con todas sus hojas, o una netlist SPICE. El circuito que estaba abierto queda en Proyectos. | Archivo → Abrir | `path`: ruta completa del .circuitlab, .json, .kicad_sch, .kicad_pro, .cir, .sp o .net |
| `file.openKicad` | Abre un esquema de KiCad desde su ruta, con todas sus hojas. Es lo mismo que file.open. | Archivo → Abrir esquema de KiCad | `path`: ruta completa del .kicad_sch o .kicad_pro |
| `file.save` | Guarda el circuito abierto en un archivo .circuitlab. Sin path, en el archivo que ya tiene. | Archivo → Guardar y Guardar como | `path`: ruta completa del .circuitlab · opcional si ya tiene archivo<br>`overwrite`: true reemplaza otro archivo que ya exista · opcional |
| `file.export` | Exporta a un archivo según su extensión: .png y .svg (el esquema), .pdf (plano con lista de materiales), .csv (materiales o mediciones) y .cir (netlist SPICE). | Exportar | `path`: ruta completa con su extensión<br>`what`: en .csv: materiales \| mediciones · por defecto mediciones<br>`refs`: en imágenes, solo estas partes · opcional<br>`sheet`: en imágenes, una hoja · opcional<br>`width`: en .png, píxeles de ancho · opcional<br>`signals`: en las mediciones, qué señales · opcional<br>`overwrite`: true reemplaza un archivo que ya exista · opcional |

### Proyecto

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `project.new` | Empieza un circuito vacío. El que estaba abierto queda en Proyectos. | Archivo → Nuevo circuito | `name`: nombre · opcional |
| `project.build` | Arma y dibuja un circuito a partir de sus partes y de la red de cada terminal. Ubica las partes y traza los cables solo. | —<br>*Sin control:* La interfaz arma el circuito a mano, pieza por pieza. | `name`: nombre<br>`parts`: [{ref, type, value, pins, part?, sheet?, …}]. pins: la red de cada terminal, como lista en orden (["IN","OUT"]) o por nombre ({"B":"X","C":"VCC"}). GND es la tierra; una red que empieza con _ no lleva etiqueta. value acepta 4700 o "4k7". part pone un modelo comercial y sheet reparte en hojas. elements y terminals, como los da project.describe, arman una pieza con sus propios elementos internos, por ejemplo un shunt de cuatro terminales. Los tipos y sus terminales están en library.search<br>`description`: texto · opcional<br>`simulation`: {duration, steps, …} · opcional<br>`variables`: {nombre: valor} · opcional, como en project.variables. En las partes se usan entre llaves: value:"{2*Rload}"<br>`blocks`: {nombre: {parts, terminals, variables?}} · opcional: componentes propios que se usan en parts con type "block" y block:"nombre". terminals es la lista de redes de adentro que salen, o {red: "izquierda" \| "derecha" \| "arriba" \| "abajo"}; values:{R:"2k"} cambia sus variables en una copia |
| `project.describe` | El circuito abierto en palabras: cada parte con su valor y la red de cada terminal, en el formato de project.build. De uno grande con varias hojas, da la lista de hojas para pedirlas de a una. | Esquema | `refs`: lista de referencias · opcional<br>`sheet`: nombre o número de una hoja · opcional<br>`programs`: true trae también los programas largos de las placas · opcional |
| `project.get` | Devuelve el circuito abierto en el formato JSON de CircuitLab Studio, con el dibujo. Es largo: para leer el circuito conviene project.describe. | Exportar → Archivo | — |
| `project.load` | Abre un circuito en el formato JSON de CircuitLab Studio, por ejemplo uno armado por un programa. | Archivo → Abrir | `project`: {version:1, id, name, components, wires} |
| `project.importKicad` | Abre un esquema de KiCad ya leído. La hoja principal va primero. Para abrirlo desde su archivo, file.open. | Archivo → Abrir esquema de KiCad | `bundle`: {name, sheets:[{name,text}]}; el name de cada hoja lleva su carpeta desde la principal, como sub/canal.kicad_sch |
| `project.importSpice` | Abre un circuito a partir del texto de una netlist SPICE, y lo dibuja. | Proyectos → Importar netlist SPICE | `text`: la netlist<br>`name`: nombre · opcional |
| `project.examples` | Busca entre los circuitos de ejemplo, incluidos los grandes. | Ejemplos | `text`: palabras, como "buck" o "555 led" · opcional<br>`category`: categoría · opcional<br>`limit`: cantidad · por defecto 25 |
| `project.example` | Abre un circuito de ejemplo, también los grandes. | Ejemplos | `id`: identificador de project.examples |
| `project.variables` | Variables del proyecto: un nombre para un valor que comparten varias partes. En una parte se usan entre llaves, como value:"{2*Rload}", y se pueden barrer por su nombre. Sin set, las lista. Se puede deshacer. | Panel Propiedades, sin nada seleccionado | `set`: {nombre: valor}: agrega o cambia; el valor es un número o una cuenta con otras, como "2*Rload", y null elimina · opcional |

### Biblioteca

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `library.search` | Busca tipos de componente por nombre o función, con sus terminales en orden. | Panel Componentes | `text`: palabras, como "comparador" o "74hc595"<br>`category`: Pasivos, Fuentes, Semiconductores, Analógicos, Control, Digitales, Instrumentos, Microcontroladores, Electromecánica, Sensores, Válvulas, Conversores, Memorias, Otros · opcional<br>`limit`: cantidad · por defecto 20 |
| `library.describe` | Todo lo que hace falta para usar un tipo: terminales, propiedades con sus límites y piezas comerciales. | Panel Componentes → Detalles | `type`: tipo, o lista de tipos |

### Esquema

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `schematic.parts` | Partes del esquema con su tipo, su valor y si tienen modelo de simulación. | Esquema y panel Propiedades | `refs`: lista de referencias · opcional<br>`limit`: cantidad máxima · opcional |
| `schematic.properties` | Propiedades de una parte que se pueden cambiar con schematic.set. | Panel Propiedades | `ref`: referencia |
| `schematic.set` | Cambia valores de una parte, su pieza comercial (part) o sus límites (ratings). Con parts, los de varias a la vez. Se puede deshacer. | Panel Propiedades | `ref`: referencia<br>`values`: {propiedad: valor}, por ejemplo {"value":"4k7"} o {"part":"2N3904"}<br>`parts`: {referencia: {propiedad: valor}, …} · en lugar de ref y values |
| `schematic.add` | Agrega partes al circuito abierto, junto a lo que conectan, y traza sus cables. Se puede deshacer. | Panel Componentes y herramienta Conectar | `parts`: como en project.build. En pins, una red puede ser un nombre o un terminal que ya está, como "R1.2". Con at:[x,y] se fija el lugar; type "note" con text agrega una nota<br>`blocks`: componentes propios nuevos, como en project.build · opcional |
| `schematic.connect` | Une terminales con un cable, o con una red si se da net. Se puede deshacer. | Herramienta Conectar (W) | `pins`: lista de terminales, como ["R1.2","U1.OUT"]<br>`net`: nombre de red o terminal · opcional |
| `schematic.disconnect` | Suelta terminales de su red; lo demás de la red sigue unido. Se puede deshacer. | Eliminar un cable (Supr) | `pins`: lista de terminales, como ["R1.2"] |
| `schematic.remove` | Quita partes con los cables que solo iban a ellas. Se puede deshacer. | Eliminar (Supr) | `refs`: lista de referencias |
| `schematic.move` | Mueve o gira una parte con sus cables. Se puede deshacer. | Arrastrar en el esquema · Rotar (R) · Espejar | `ref`: referencia<br>`x`: posición · opcional<br>`y`: posición · opcional<br>`rotation`: 0, 90, 180 o 270 · opcional<br>`mirror`: true o false · opcional |
| `schematic.rename` | Cambia la referencia de una parte. Se puede deshacer. | Panel Propiedades → Referencia | `ref`: referencia<br>`to`: referencia nueva |
| `schematic.netlist` | Redes del esquema con los terminales que une cada una. | Resaltar una red con un clic en su cable | `refs`: solo redes que tocan estas partes · opcional<br>`limit`: cantidad máxima de redes · opcional |
| `schematic.cable` | Convierte cables del dibujo en cables reales o en pistas de placa, con su resistencia, o los vuelve ideales. Se puede deshacer. | Panel Propiedades de un cable | `wires`: números de cable, como los nombra la interfaz · por defecto todos<br>`length`: metros, o "40 cm"<br>`section`: mm² de un cable suelto<br>`kind`: 0 suelto, 1 trenzado, 2 blindado · opcional<br>`width`: ancho de una pista: "10 mil" o "0.25 mm"; un número son mils · la vuelve pista<br>`thickness`: grosor del cobre: "0.035 mm", "35 µm" o "1 oz"; un número son mm · por defecto 0.035<br>`height`: mm hasta el plano de masa, 0 si no hay · opcional<br>`fast`: true agrega inductancia y capacidad · opcional<br>`ideal`: true los vuelve ideales · opcional |
| `schematic.check` | Revisa el circuito: terminales sueltos, falta de GND y partes sin modelo. | Pestaña Problemas | — |
| `schematic.signals` | Señales que se pueden medir, fuentes que sirven de estímulo y parámetros que se pueden barrer. | Análisis → Señales | — |
| `schematic.materials` | Lista de materiales: piezas iguales juntas, con su valor y sus referencias. | Lista de materiales | `format`: lista \| csv · por defecto lista |
| `schematic.spice` | Devuelve el circuito como netlist SPICE. | Exportar → Netlist SPICE | — |

### Bloques propios

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `blocks.list` | Bloques del circuito, con lo que tienen adentro, y los guardados en Mis bloques. Los dos se usan en schematic.add y project.build con type "block" y block:"nombre". | Componentes → Mis bloques | — |
| `blocks.make` | Convierte partes del circuito en un bloque: un componente propio, con lo que las une al resto como terminales. Se puede deshacer. | Seleccionar y Convertir en bloque (Ctrl+G) | `refs`: lista de referencias<br>`name`: nombre del bloque<br>`terminals`: {nombre dado: nombre nuevo} para cambiar los de sus terminales · opcional<br>`save`: true lo guarda también en Mis bloques · opcional |
| `blocks.open` | Abre un bloque por dentro: desde ahí, los comandos trabajan sobre su circuito, y lo que se cambie vale para todas sus copias. Para volver, blocks.close. | Doble clic en un bloque | `ref`: referencia del bloque |
| `blocks.close` | Vuelve del bloque abierto al circuito que lo tiene. | Volver al circuito | — |
| `blocks.apart` | Desarma un bloque: sus partes vuelven al esquema, unidas a lo mismo. Se puede deshacer. | Desarmar, en Propiedades del bloque | `ref`: referencia del bloque |

### Deshacer

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `edit.undo` | Deshace los últimos cambios. | Edición → Deshacer (Ctrl+Z) | `steps`: cantidad · por defecto 1 |
| `edit.redo` | Rehace lo deshecho. | Edición → Rehacer (Ctrl+Y) | `steps`: cantidad · por defecto 1 |

### Simulación

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `simulation.settings` | Cómo se calcula: el nivel de fidelidad y cada cosa que incluye. Sin parámetros, dice lo que hay; con ellos, lo cambia. | Simulación → Fidelidad y Qué incluye | `fidelity`: ideal \| standard \| detailed \| full · ideal: umbrales fijos; standard: curvas reales; detailed: además, defectos comunes en las piezas genéricas, calentamiento y pasos más cortos; full: además, todos los cables cuentan<br>`temperature`: °C, de −55 a 175<br>`semiconductors`: ideal \| physical<br>`accuracy`: normal \| fine \| finest<br>`cables`: ideal \| drawn \| all<br>`integration`: gear2 \| trapezoidal \| euler<br>`timestep`: adaptive \| fixed<br>`initialConditions`: zero \| op<br>`typical`: true: las piezas genéricas tienen los defectos comunes de su tipo<br>`heating`: true: los semiconductores cambian al calentarse<br>`faults`: true: lo que se sobrecarga se daña<br>`automaticReference`: true: sin GND, se elige una referencia |
| `simulation.run` | Simula el circuito en la ventana y mide las señales: mínimo, máximo, media, eficaz, final y frecuencia. Las deja en el osciloscopio. | Simular (F5) y Osciloscopio | `mode`: transient \| dc · por defecto transient<br>`duration`: segundos, como 0.005 o "5m", hasta 3600 · por defecto, la del proyecto<br>`steps`: muestras como mínimo, 2 a 2000 · opcional<br>`actions`: cambios durante el cálculo: [{at, ref, value, property?, over?, from?}], por ejemplo {"at":"500m","ref":"RV1","from":1,"value":0.25}. at y over en segundos; over es cuánto tarda en llegar; una posición va de 0 a 1 y una llave vale 0 o 1. Sin property, lo que se mueve a mano. La lista reemplaza a la guardada en Por tiempo; sin actions se usa la guardada, y con "none" se simula sin cambios y la guardada queda · opcional<br>`signals`: señales a medir: V(OUT), V(U1.OUT), V(A,B), V(R1), I(R1), P(R1) · por defecto, las del osciloscopio<br>`refs`: partes a medir · opcional<br>`points`: muestras de cada señal · por defecto ninguna, solo sus medidas<br>`from`: inicio del tramo a medir, en segundos · opcional<br>`to`: fin del tramo · opcional<br>`wait`: segundos que se espera la respuesta · por defecto 45; si el cálculo sigue, se pide con simulation.result |
| `simulation.result` | Mide otra vez sobre la última simulación, sin repetirla: otras señales, otro tramo o más puntos. Si hay un cálculo en curso, lo espera. | Osciloscopio y Mediciones | `signals`: señales a medir: V(OUT), V(U1.OUT), V(A,B), V(R1), I(R1), P(R1) · por defecto, las del osciloscopio<br>`refs`: partes a medir · opcional<br>`points`: muestras de cada señal · por defecto ninguna, solo sus medidas<br>`from`: inicio del tramo a medir, en segundos · opcional<br>`to`: fin del tramo · opcional<br>`wait`: segundos que se espera · por defecto 45 |
| `simulation.table` | Las muestras de la última simulación como tabla CSV. Es larga: para guardarla en un archivo, file.export. | Osciloscopio → Guardar estas señales (CSV) | `signals`: señales · por defecto, las del osciloscopio<br>`format`: csv |
| `simulation.decode` | Lee un puerto serie, un I²C o un SPI de la última simulación y da sus bytes en orden, con sus errores. Lo muestra también en el osciloscopio. | Osciloscopio → Leer un protocolo | `protocol`: uart \| i2c \| spi · por defecto, el primero que haya en el circuito<br>`lines`: qué señal es cada línea: {"tx":"V(U1.TX)"} en uart (rx opcional), {"scl":…,"sda":…} en i2c, y {"sck":…,"mosi":…,"miso":…,"cs":…} en spi · sin esto las busca en el circuito<br>`baud`: en uart, baudios · por defecto se miden<br>`bits`: bits por dato · por defecto 8<br>`parity`: none \| even \| odd<br>`stop`: 1 o 2<br>`inverted`: en uart, true si reposa en bajo<br>`mode`: en spi, de 0 a 3<br>`order`: en spi, msb \| lsb<br>`threshold`: tensión que separa el 0 del 1 · por defecto, la mitad<br>`limit`: cuántos bytes devolver · por defecto 200 |
| `simulation.cancel` | Corta el cálculo en curso. | Cancelar, en el avance del cálculo | — |
| `simulation.live` | Pone el circuito a andar en vivo, o lo pausa. La ventana lo muestra mientras avanza. | Simular, con Reproducción en vivo | `on`: true o false |
| `simulation.parts` | Recomienda piezas reales: simula el circuito, mide lo que soporta cada componente y dice qué tiene que tener el que se compre. | Pestaña Componentes reales → Analizar el circuito | `refs`: partes que interesan · opcional, por defecto todas<br>`duration`: segundos · opcional |
| `simulation.analyze` | Corre un análisis y lo muestra en su pestaña: punto de operación, AC, barrido DC, ruido, Fourier, sensibilidad, barrido de parámetro, Monte Carlo, Thévenin o eficiencia, que dice cuánta potencia llega a la carga y en qué partes se pierde. | Análisis (Ctrl+Shift+A) | `type`: op \| ac \| dc \| noise \| fourier \| sensitivity \| parameter \| montecarlo \| thevenin \| efficiency<br>`source`: referencia de la fuente de estímulo (ac, noise)<br>`start`: inicio<br>`stop`: fin<br>`points`: puntos · por defecto 60<br>`signals`: señales a medir, V(OUT), V(R1) o I(R1)<br>`target`: parámetro a barrer, como R1.value, o el nombre de una variable del proyecto (dc, parameter, efficiency)<br>`second`: otro parámetro, para una familia de curvas: {target, start, stop, points} · opcional (dc)<br>`values`: lista de valores (parameter, efficiency)<br>`loads`: referencias de la carga · opcional: por defecto la elige sola (efficiency)<br>`patience`: segundos de cálculo para seguir un circuito grande hasta que se estabilice, 1 a 3600 · por defecto 15 (efficiency)<br>`analysis`: análisis interno {type, …} (parameter, montecarlo)<br>`fundamental`: Hz (fourier)<br>`runs`: corridas (montecarlo)<br>`positive`: red (thevenin)<br>`negative`: red · opcional (thevenin)<br>`exclude`: referencia de la carga a quitar · opcional (thevenin) |

### Programas de las placas

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `firmware.load` | Lee un programa desde un archivo, lo comprueba y lo carga en una placa. La extensión dice el lenguaje: .ino (Arduino), .c, .asm o .S (ensamblador AVR) y .hex (compilado). | Código → Abrir… y Programar | `ref`: referencia de la placa<br>`path`: ruta completa del .ino, .cpp, .txt, .c, .asm, .S o .hex |
| `firmware.save` | Guarda el programa de una placa en un archivo. Uno en ensamblador también se guarda compilado, como .hex, para programar un chip de verdad. | Código → Guardar y Exportar .hex | `ref`: referencia de la placa<br>`path`: ruta completa del .ino, .c, .asm, .S o .hex<br>`overwrite`: true reemplaza un archivo que ya exista · opcional |
| `firmware.get` | Devuelve el programa de una placa, su lenguaje y lo que recibe por el puerto serie. | Código | `ref`: referencia de la placa<br>`from`: primera línea, para leer de a partes uno largo · opcional<br>`lines`: cantidad de líneas · opcional |
| `firmware.set` | Comprueba un programa y lo carga en una placa: un sketch de Arduino, C con los registros del chip (AVR) con ESP-IDF (ESP32) o con el SDK de la Pico, ensamblador AVR o un .hex. Si tiene un error, dice en qué línea y no cambia nada. | Código → Programar | `ref`: referencia de la placa<br>`source`: el programa; sin él, language trae su ejemplo<br>`language`: arduino \| c \| asm \| hex · por defecto el que ya tiene la placa. Un sketch también puede usar registros e ISR()<br>`file`: nombre del archivo del que sale: su extensión dice el lenguaje · opcional<br>`clock`: Hz, el reloj de un AVR · opcional<br>`serialInput`: texto que recibirá por el puerto serie · opcional |
| `firmware.listing` | Las instrucciones de un programa en ensamblador o compilado, con su dirección, sus palabras y el nombre de los registros. En hex, el archivo para programar un chip de verdad. | Código → Instrucciones del programa y Exportar .hex | `ref`: referencia de la placa<br>`format`: lista \| hex · por defecto lista<br>`from`: primera línea · opcional<br>`lines`: cantidad de líneas · opcional |
| `firmware.processor` | Cómo quedó el procesador al final de la última simulación: ciclos, si duerme, sus registros y la línea por la que iba, o las tareas de FreeRTOS. Lo tienen los programas en C, en ensamblador y .hex, y los sketches que usan registros. | Código → Procesador | `ref`: referencia de la placa |
| `firmware.serial` | Lo que la placa escribió por el puerto serie en la última simulación, y si su programa se detuvo por un error. | Código → Monitor serie | `ref`: referencia de la placa<br>`last`: últimos caracteres · por defecto 2000 |

### Placa de KiCad

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `board.open` | Lee una placa de KiCad desde su archivo para el circuito que está abierto, y sus cables toman la medida de las pistas. Un proyecto de KiCad ya trae la suya con file.open. | Panel inferior → Placa → Actualizar | `path`: ruta completa del .kicad_pcb |
| `board.describe` | La placa de KiCad del circuito y, si está simulado, cuánto lleva cada pista de lo que admite su ancho. | Panel inferior → Placa → Corriente en las pistas | `limit`: cantidad de pistas · por defecto 10 |
| `board.wires` | Los cables del esquema toman la medida de sus pistas en la placa: largo, ancho y lo más angosto. Se puede deshacer. | Panel inferior → Placa → Medidas a los cables | `fast`: true: también su inductancia y su capacidad; el cálculo es más lento · opcional |
| `board.load` | Pone en el circuito una placa de KiCad ya leída, y sus medidas en los cables. Para leerla de su archivo, board.open. | Panel inferior → Placa → Actualizar | `name`: nombre del archivo<br>`text`: el texto del .kicad_pcb |
| `board.field` | Campo magnético sobre la placa con las corrientes de la última simulación: dónde es mayor, o en un punto, y qué piezas y redes lo producen. | Panel inferior → Placa → Campo magnético | `x`: mm, como en KiCad · opcional; sin x ni y, donde es mayor<br>`y`: mm · opcional<br>`height`: mm sobre la placa · por defecto 5<br>`side`: top \| bottom<br>`frequency`: Hz; 0 es la corriente continua · por defecto la más fuerte |
| `board.emission` | Qué irradia la placa, medido como en un ensayo: sus rayas más fuertes junto a un límite y las piezas por las que pasa la peor. No incluye los cables que se conecten a la placa. | Panel inferior → Placa → Emisión radiada | `limit`: fcc: FCC parte 15, clase B, a 3 m · cispr: CISPR 32, clase B, a 10 m · cispr3: CISPR 32, clase B, a 3 m<br>`edge`: s, el flanco más rápido de las piezas reales · por defecto 5e-9<br>`lines`: cantidad de rayas · por defecto 10 |

### Vista

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `view.capture` | Imagen PNG de la ventana, del esquema o de un panel. El esquema se dibuja al tamaño pedido, sea cual sea el zoom. La guarda en path o la devuelve en base64. | —<br>*Sin control:* La interfaz no tiene un botón para capturar la ventana. | `area`: ventana \| esquema \| osciloscopio \| analisis \| componentes \| mediciones \| problemas \| protocolo · por defecto ventana<br>`refs`: del esquema, solo estas partes y lo que las rodea · opcional<br>`sheet`: del esquema, una hoja · opcional<br>`width`: del esquema, píxeles de ancho · por defecto entre 1400 y 2000, según lo que haga falta para leerlo<br>`path`: ruta completa .png · opcional<br>`overwrite`: true reemplaza un archivo que ya exista · opcional |
| `view.refresh` | Espera a que la pantalla muestre el estado actual. | Se actualiza solo al editar | — |
| `view.show` | Muestra a la persona una parte del esquema, una hoja o un panel. | Encuadrar, pestañas de hojas y panel inferior | `refs`: partes a centrar y resaltar · opcional<br>`sheet`: nombre de hoja, o "todas" · opcional<br>`panel`: osciloscopio \| analisis \| componentes \| mediciones \| problemas \| registro \| protocolo · opcional<br>`all`: true encuadra todo el esquema · opcional |
| `view.picture` | Imagen del esquema, o de algunas partes con lo que las rodea, en PNG base64. Para verla o guardarla, view.capture. | Exportar → Imagen | `refs`: partes · opcional<br>`sheet`: nombre de hoja · opcional<br>`width`: píxeles · por defecto entre 1400 y 2000, según lo que haga falta para leerlo<br>`format`: png o svg |
| `view.print` | Prepara el plano con rótulo y lista de materiales para imprimirlo o exportarlo. | Exportar → Plano en PDF | — |
| `view.region` | Dónde está un panel en la ventana, en píxeles. | —<br>*Sin control:* Sirve a view.capture para recortar la ventana. | `panel`: osciloscopio \| analisis \| componentes \| mediciones \| problemas \| registro \| protocolo |

### Estado

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `app.info` | Estado: proyecto abierto, cantidad de partes, última simulación y cálculo en curso. | Barra de estado | — |

### Ayuda

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `help` | Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo. | Ayuda | `name`: un comando · opcional |

<!-- comandos:fin -->
