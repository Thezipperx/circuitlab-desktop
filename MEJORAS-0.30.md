# CircuitLab Studio 0.30.0

## Con qué piezas se arma

La pestaña **Componentes reales**, debajo del esquema, simula el circuito, mide lo que soporta cada componente y propone piezas que se consiguen.

- Reconoce de qué tipo de circuito se trata: rectificadores, convertidores reductores y elevadores, medio puente, inversores, etapas de audio, amplificadores con operacionales, control con triac y otros.
- Para cada componente muestra lo que midió, lo que tiene que tener y hasta tres opciones. Un rectificador de 220 V pide 1000 V de tensión inversa y propone el 1N4007; una fuente de 100 kHz pide un Schottky y un MOSFET con poca carga de puerta.
- Si ninguna pieza común alcanza, quedan las características que hay que buscar.
- Un clic pone la pieza en el esquema con sus límites y su modelo. Otro la pone en todos los componentes a la vez.
- Si ya habías elegido una pieza, dice si alcanza o no.
- Avisa lo que falta: el diodo de un relé, el fusible de un equipo de red, los capacitores de desacople.
- **Lista de materiales** muestra todo lo que hay que comprar, con las piezas y los límites elegidos.

## Cables reales

Un cable puede tener largo, sección y construcción. Entonces cae tensión en él, muestra cuánta potencia se pierde y avisa si lleva demasiada corriente. Se elige en Propiedades, y un botón copia los datos a todos.

Una resistencia en serie hace lo mismo solo con corriente continua o de red. Con señales rápidas también importan la inductancia y la capacidad, que se activan aparte.

## Ruido electromagnético externo

Un componente nuevo imita el zumbido de la red, las chispas de un motor, una fuente conmutada cercana, una radio o un ruido de banda ancha. Suelto en el plano alcanza a todo el circuito, más cuanto más cerca se lo dibuja. Conectado a un nodo, solo perturba ese. Los cables reales largos toman ruido; si son trenzados o blindados, mucho menos.

## Programas de Arduino sin cambios

- `String`, `sprintf`, `switch`, `struct`, `enum`, arrays de dos dimensiones, referencias, valores por defecto y el preprocesador.
- Bibliotecas nuevas: `LiquidCrystal.h`, `LiquidCrystal_I2C.h`, `Servo.h`, `Stepper.h` y `EEPROM.h`.
- Pantalla LCD de 16 × 2 y de 20 × 4, con cables o por I2C, con contraste, luz de fondo y caracteres propios.
- El editor de código tiene números de línea, colores y marca la línea del error.

## Dibujos

Se revisaron los símbolos de todos los componentes. Los signos + y − del operacional ya no tocan sus bordes, los terminales llegan siempre a una línea y los textos no se encajan ni quedan cabeza abajo al girar una pieza. Los números de las etiquetas siguen siendo legibles al alejar el plano, y cada etiqueta queda al lado de su componente.

## Interfaz

- **Ejemplos** muestra un dibujo de cada circuito, con buscador y categorías. Ahí están también los dieciséis circuitos grandes.
- **Exportar** guarda el plano como PNG, SVG o PDF, o lo copia para pegarlo en otro programa.
- El PDF sale igual con el tema claro y con el oscuro, sin etiquetas cortadas ni pedazos de otras hojas. La lista de materiales, que en los circuitos grandes se cortaba, ahora ocupa las hojas necesarias e incluye los límites de cada pieza.
- Pestañas de hojas, avisos, ventanas y propiedades más claras y cómodas.
- **Análisis** sigue al circuito: la lista de señales se actualiza al editar, y al abrir otro proyecto no queda el gráfico del anterior.
- En una ventana chica, el panel inferior se reacomoda: los botones y las tablas quedan siempre a la vista.
- En el tema oscuro, los valores de **Lecturas** eran casi invisibles. Ahora se leen bien, y los textos secundarios tienen más contraste en los dos temas.

## Velocidad

- Ubicar las etiquetas de un plano de 300 componentes pasa de unos 30 ms a 3 ms por cuadro.
- El intérprete de programas es un tercio más rápido. Se nota en los que hacen muchas cuentas; en los circuitos de ejemplo el tiempo total casi no cambia, porque lo que pesa es el circuito.

## Comprobación

Las 664 simulaciones de los ejemplos anteriores dan lo mismo que en la 0.29.0. Los dieciséis circuitos grandes llegan al final. Las piezas sugeridas se pusieron en todos los ejemplos y en cuatro de los circuitos grandes, y se volvió a simular: ninguna se daña.

## Límites

- Las recomendaciones salen de la captura: simulá también el arranque y la peor carga. Los márgenes son los habituales de un taller, y la hoja de datos tiene la última palabra.
- Los cables reales no incluyen el efecto pelicular ni el aumento de resistencia del cobre caliente. Un cable largo con señales muy rápidas es una sola inductancia, no una línea de transmisión.
- El ruido externo usa la distancia en el plano, que no es la distancia real.
- La pantalla LCD no contesta lecturas: RW va a masa.
