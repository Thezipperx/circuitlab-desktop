# CircuitLab Studio 0.34

## 0.34.4 · Los 32 issues que faltaban

**Netlists de SPICE**

- **Abrir una** ya no cambia el circuito: cada fuente conserva niveles, tiempos, tipo y valor en continua; las redes no dependen de las mayúsculas ni se juntan por tener nombres parecidos, y un subcircuito solo se abre donde se usa. Lo que no se pudo leer se dice por su nombre.
- **Exportar** saca cada señal tal como es, también barridos, AM, FM, ruido y tensiones a tramos. Se suman interruptores, potenciómetros, transformadores, fuentes por fórmula y corrientes con forma de onda. El resultado se compara con ngspice en cada versión.

**Esquemas de KiCad**

- **Las redes son las del esquema:** los nombres unen lo mismo que en KiCad, por hoja, por alcance y en los buses. Los 34 proyectos de ejemplo de KiCad 10 dan las mismas redes, pin por pin.
- **Cada hoja se busca en su carpeta** y las que faltan se avisan. También se avisan los símbolos sin numerar o repetidos.
- **Los valores** con espacio, con separador de miles o con la unidad en minúscula se leen bien, y los pulsos empiezan cuando dice el esquema.

**Mediciones**

- **Cables con derivaciones:** la caída y las pérdidas se suman por tramo. Antes salían de más.
- **Señales rápidas y pulsos angostos:** si la cantidad de muestras no alcanza para verlos, se usan más o se avisa.
- **Distorsión y espectro:** una senoide pura da 0 % con cualquier cantidad de ciclos, y el espectro usa todas las muestras.
- **Corriente por terminal** en el osciloscopio: en un transistor, la de colector, la de base y la de emisor.
- **Barridos y Monte Carlo** muestran todas las señales que elijas, cada una en su unidad.
- **0 °C** ya es una temperatura: antes se calculaba a 27 °C.

**Editor**

- **Mover, girar o espejar un grupo no suelta nada.** Lo que cuelga de un cable que se mueve lo sigue. Un cable solo también se corre: elegilo y usá las flechas. Sus puntas quedan donde están.
- **Elegir de derecha a izquierda** toma todo lo que el rectángulo toca, también un cable sin sus puntas.
- Las fuentes tienen un **retardo al empezar**.

**Arduino**

- `Serial.find` encuentra un texto aunque empiece más adelante, cada puerto tiene su tiempo de espera y no se pierde el principio de una entrada larga.

**Asistentes**

- **Describir un circuito y volver a armarlo da el mismo circuito:** valores propios, límites, programas y terminales con el mismo nombre incluidos.
- **Soltar un terminal de un cable real** lo suelta de verdad, o dice que no pudo.
- **Una red contesta por todos sus nombres,** y una parte se agrega en la hoja que se pide.
- **Con la aplicación ya abierta,** `--automation-port` y `--automation-script` valen para esa ventana.
- Los errores dicen qué falta: un lote sin comandos, un valor del tipo equivocado o un programa que no entra en la respuesta.

Corrige #4 a #14, #16 y #18 a #37.

## 0.34.3 · Tu trabajo queda a salvo

- **Deshacer después de abrir otro circuito** volvía al anterior, pero «Guardar» seguía apuntando al archivo del segundo y lo reemplazaba. Ahora cada circuito vuelve con su archivo. Si no tenía, «Guardar» pregunta dónde.
- **Proyectos viejos con placa:** al deshacer entre dos copias del mismo proyecto, el esquema de una quedaba con la placa de la otra. Ahora cada copia conserva la suya.
- **Doble clic en un archivo con la aplicación abierta:** si contestabas que no querías cambiar de circuito, quedaba pendiente y el siguiente «Abrir…» lo abría sin preguntar. Ahora se descarta.
- **Asistentes que guardan archivos:** `overwrite` solo vale como `true` o `false`. El texto `"false"` contaba como un sí y reemplazaba el archivo.
- **Asistentes que cambian un circuito:** un comando ya no puede dejarlo en un estado que después no se pueda guardar. Pasaba con una entrada serie de más de 8192 caracteres.

Corrige #1, #2, #3, #15 y #17.

## 0.34.2 · La ventana y los archivos en Linux

- **Con Wayland, que es lo normal en Ubuntu,** la ventana a veces no aparecía al abrir el programa. Ahora aparece siempre.
- **Guardar encima de otro archivo:** en los escritorios sin portal de archivos, como XFCE en Debian, se reemplazaba sin preguntar. Ahora siempre se pregunta.
- **Diálogos de abrir y guardar:** en esos mismos escritorios, Enter y el doble clic no servían para elegir un archivo. Con el portal funcionan: `apt` lo instala junto con el `.deb`, salvo que tengas desactivados los paquetes recomendados. En ese caso, `sudo apt install xdg-desktop-portal-gtk`.

## 0.34.1 · Asistentes y archivos en Linux

- **Codex y otros asistentes en Linux:** arrancan el servidor MCP sin decirle cuál es la pantalla, y contestaba que no había una sesión gráfica. Ahora la encuentra solo.
- **Asistentes que son un AppImage o un programa portátil:** el servidor podía abrir al asistente en lugar de CircuitLab Studio.
- **Esquemas de KiCad en Linux:** con los dos programas instalados, el `.deb` se quedaba con el doble clic de los esquemas. Vuelven a abrirse con KiCad.

