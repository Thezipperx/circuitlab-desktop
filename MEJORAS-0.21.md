# CircuitLab Studio 0.21: nombres de KiCad, asistentes de IA y réplica de placas

## Los 145 errores de «Red distinta a la del esquema»

No eran errores de conexión. Las 98 redes de mini_lab_fuente unen en la placa exactamente los mismos pads que en el esquema. Las diferencias estaban solo en cómo CircuitLab nombraba algunas redes:

- **Etiquetas dentro de hojas:** KiCad les antepone la ruta de la hoja (`/P2 Fuente - potencia/BASES`). CircuitLab las importaba como `BASES`.
- **Redes sin etiqueta:** KiCad las nombra por un pin con nombre y elige el primero en orden alfabético (`Net-(D11-A)`). CircuitLab usaba el primer pin que encontraba, con su número (`Net-(R4-Pad2)`).
- **Pines sueltos:** KiCad los llama `unconnected-(…)`. CircuitLab no les daba red.

Además, el DRC comparaba nombres mientras que **Actualizar** comparaba conexiones. Ahora el DRC también compara conexiones, así que un nombre automático distinto ya no cuenta como error. Una importación hecha con la versión anterior también queda sin esos errores.

### Nombres iguales a los de KiCad

CircuitLab aplica las mismas reglas que KiCad para elegir el nombre de cada red:

- **Prioridad:** gana la etiqueta global, después el símbolo de alimentación, la etiqueta local, la jerárquica y el pin de hoja.
- **Ruta:** las etiquetas locales y jerárquicas llevan la ruta de su hoja.
- **Redes de pines:** prefieren un pin con nombre, con la letra de la unidad (`Net-(U2A-A)`), y si hay pines repetidos agregan el número de pad.
- **Pines sueltos y NC:** se llaman `unconnected-(…)`, incluidos los NC ocultos.
- **Buses:** los miembros de un bus vectorial se nombran como en KiCad.

**Validación:** coinciden pad por pad con `kicad-cli` en tus 4 proyectos y en 11 de los 14 ejemplos de KiCad que se pueden importar. Los otros tres usan buses de grupo (`NOMBRE{…}`), que todavía no se nombran igual. Un decimoquinto ejemplo, vme-wren, supera el tamaño máximo de proyecto de CircuitLab.

**Corrección de conexión:** en KiCad, una etiqueta local se une a la etiqueta global o a la red de alimentación que tiene su nombre. CircuitLab las dejaba separadas, como pasaba con `BAT-` en el ejemplo One-Air-Max.

## Asistentes de IA y automatización

Ver [AUTOMATIZACION.md](AUTOMATIZACION.md).

- **36 comandos:** cubren abrir y guardar proyectos KiCad, crear y actualizar la placa, colocar y mover huellas, rutear pistas y vías, zonas, zonas prohibidas, dibujos, textos, rótulo, capas, propiedades de pads, relleno, DRC, conexiones, comparación con otra placa y captura de la ventana.
- **Control de la interfaz:** cada comando indica qué control hace lo mismo, o qué le falta a la interfaz.
- **MCP:** Claude u otro asistente maneja CircuitLab con cinco herramientas, una de ellas para ejecutar planes guardados en un archivo. Si CircuitLab ya está abierto, usa esa ventana y aparece un aviso. **Ayuda → Conectar un asistente (MCP)…** da la configuración.
- **Pocos tokens:** las respuestas son JSON compacto con un tope de unos 10.000 tokens, y avisan cuando recortan. Una tanda responde solo cuántos pasos corrió y cuáles fallaron. `pcb.footprints` permite elegir datos, y `pcb.export` se reemplaza por un archivo. Con tu placa, rutear las 1266 pistas por MCP pasa de unos 118.000 tokens a unos 66 si se usa un plan en archivo.
- **Servidor local y guiones:** `--automation` abre un servidor solo en esta computadora y con token. `--automation-script` ejecuta una lista de comandos y cierra. `--hidden` trabaja sin ventana.

## La placa, rehecha solo con comandos

`qa/automation/verificar-replica.mjs` toma una placa de KiCad como especificación y la rehace en CircuitLab solo con estos comandos: esquema, placa nueva, contorno, huellas, textos, pads, pistas, vías y zonas. Después compara la copia con la original en CircuitLab, con el DRC de KiCad y con los archivos de fabricación.

