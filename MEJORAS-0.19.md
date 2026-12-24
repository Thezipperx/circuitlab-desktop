# CircuitLab Studio 0.19: diseño de placas

La versión 0.19 agrega el diseño de placas de circuito impreso, compatible con KiCad. El selector de la cabecera cambia entre **Esquema**, **PCB** y **3D** (F6, F7, F8).

## 0.19.2: proyectos KiCad tal como se dibujaron

La importación de esquemas se rehízo. Antes cada pin se reemplazaba por una etiqueta, los cables se descartaban y las hojas caían unas sobre otras. Con piezas de más de 32 pines la importación además se cortaba y la placa nunca llegaba a cargarse.

- **Símbolos originales:** cada pieza conserva su dibujo, sus pines numerados y sus textos, en la posición de KiCad.
- **Cables reales:** los cables, las uniones y las etiquetas locales, globales y jerárquicas se importan como elementos editables.
- **Hojas:** cada hoja queda en su propia página con marco y cuadro de título. Una barra sobre el lienzo pasa de una a otra, y doble clic en un recuadro de hoja la abre.
- **Redes exactas:** son las mismas que exporta KiCad en los 8 proyectos de ejemplo verificados y en las 5 copias de mini_lab_fuente, incluidos buses y jerarquías. Si una conexión no puede dibujarse con cables, una etiqueta la mantiene.
- **Piezas de varias unidades:** cada unidad se dibuja por separado y todas comparten una huella. También se respetan los pines ocultos de alimentación y las piezas marcadas fuera de placa.
- **Actualizar placa:** en un proyecto recién abierto no cambia nada. Se respetan los nombres de red de KiCad y el orden del archivo.
- **DRC:** reconoce las islas de cobre unidas a propósito (`net_tie_pad_groups`), como las de un shunt Kelvin.
- **Exportar a KiCad:** conserva símbolos, unidades y redes. Las hojas salen unidas en una sola hoja grande.
- **Plano en PDF:** una página por hoja, más la lista de materiales.
- **Problemas:** las partes sin modelo son una sola línea y los pines con cruz de "sin conexión" no se reportan.
- **Vista 3D:** encuadra la placa entera. Las placas de hasta 4 MB se recuperan al reabrir la aplicación.
- **Lienzo:** desplazar y hacer zoom en esquemas grandes ya no redibuja todo.

Pendiente: las imágenes dentro de las hojas y las reglas personalizadas `.kicad_dru` todavía no se leen. Los modelos 3D del proyecto se cargan desde la versión 0.20.

## 0.19.1: marco y colores

- **Barra lateral izquierda:** reúne las herramientas. En el esquema, seleccionar, conectar, medir y mover el lienzo, con acceso directo a tierra, etiqueta de red, sonda y nota. En la placa, ruteo, vías, zonas, dibujo, medición y colocación de huellas. En 3D, las vistas.
- **Barra superior a todo el ancho:** comandos de edición y de vista, con los paneles a los costados. En la placa suma capa, ancho, grilla, autoruteo, relleno y DRC.
- **Paleta:** grafito neutro con acento azul en los dos temas, en lugar de azul petróleo y verde agua. Los cables del esquema, el logo y los íconos de la aplicación acompañan el cambio. Todos los colores de la interfaz se definen en `dist/shell.css`. Las trazas del osciloscopio, los colores de capa de la placa y los de estado no cambian.
- **Cabecera:** en ventanas angostas ya no se corta. El nombre del proyecto cede espacio y Proyectos y Ejemplos pasan al menú Más.

## Compatibilidad con KiCad

El modelo interno de placa es el formato de KiCad. No hay una conversión aparte, así que abrir, editar y guardar conserva todo lo que el archivo traía.

| Prueba contra KiCad 10.0.3 | Resultado |
|---|---|
| 13 placas de demo reescritas por CircuitLab y ploteadas por KiCad | Gerbers idénticos en todas las capas |
| Posición de 3162 pads comparada con el IPC-D-356 de KiCad | Sin diferencias |
| Rotar y voltear huellas, contra los pares reales de las demos | 18 de 18 volteos; 128 de 132 rotaciones (las otras 4 son huellas con números de pad repetidos) |
| 148 huellas internas contra la librería de KiCad | Mismos pads, tamaños y taladros |
| Esquemas exportados de los 148 ejemplos, netlist generado por KiCad | Redes idénticas en los 148 |
| Esquemas de demo importados, contra el netlist de KiCad | Redes idénticas en 4 de 5, incluidas hojas jerárquicas repetidas; en la quinta, 33 de 34 |
| Una placa ruteada aquí, con su esquema y proyecto | DRC de KiCad sin errores de separación, sin redes abiertas y paridad esquema↔PCB limpia |
| Taladros de 3 placas | Los 372 agujeros coinciden en posición y diámetro |
| Cobre de 3 placas | 0 a 1 % de diferencia, salvo capas con texto (ver límites) |

