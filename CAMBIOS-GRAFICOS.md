# Mejoras gráficas 0.13 (carpeta separada del original)

Solo presentación: el motor de cálculo, las posiciones de terminales y el formato de proyecto no cambian.

- `dist/graphics.css` (nuevo): símbolos con trazo más firme y cuerpos rellenos; diodos, LED, operacionales y compuertas con relleno teñido; cables y uniones más definidos; terminales conectados discretos (zona de clic ampliada); partículas de corriente cálidas con halo; resplandor en elementos seleccionados; pulso rojo en sobrecarga; osciloscopio con pantalla en degradado, cuadrícula punteada y trazas con brillo. Variantes clara y oscura.
- `dist/symbols.mjs`: clase `sym` en el grupo de cada símbolo, triángulos con clase `sym-tint` y fusible reordenado (cuerpo primero) para que el relleno no tape la línea.
- `dist/app.mjs`: halo difuso detrás de LED y lámparas encendidos.
- `dist/instrument.mjs`: cada traza del osciloscopio lleva su color para el brillo.
- `dist/index.html`, `dist/sw.js`: carga de la nueva hoja y caché v18.

Ejecutar: `node server.mjs` y abrir http://127.0.0.1:4173. Pruebas: `node --test tests/*.test.mjs` (410 aprobadas).

# Rediseño de interfaz 0.14

Solo presentación: ninguna función ni el motor de cálculo cambian.

- `dist/ui.css` (nuevo, se carga al final): sistema de diseño con variables (colores, bordes, sombras, anillo de foco) en variante clara y oscura.
- Cabecera oscura de herramienta (56 px) con nombre de proyecto editable en línea, botones fantasma y botón Guardar destacado.
- Pestañas con indicador inferior, barra de herramientas compacta con estados activos, zoom y "Verificar" alineados.
- Biblioteca: buscador con foco, filtros, categorías en chips, tarjetas compactas con icono en baldosa y elevación al pasar el cursor.
- Propiedades: tarjeta del componente, pestañas subrayadas, campos de 34 px con anillo de foco, botones de acción unificados.
- Osciloscopio y barra de estado coherentes con la cabecera; ventanas con borde redondeado, cabecera propia y fondo desenfocado.
- Responsive: consultas de contenedor (`@container ws`) ocultan etiquetas según el ancho real del lienzo; móvil y tableta revisados.
- `dist/index.html`: carga de `ui.css`, `title` en los botones de lista de materiales y verificar. `dist/sw.js`: caché v19.

Pruebas: `node --test tests/*.test.mjs` → 410 aprobadas.
Nota: la ventana de Ayuda usa capturas antiguas de la interfaz; se pueden regenerar con el navegador.

# Símbolos de tiristores 0.14.1
- `dist/symbols.mjs`: SCR redibujado (triángulo relleno, barra de cátodo y puerta en diagonal limpia desde el triángulo hasta el pin G); TRIAC con dos triángulos antiparalelos entre dos barras y puerta hacia G; JFET con punta de flecha rellena. Las posiciones de los pines no cambian.

# Símbolos 0.14.2 (MOSFET, puente, optoacoplador, NE555)
- MOSFET: canal continuo (había un hueco de 4 px entre drenaje/fuente y el canal), cuerpo unido a la fuente con punto de unión y flecha rellena (canal N hacia adentro, canal P hacia afuera).
- Puente rectificador: diodos más grandes con relleno, ruteo ortogonal con uniones marcadas y el mismo cruce; etiquetas ~ ~ + −.
- Optoacoplador: flechas de luz horizontales hacia la base del fototransistor con punta rellena y línea de aislamiento centrada. El LED de entrada no cambia.
- NE555: muesca de orientación y numeración estándar de patas (1–8). Los pines no se mueven.

# Símbolos "de papel" 0.14.3
- SCR/tiristor: triángulo sólido, barra de cátodo gruesa y puerta con codo (diagonal a 45° y tramo recto hasta el pin G).
- TRIAC: dos triángulos sólidos antiparalelos entre dos barras gruesas; la puerta sale del lado MT1 con codo.
- Relé: bobina dibujada como espiras, contacto con eje (punto) y blade, contactos fijos NC/NO como círculos huecos y enlace mecánico punteado. La lámina sigue el estado de la simulación (NC en reposo, NO al cerrar).
- Integrados: la barra de negación (PRE̅, CLR̅, Q̅, EN̅, LT̅, BI̅) ahora es una línea SVG que cubre el nombre completo y se alinea letra por letra (antes dependía del carácter combinante de la fuente y solo caía sobre la última letra). El nombre completo sigue en `data-pin-name`.
- Prueba `symbol-layout.test.mjs` actualizada al nuevo contrato del texto de las etiquetas.

# Símbolos de papel, segunda tanda 0.14.4
- Inductor: cuatro espiras semielípticas regulares.
- Altavoz: caja del imán separada del cono; se quitó el arco de ondas que cruzaba el terminal derecho.
- Buzzer: círculo con mini bocina interna y polaridad "+"; sin arco cruzando el terminal.
- Regulador 7805: etiquetas IN / OUT / GND dentro del cuerpo.
- DIP switch: cada interruptor con eje (punto), contacto fijo hueco y lámina que sigue el estado (abierta levantada, cerrada plana).
- Servo: motor "M" dentro de la caja en lugar de la cruz.
- Puente rectificador: sin caja exterior (las etiquetas ~ ~ + − ya no chocan con el borde).
- Sin cambios (ya eran de papel): termistor NTC, amplificador operacional, JFET y optoacoplador (rehechos en 0.14.2).

# Revisión de efectos 0.14.5
- Selección: resplandor del símbolo de 3 px a 1 px (menos difuminado), relleno del recuadro más tenue y estela de corriente de 2,5 px a 1,6 px.
- Biblioteca: la lista tenía el borde de la tarjeta recortado (sin relleno arriba/izquierda); ahora tiene margen y la tarjeta ya no "salta" al pasar el cursor.
- "Simulable · modelo ideal" ya no se trunca: ancho por defecto de la biblioteca 240 → 264 px y el texto puede envolver si se estrecha.
- Lienzo: el marco de enfoque por teclado era un contorno brillante de 2 px alrededor de todo el esquema; ahora es una línea interior tenue.
- Servo: dial semicircular con ticks, la aguja (22 px) ya no sobresale ni pisa la "M".
- Responsive: nuevo tramo intermedio donde "Código" y "Exportar" quedan como icono (a 900 px "Código" tapaba "Propiedades"); títulos añadidos a esos botones.
- Auditoría: sin solapamientos ni desbordes en 7 anchos (1920–390 px) y ambos temas; los 97 ejemplos abren sin errores; 410 pruebas aprobadas.