| Placa | CircuitLab | KiCad: violaciones, sin conectar, paridad | Gerber por contenido | Taladros |
|---|---|---|---|---|
| Fuente (rediseño doble) | Idéntica | 0 · 0 · 0, igual que la original | 24 de 24 | Idénticos |
| Fuente (rediseño doble mejorado) | Idéntica | 0 · 0 · 0 | 24 de 24 | Idénticos |
| Generador | Idéntica | 0 · 0 · 0 | 23 de 24 | Idénticos |
| Modos | Idéntica | 0 · 0 · 0 | 24 de 24 | Idénticos |

En el generador, el relleno GND de la capa inferior tiene la misma área en las dos placas (6644,259341 mm²). La copia tiene 3 vértices de más, que el rellenador de KiCad agrega según el orden de los objetos en el archivo. La fuente se rehace en unos 10 segundos.

## Lo que faltaba en el editor

Rehacer las placas mostró qué no se podía hacer desde la interfaz. Ahora se puede:

- **Contorno con arcos:** herramienta **Arco**, con tres clics (centro, inicio y fin). Con puntos en la grilla da un cuarto de círculo exacto.
- **Pistas en cualquier ángulo:** la tecla `/` alterna entre los dos sentidos a 45° y el ángulo libre.
- **Coordenadas exactas:** el panel de la pista edita inicio y fin, y el de la vía, su posición.
- **Texto de referencia:** ángulo, tamaño, capa (serigrafía o fabricación) y alineación. También se puede mostrar u ocultar el valor.
- **Conexión de cada pad a las zonas:** heredada, térmica, sólida, solo THT o ninguna, en la tabla **Pads** del panel de la huella. Cada pad tiene su fila, aunque comparta número con otro.
- **«No está en el esquema»:** se marca en el panel de la huella. Las huellas colocadas desde la librería, como los agujeros de montaje, ya llegan marcadas.
- **Zonas de cobre:** el diálogo agrega separación térmica, ancho de los rayos, islas y nombre.
- **Zonas prohibidas:** el diálogo agrega prohibir pads, prohibir huellas y nombre. Se escriben como en KiCad 10: separación 0 y reglas de colocación.
- **Rótulo y capas de usuario:** el panel **Placa** edita título, revisión, fecha, empresa, comentario y la cantidad de capas User.1 a User.9.
- **Campos del símbolo:** **Actualizar** copia a la huella todos los campos del símbolo menos `Footprint`, como KiCad (MPN, LCSC, proveedor, hoja de datos, descripción). Si el símbolo está fuera de la lista de materiales o no se monta, lo indica también.

## Corregido

- **Huellas de librería:** **Actualizar** y el panel **Huellas** fallaban con una huella de KiCad sin dibujo propio en CircuitLab, porque el archivo `.kicad_mod` no trae posición. Ahora la huella recibe posición, identificador y los campos que KiCad exige.
- **Librerías del proyecto:** **Actualizar** encuentra las huellas propias del proyecto (`fp-lib-table` con `${KIPRJMOD}`), como `MiniLab.pretty`. Antes las reemplazaba por un conector genérico.
- **Huella real primero:** si KiCad está instalado, se usa la huella real de su librería. El dibujo propio de CircuitLab queda para cuando no lo está.
- **Formato de KiCad:** atributos, conexión de pads y ángulos de los textos se escriben en el orden y la forma de KiCad.

## Validación

- **Pruebas:** pasan las 682 pruebas automáticas, 26 de ellas nuevas. Cubren nombres de red pad por pad contra `kicad-cli` en 8 ejemplos, el DRC por conexión, los campos del símbolo, las propiedades de pads, el comparador de placas, el canal de automatización con su token y el protocolo MCP completo, con la tanda resumida, el plan en archivo, el recorte de respuestas largas y el rechazo de `pcb.export`.
- **Controles de la interfaz:** las 21 comprobaciones de los controles nuevos pasan, cambiando cada campo con eventos reales sobre la ventana.

## Límites

- **Buses de grupo:** las redes que pasan por buses de grupo (`NOMBRE{…}`) todavía no se nombran como en KiCad.
- **Comandos sin control:** algunos comandos todavía no tienen control en la interfaz: comparar placas, la separación propia de un pad y una zona en un grupo de capas a elección. La lista de comandos lo indica en cada caso.
- **Línea vacía con `--mcp`:** la forma corta deja una línea vacía al comienzo de la salida. La configuración que da el menú Ayuda la evita.
- **Sigue pendiente de 0.19:** imágenes en las hojas, reglas `.kicad_dru` y hojas exportadas unidas en una sola.