Abre `.kicad_pro`, `.kicad_pcb` y `.kicad_sch` de KiCad 6 a 10. Las redes de KiCad 9 (numeradas) y 10 (por nombre) se conservan como vienen. Las placas nuevas se escriben en formato de KiCad 9, que abren las versiones 9 y 10.

## Editor de placa

- **Del esquema a la placa:** cada uno de los 117 tipos de componente tiene huella y mapa de pines. Los de catálogo con encapsulado real usan su patillaje (LM358, 555, 74HC595, L293D y demás). Los que solo existen en el esquema quedan afuera, y los amperímetros se vuelven cobre.
- **Actualización:** un diálogo muestra los cambios antes de aplicarlos, y lo ya ubicado queda donde está.
- **Ruteo interactivo:** quiebres a 45°, vías, cambio de capa, ancho por clase de red, detención ante choques con el círculo de separación a la vista, y pistas que se estiran al arrastrarlas.
- **Zonas de cobre:** relleno propio con alivios térmicos, prioridades, ancho mínimo y eliminación de islas. El área coincide con la de KiCad dentro de 1,3 % en las placas comparadas con pocas zonas.
- **Autorouter:** corre aparte y se puede cancelar. Rutea y reubica lo que estorba, y deja una vía junto a los pads que deben llegar a un plano.
- **DRC:** cortos, separación, anchos, vías, anillos, agujeros, borde, patios, conexiones abiertas, zonas sin rellenar y coincidencia con el esquema. Las conexiones abiertas coinciden con KiCad en 12 de 13 placas comparadas; en la restante marca 3 que KiCad no ve.
- **Corriente simulada en el DRC:** compara cada pista con la corriente que la simulación calculó para su red, según IPC-2221. Esto une el simulador con la placa, y KiCad no lo hace.
- **Reglas:** mínimos del fabricante, clases de red y una calculadora de ancho, corriente e impedancia.
- **Librerías:** 148 huellas internas. Con KiCad instalado se suman todas las suyas.
- **Vista 3D:** WebGL propio, con la placa real como textura, cuerpos por encapsulado y color de máscara elegible.

## Fabricación

La pestaña **Fabricación** revisa contorno, conexiones, zonas y DRC, y genera en un ZIP:

- Gerber RS-274X con atributos X2: cobre, máscara, pasta, serigrafía y contorno.
- Taladros Excellon con y sin metalizado, incluidas ranuras.
- Lista de materiales y posiciones para montaje.

## Proyectos

El archivo `.circuitlab` guarda esquema, placa y reglas juntos. El límite de archivo pasó de 2 MB a 96 MB. **Exportar proyecto KiCad** escribe una carpeta con `.kicad_pro`, `.kicad_pcb` y `.kicad_sch`.

## Límites conocidos

- **Ruteo interactivo:** se detiene ante un obstáculo, pero no empuja las pistas vecinas.
- **Autorouter:** trabaja sobre grilla. En los 10 ejemplos más grandes completó 149 de 153 redes: 8 placas quedaron sin conexiones abiertas para KiCad y las otras 2 con 3 cada una, sin errores de separación en ninguna. En placas densas rinde bastante menos: en la demo `multichannel_mixer` completó 35 de 60 redes y KiCad encontró 3 errores de separación en lo ruteado. Siempre hay que correr el DRC después.
- **Sin pares diferenciales, ajuste de longitud ni lágrimas.**
- **Zonas:** se rellenan sólidas. Las rayadas de KiCad se conservan, pero al rellenarlas aquí quedan sólidas.
- **Texto:** la fuente propia difiere de la de KiCad, así que el texto en cobre y serigrafía no coincide trazo a trazo. Por eso una placa con mucho texto en cobre dio 16,7 % de diferencia en esa capa.
- **Arcos en Gerber:** se escriben como tramos rectos con error menor a 5 µm.
- **Esquemas importados:** cada pin queda unido por etiquetas de red, no por los cables originales. Los componentes sin modelo aparecen como bloques y no simulan.
- **Vista 3D:** en 0.19 usa cuerpos genéricos. Los modelos de KiCad se cargan desde la versión 0.20.
- **Huellas internas:** tienen los pads de KiCad pero no su misma serigrafía. KiCad avisa la diferencia hasta actualizar desde su librería.
- **Sin fabricación real:** los archivos se validaron contra KiCad, no contra una placa fabricada. Conviene revisarlos en el visor del fabricante antes de pedir.
