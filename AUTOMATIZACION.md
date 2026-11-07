# Automatización y asistentes de IA

CircuitLab se puede manejar con comandos además de con el mouse, ya sea desde un asistente como Claude, desde un guion o desde otro programa. Cada comando hace lo mismo que un control de la interfaz y usa el mismo código. En la lista, cada comando indica qué control es o qué le falta a la interfaz.

La automatización está apagada por defecto. Se enciende al iniciar CircuitLab con una de estas opciones.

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

En **Ayuda → Conectar un asistente (MCP)…**, CircuitLab muestra la configuración exacta para esta instalación y la copia al portapapeles. Tiene esta forma:

```json
{
  "mcpServers": {
    "circuitlab": {
      "command": "C:\\Users\\…\\Programs\\CircuitLab\\CircuitLab.exe",
      "args": ["C:\\Users\\…\\Programs\\CircuitLab\\resources\\app.asar.unpacked\\desktop\\mcp.cjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

También funciona la forma corta `"command": "…\\CircuitLab.exe", "args": ["--mcp"]`. Esa forma deja una línea vacía al comienzo de la salida, que la mayoría de los clientes descarta con un aviso en su registro.

El asistente recibe cinco herramientas:

- `circuitlab_commands`: lista los comandos con sus parámetros. Con `detail: true` agrega el control de la interfaz de cada uno.
- `circuitlab_run`: ejecuta un comando.
- `circuitlab_batch`: ejecuta varios en orden y responde solo cuántos corrió y cuáles fallaron. Con `details: true` devuelve cada resultado.
- `circuitlab_script`: ejecuta un plan guardado en un archivo `.json`, con el formato de `--automation-script`, y responde igual que la anterior.
- `circuitlab_capture`: devuelve una imagen de la ventana, para ver la placa o el esquema.

Si CircuitLab está abierto, el asistente usa esa ventana y aparece un aviso. Si no está abierto, lo abre.

### Cuidar los tokens

Las respuestas del MCP están pensadas para gastar poco:

- **JSON compacto, con tope:** cada respuesta tiene como máximo unos 10.000 tokens. Si algo es más largo, se recorta la lista más grande y la respuesta lo avisa.
- **Pedir solo lo necesario:** `pcb.footprints` acepta `keys` (por ejemplo `["ref","x","y","rot","side"]`), `limit` y `refs`. Los textos y los pads solo vienen si se piden.
- **Archivos en lugar de texto:** `pcb.export` no se envía por MCP, porque la placa entera pesa cientos de miles de tokens; para eso está `file.saveBoard`. Una captura va por `circuitlab_capture`, no como texto en base64.
- **Secuencias largas en un plan:** conviene escribir el plan en un archivo con un programa corto y ejecutarlo con `circuitlab_script`.

Medido con la placa mini_lab_fuente (106 huellas, 1266 pistas), contando unos 3 caracteres por token:

| Respuesta | Tokens |
|---|---:|
| Definición de las herramientas, por turno | ~680 |
| Lista de comandos | ~2.500 |
| `pcb.footprints`, todas | ~6.000 |
| `pcb.footprints` con `keys` de posición | ~1.900 |
| Tanda o plan con 1266 pistas: respuesta | 12 |
| Plan con 1266 pistas: lo que escribe el asistente | ~54, en lugar de ~51.000 en una tanda |

## Servidor local

Con `--automation`, CircuitLab escucha solo en `127.0.0.1` y escribe la dirección y un token en `automation.json`, dentro de su perfil (`%APPDATA%\CircuitLab Desktop`). Rechaza los pedidos sin ese token y los que vienen de páginas web. El archivo se borra al cerrar.

- `GET /commands`: la lista de comandos.
- `POST /run` con `{"command": "pcb.drc", "args": {}}`: ejecuta uno.
- `POST /batch` con `{"commands": [ … ], "continueOnError": false}`: ejecuta varios y se detiene en el primer error.

Cada respuesta es `{"ok": true, "result": …}` o `{"ok": false, "error": "…"}`.

```bash
curl -s -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d "{\"command\":\"pcb.info\"}" http://127.0.0.1:PUERTO/run
```

## Guiones

Un guion es una lista de comandos en JSON:

```json
[
  { "command": "file.openKicad", "args": { "path": "C:/proyectos/fuente/fuente.kicad_pro" } },
  { "command": "pcb.fill" },
  { "command": "pcb.drc" },
  { "command": "file.saveBoard", "args": { "path": "C:/proyectos/fuente/revisada.kicad_pcb" } }
]
```

```bash
CircuitLab.exe --automation-script=plan.json --automation-out=resultado.json --hidden
```

El código de salida es 0 si todos los pasos salieron bien.

## Verificar una placa rehaciéndola

`qa/automation/verificar-replica.mjs` rehace una placa de KiCad solo con estos comandos y la compara con la original en tres niveles: con el comparador de CircuitLab, con el DRC de KiCad (relleno de zonas y paridad con el esquema) y con cada capa Gerber y el archivo de taladros, comparados por contenido.

```bash
node qa/automation/verificar-replica.mjs "C:/ruta/proyecto.kicad_pro" salida
```

## Comandos

<!-- comandos:inicio -->

### Archivos

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `file.openKicad` | Abre un proyecto KiCad desde su ruta. Con board:false abre solo el esquema y las reglas, para hacer la placa desde cero. | Archivo → Abrir proyecto KiCad | `path`: ruta del .kicad_pro, .kicad_sch o .kicad_pcb<br>`board`: boolean · por defecto true |
| `file.saveBoard` | Guarda la placa abierta como .kicad_pcb en la ruta dada. | Exportar → Placa KiCad | `path`: ruta terminada en .kicad_pcb |
| `file.compareBoard` | Compara la placa abierta con un .kicad_pcb: huellas, pistas, vías, zonas, dibujos y redes. | —<br>*Sin control:* No hay comparación de placas en la interfaz. | `path`: ruta del .kicad_pcb de referencia |

### Vista

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `view.capture` | Captura la ventana como PNG: la guarda en path o la devuelve en base64. | — | `path`: ruta .png · opcional |
| `view.mode` | Cambia de vista: schematic, pcb o 3d. | Selector Esquema · PCB · 3D (F6, F7, F8) | `mode`: schematic \| pcb \| 3d |
| `view.refresh` | Actualiza paneles, contadores y lienzo con el estado actual. | Se actualiza solo al editar | — |
| `view.fit` | Encuadra la placa entera o las huellas indicadas. | Inicio · Buscar referencia (Ctrl+F) | `refs`: lista de referencias · opcional |

### Ayuda

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `help` | Lista los comandos con sus parámetros y el control de la interfaz que hace lo mismo. | Ayuda | `name`: texto · opcional, un comando |

### Estado

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `app.info` | Estado: vista, proyecto abierto y resumen de la placa. | Barra de estado y panel Placa | — |

### Proyecto

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `project.importKicad` | Abre un proyecto KiCad ya leído: esquema, reglas del .kicad_pro y, si viene, la placa. | Archivo → Abrir proyecto KiCad | `bundle`: {name, pro, pcb, sheets:[{name,text}]} |

### Esquema

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `schematic.netlist` | Partes del esquema con su huella y la red de cada pad, como las recibe la placa. | PCB → Actualizar (vista previa) | `refs`: lista de referencias · opcional<br>`limit`: cantidad máxima de partes · opcional |

### Placa

| Comando | Qué hace | Control de la interfaz | Parámetros |
|---|---|---|---|
| `pcb.new` | Crea una placa nueva, vacía o con las huellas del esquema ya conectadas. | PCB → Nueva placa (desde el esquema o en blanco); las capas de usuario, en el panel Placa | `copper`: 2 \| 4 \| 6 · capas de cobre<br>`thickness`: mm · espesor<br>`userLayers`: 0 a 9 · capas User.1…<br>`fromSchematic`: boolean · por defecto true |
| `pcb.setup` | Rótulo de la placa (título, fecha, revisión, empresa, comentarios) y cantidad de capas de usuario. | Panel Placa → Rótulo y Capas<br>*Sin control:* El panel edita el primer comentario; los otros ocho, solo desde aquí. | `titleBlock`: {title, date, rev, company, comments:[…]} · opcional<br>`userLayers`: 0 a 9 · opcional |
| `pcb.info` | Tamaño, capas y cantidad de huellas, pistas, vías, zonas, redes y conexiones sin rutear. | Panel Placa | — |
| `pcb.rules` | Lee o cambia las reglas de diseño y las clases de red. | Panel Reglas | `set`: objeto con las reglas a cambiar · opcional (minClearance, minTrackWidth, classes…) |
| `pcb.update` | Actualiza la placa desde el esquema: agrega huellas, cambia valores y redes. | PCB → Actualizar → Aplicar | `removeOrphans`: boolean · quita las huellas que ya no están en el esquema |
| `pcb.footprints` | Huellas de la placa con posición, rotación y lado; si se piden, la red de cada pad y sus textos. | Panel Huellas y panel de la huella | `refs`: lista de referencias · opcional<br>`keys`: datos a devolver · opcional, por ejemplo ["ref","x","y","rot","side"]<br>`pads`: boolean · red y conexión a zonas de cada pad<br>`texts`: boolean · lugar y estilo de cada campo de texto<br>`limit`: cantidad máxima · opcional |
| `pcb.footprint` | Cambia una huella: posición, rotación, lado, valor, bloqueo, «no está en el esquema» y cómo se imprimen sus textos. | Panel de la huella: X, Y, Rotación, Lado, Valor, Bloqueada, No está en el esquema, Texto de referencia (X, Y, Ángulo, Tamaño, Capa, Alineación, Mostrar) y Mostrar el valor<br>*Sin control:* El panel edita la posición y el estilo del texto de referencia; de los demás campos solo muestra u oculta el valor. | `ref`: referencia<br>`x`: mm<br>`y`: mm<br>`rot`: grados<br>`side`: F.Cu \| B.Cu<br>`value`: texto<br>`locked`: boolean<br>`boardOnly`: boolean<br>`fields`: {Reference:{x, y, angle, size, thickness, layer, hidden, justify}, Value:{…}, …} · posición relativa, ángulo en la placa, justify «left», «right» o «center»<br>`reference`: atajo de fields.Reference |
| `pcb.pad` | Cambia cómo un pad se une a las zonas de cobre y su alivio térmico, por encima de la zona y de la clase de red. | Panel de la huella → tabla Pads → Zona<br>*Sin control:* El panel elige la conexión; la separación, el ancho de los rayos y la separación propia del pad solo se fijan desde aquí. | `ref`: referencia<br>`pad`: número de pad<br>`index`: entero · opcional, cuál de los pads con ese número (0 es el primero); sin él cambian todos<br>`zoneConnect`: inherit \| thermal \| solid \| thru \| none<br>`thermalGap`: mm, o null para heredar<br>`thermalWidth`: mm, o null para heredar<br>`clearance`: mm, o null para heredar |
| `pcb.placeFootprint` | Coloca una huella de librería que no viene del esquema, como un agujero de montaje. Queda marcada «no está en el esquema». | Panel Huellas → elegir → clic en la placa (R rota, F voltea) | `lib`: Librería:Huella<br>`ref`: referencia · opcional<br>`value`: texto · opcional<br>`x`: mm<br>`y`: mm<br>`rot`: grados<br>`side`: F.Cu \| B.Cu<br>`boardOnly`: boolean · por defecto true |
| `pcb.track` | Agrega una pista por los puntos dados. Sin red, toma la del pad, vía o pista donde empieza o termina. | Herramienta Rutear (X): clic en cada vértice, / alterna 45° y ángulo libre, W cambia el ancho; el panel de la pista fija ancho, capa, red y los extremos exactos | `points`: [[x,y], …] en mm, al menos dos<br>`layer`: capa de cobre<br>`width`: mm · opcional, el de la clase de red<br>`net`: red · opcional |
| `pcb.via` | Agrega una vía pasante. Sin red, toma la de lo que haya debajo. | Herramienta Vía (V) y panel de la vía (X, Y, diámetro, taladro, red) | `x`: mm<br>`y`: mm<br>`net`: red · opcional<br>`size`: mm · opcional<br>`drill`: mm · opcional |
| `pcb.zone` | Agrega una zona de cobre y la rellena. | Herramienta Zona de cobre: clic en cada vértice y diálogo (red, capa, separación, ancho mínimo, conexión, prioridad, separación térmica, ancho de los rayos, islas, nombre)<br>*Sin control:* El diálogo elige una capa o todas; una zona en un grupo de capas a elección solo se crea desde aquí. | `net`: red<br>`layers`: ["F.Cu"] o "all"<br>`outline`: [[x,y], …]<br>`clearance`: mm<br>`minThickness`: mm<br>`priority`: entero<br>`connect`: thermal \| yes \| thru_hole_only \| no<br>`thermalGap`: mm<br>`thermalBridge`: mm<br>`islands`: 0 siempre quitar · 1 nunca · 2 por área<br>`name`: texto<br>`fill`: boolean · por defecto true |
| `pcb.keepout` | Agrega una zona prohibida para pistas, vías, relleno, pads o huellas. | Herramienta Zona prohibida y su diálogo (capas, sin pistas, sin vías, sin relleno, sin pads, sin huellas, nombre) | `layers`: ["F.Cu"] o "all"<br>`outline`: [[x,y], …]<br>`tracks`: boolean<br>`vias`: boolean<br>`copperpour`: boolean<br>`pads`: boolean<br>`footprints`: boolean<br>`name`: texto |
| `pcb.draw` | Dibuja una línea, rectángulo, círculo, arco o polígono en cualquier capa, también el contorno (Edge.Cuts). | Herramientas Línea, Rectángulo, Círculo y Arco (centro, inicio y fin)<br>*Sin control:* No hay herramienta de polígono relleno. | `kind`: line \| rect \| circle \| arc \| poly<br>`layer`: capa<br>`width`: mm<br>`a`: punto<br>`b`: punto<br>`c`: centro (círculo)<br>`r`: radio (círculo)<br>`m`: punto medio (arco)<br>`pts`: puntos (polígono)<br>`fill`: boolean |
| `pcb.text` | Escribe un texto en la placa. | Herramienta Texto<br>*Sin control:* La herramienta no pide altura, grosor ni ángulo. | `text`: texto<br>`x`: mm<br>`y`: mm<br>`layer`: capa<br>`height`: mm<br>`thickness`: mm<br>`angle`: grados<br>`mirror`: boolean · por defecto, en las capas inferiores<br>`justify`: left, right, top, bottom o vacío (centrado) |
| `pcb.delete` | Borra huellas por referencia, o todo lo dibujado en una capa (por ejemplo el contorno). | Seleccionar y Supr | `refs`: lista de referencias<br>`layer`: capa de dibujos a vaciar |
| `pcb.outline` | Reemplaza el contorno por un rectángulo alrededor de las huellas. | Panel Placa → Contorno ajustado | `margin`: mm |
| `pcb.fill` | Rellena todas las zonas de cobre. | Rellenar (B) | — |
| `pcb.unfill` | Vacía el relleno de las zonas. | Ctrl+B | — |
| `pcb.drc` | Corre el DRC: reglas de diseño, conexiones y coincidencia con el esquema. | DRC | `limit`: cantidad máxima de violaciones a listar |
| `pcb.connectivity` | Conexiones que faltan rutear, por red. | Líneas de conexión y «Sin conectar» en el panel Placa | `limit`: cantidad máxima a listar |
| `pcb.undo` | Deshace el último cambio de la placa. | Ctrl+Z | — |
| `pcb.redo` | Rehace el último cambio deshecho. | Ctrl+Y | — |
| `pcb.export` | Devuelve la placa en formato .kicad_pcb. | Exportar → Placa KiCad | — |
| `pcb.compare` | Compara la placa abierta con otra (.kicad_pcb): huellas, pistas, vías, zonas, dibujos y redes. | —<br>*Sin control:* No hay comparación de placas en la interfaz. | `text`: contenido de la placa de referencia |

<!-- comandos:fin -->
