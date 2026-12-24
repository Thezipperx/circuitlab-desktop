# CircuitLab Studio 0.22: solo simulación

## Sin diseño de placas

Se quitaron el editor de placas, la vista 3D, el ruteo, el DRC, los archivos de fabricación y la exportación a KiCad, que dependía de las huellas.

- **Esquemas de KiCad:** se siguen abriendo para simularlos, con **Archivo → Abrir esquema de KiCad**. El archivo original no se modifica.
- **Proyectos con placa:** la placa queda guardada dentro del archivo aunque no se muestre. La versión 0.21 la puede volver a abrir. Si la placa es muy grande para la copia local, CircuitLab lo avisa.
- **Asistentes y guiones:** los comandos `pcb.*` ya no existen. Hay comandos nuevos para leer y cambiar el esquema, simular y analizar. Ver [AUTOMATIZACION.md](AUTOMATIZACION.md).

## Modelos nuevos

| Grupo | Modelos |
|---|---|
| Analógicos | operacional con pines de alimentación, JFET canal P, regulador negativo, ferrite, lámpara incandescente |
| Lógica con alimentación | 74HC02, 74HC04, 74HC08, 74HC32, 74HC132, CD4050, CD4077, CD4066 |

Cada uno tiene su ejemplo. La biblioteca queda en 130 componentes y 161 ejemplos.

## Esquemas de KiCad que se pueden simular

- **Piezas sin modelo:** quedan abiertas y se avisa cuáles son. Antes, una sola impedía simular todo el circuito.
- **Piezas reconocidas:** se asigna un modelo a transistores, diodos, operacionales, reguladores, lógica y fuentes SPICE según el símbolo, el valor y los pines.
- **Valores:** se leen `4k7`, `0R22` o `10R;2W`. Antes quedaban en el valor por defecto sin aviso.
- **Redes:** se corrigieron buses de grupo, alias de bus y pines apilados con nombre equivocado. Las redes de 13 ejemplos de KiCad se comparan con las de `kicad-cli` en las pruebas.

## Errores corregidos

- **Respuesta en frecuencia:** un operacional saturado aparecía con su ganancia normal. Ahora no amplifica.
- **Corriente en los cables:** junto a una etiqueta de red faltaba la corriente que sale por la etiqueta.
- **Convergencia:** el motor encuentra el punto de operación de amplificadores realimentados que antes terminaban en «Resultado fuera de rango».
- **Placa guardada:** deshacer, archivar o exportar a JSON podía perderla.
- **Uso sin conexión:** faltaba un archivo en la copia local.
- **Valor editado:** una pieza importada seguía mostrando su valor anterior en el dibujo.

## Rendimiento

Medido con el ejemplo `video` de KiCad (1838 elementos):

| Cálculo | 0.21 | 0.22 |
|---|---:|---:|
| Conexiones del circuito | 227 ms | 6,5 ms |
| Verificación | 85 ms | 5 ms |
| Redes en pantalla | 179 ms | 17 ms |
| Corrientes en los cables | 134 ms | 26 ms |

El tiempo de cálculo del motor en los ejemplos no cambió.

## Límites

- **Sin modelo:** LED RGB, diodos dobles, redes de resistencias, transistores digitales, displays de 7 segmentos, válvulas, reguladores conmutados, compuertas de 3 entradas o con salida de tres estados, y microcontroladores distintos de Arduino Uno, Nano y ESP32.
- **Relés:** en los de varios polos solo se simula el primero.
- **Tamaño:** el motor admite hasta 400 componentes con modelo, y un proyecto hasta 6000 elementos. El ejemplo `vme-wren` de KiCad supera ese máximo.