## Un asistente puede trabajar en CircuitLab Studio

Hasta la 0.33, Claude u otro asistente podía leer y simular un circuito, pero no armarlo. Ahora hace el trabajo completo, en la misma ventana que ves:

- **Arma circuitos con palabras.** Dice qué partes hay y a qué red va cada terminal; el dibujo se hace solo, con las fuentes paradas, las señales de izquierda a derecha y etiquetas en las alimentaciones.
- **Los cambia sin rehacerlos.** Agrega, une, suelta, mueve y quita partes. Lo que ya estaba dibujado no se mueve.
- **Simula en la ventana.** Las señales quedan en el osciloscopio y vos ves el avance. Recibe medidas —mínimo, máximo, media, eficaz, frecuencia, ciclo útil— y qué partes se dañaron o están exigidas de más.
- **Busca por número de pieza.** «LM2596» o «2N3904» encuentran su componente, con sus terminales y límites.
- **Mira de cerca.** Pide una imagen del esquema a un tamaño legible, de unas partes o de un panel.
- **Usa archivos.** Abre proyectos, esquemas de KiCad y netlists SPICE, y lee los grandes hoja por hoja; guarda y exporta en PNG, SVG, PDF, CSV y SPICE. No reemplaza un archivo tuyo si no se lo pedís.
- **Programa las placas** y lee su puerto serie.

### Conectarlo

**Ayuda → Conectar un asistente (MCP)…** muestra qué copiar en Claude Code, Claude de escritorio, Codex, VS Code u otro, con la ruta de tu instalación. Si ya lo tenías configurado, sigue funcionando.

### Vos tenés el control

La barra de estado dice cuándo hay un asistente y en qué está. Con un clic ahí le cortás el acceso. Lo que cambia se deshace con Ctrl+Z.

### Por dentro

- Habla la revisión más nueva del protocolo MCP (2026-07-28) y todas las anteriores.
- Un pedido se puede cancelar, y los largos cuentan el avance. Antes, cancelar no cortaba nada y la ventana quedaba trabada mientras calculaba.
- Los nombres de parámetros equivocados se avisan; antes se ignoraban en silencio.
- Una ventana oculta se cierra cuando el asistente se va. Antes quedaba abierta para siempre.

Todos los comandos: [AUTOMATIZACION.md](AUTOMATIZACION.md).

## Linux

CircuitLab Studio ahora también es para Linux de 64 bits, en dos formatos:

| Archivo | Para |
|---|---|
| `CircuitLab-Studio-0.34.4-Linux-amd64.deb` | Ubuntu, Debian y derivadas. Se instala con `sudo apt install ./archivo.deb` |
| `CircuitLab-Studio-0.34.4-Linux-x86_64.AppImage` | Cualquier distribución, sin instalar. Dale permiso de ejecución y abrilo |

- Con el `.deb`, un archivo `.circuitlab` se abre con doble clic. Un esquema de KiCad se abre con «Abrir con» o desde el menú Archivo.
- Lo que se guarda sin escribir la extensión la recibe, y se pregunta antes de reemplazar otro archivo.
- Salir es Ctrl+Q.
- Un asistente se conecta igual que en Windows, desde el mismo menú.

Los dos paquetes se probaron en Ubuntu 24.04 y 26.04 y en Debian 13, y el AppImage también en Fedora 45. En cada sistema se abrió, simuló, guardó y se hizo una sesión completa como asistente. En Ubuntu y Debian se probó además con Wayland; en Ubuntu, también con el compositor de GNOME, que es el de su escritorio.

## Correcciones

- **Ciclo útil:** se mide sobre períodos completos. Con pocas muestras daba de menos: una onda de 25 % aparecía como 19,7 %. Los tiempos de subida y bajada que la captura no alcanza a ver ahora se muestran como «< 6 µs».
- **Imagen exportada:** después de simular, a la imagen le faltaban los cables que tenían tensión.
- **Esquemas de KiCad:** en la imagen exportada, los símbolos salían negros o vacíos. En pantalla, los textos recuperan el tamaño del original, y Encuadrar respeta la hoja elegida.
- **Netlists SPICE:** se abren como un esquema con sus cables y los nombres de la netlist, en lugar de una grilla de etiquetas.
- **Osciloscopio:** una red con nombre se muestra como `V(OUT)`, no como `V(N1.1, GND)`.
- **Circuitos grandes:** agregar o importar muchas etiquetas es mucho más rápido.
- **Abrir con el programa:** se le puede pasar un archivo `.circuitlab`, además de los de KiCad.
- **Rehacer** también con Ctrl+Shift+Z.

## Límites

- La versión portátil de Windows no puede atender a un asistente por sí sola: hace falta la instalada, o tener Node.js 18 o posterior.
- Los cables reales, con largo y sección, no se pueden pedir con palabras al armar un circuito: se agregan después con `schematic.cable`.
- Los paquetes de Linux son para procesadores x86 de 64 bits.
- Con el AppImage en un escritorio sin portal de archivos, Enter y el doble clic no sirven en los diálogos de abrir y guardar, por una [falla de Electron](https://github.com/electron/electron/issues/54670). Usá el botón, o instalá `xdg-desktop-portal-gtk`. GNOME, KDE y Cinnamon ya traen uno.
