# CircuitLab Studio 0.32.0

## Los circuitos grandes, en vivo

Los dieciséis circuitos grandes ahora abren en vivo. Antes, al ponerlos en vivo, la pantalla quedaba congelada: en 15 segundos se actualizaba una o dos veces, porque cada tramo de cálculo era más largo que el anterior.

- La pantalla se actualiza unas seis o siete veces por segundo, sea cual sea el circuito. La ventana no se traba.
- Cada circuito avanza al ritmo que da el equipo, y la barra de estado lo dice: «En vivo · t 27 ms · 5 ms por segundo».
- La base de tiempo automática se elige para que la gráfica se llene en menos de 20 segundos. Con los s/div puestos a mano se respeta lo elegido.
- Al terminar una captura única, pasar a en vivo continúa desde ahí.
- Si un tramo no converge, se repite con pasos más finos en lugar de detener todo.

## Reconocimiento de circuitos

**Componentes reales** dice qué hay en el circuito apenas se abre la pestaña, sin simular. Un clic en cada nombre muestra sus piezas en el esquema.

De los 365 ejemplos, antes quedaban 309 sin nombre; ahora son 65, casi todos demostraciones de una sola pieza. Se agregaron, entre otros:

- **Filtros**, con su frecuencia: RC de varias etapas, pasa banda, doble T, RL, RLC con su Q, LC, Sallen-Key y activos.
- **Osciladores:** astable, Colpitts, Hartley, a cristal, puente de Wien, desplazamiento de fase, relajación, 555 con su frecuencia, en anillo.
- **Amplificadores**, con su ganancia: inversor, diferencial, de instrumentación, de transimpedancia, logarítmico; emisor, colector y base común, y lo mismo con FET y válvulas; cascodo, Darlington, clase AB y clase D.
- **Fuentes:** regulador con zener, serie, LM317 y TL431 con su tensión, fuentes de corriente, multiplicadores, buck-boost, SEPIC, Ćuk, flyback, forward, push-pull y sincrónicos.
- **Digital y placas:** biestables, sumadores, R-2R, un resumen de los chips, y cada placa con lo que tiene conectado.

También se corrigieron nombres equivocados: un RLC salía como filtro RC, un Sallen-Key como seguidor de tensión y una resistencia sola como divisor.

## Más rápido

- El motor no vuelve a calcular un chip cuyas entradas no cambiaron. Los circuitos digitales grandes calculan entre 1,3 y 1,6 veces más rápido, con resultados idénticos bit a bit. En los analógicos casi no hay diferencia.
- Las muestras pasan del cálculo a la ventana unas diez veces más rápido, y la gráfica conserva más historia.
- La animación de la corriente gasta menos en los esquemas con cientos de cables.

## Límites

- En vivo no quiere decir en tiempo real. Un convertidor de 100 kHz con 300 piezas avanza menos de un milisegundo por segundo: se ve en cámara lenta. El variador trifásico tarda cerca de un minuto en llegar a mover el motor.
- El reconocimiento mira las conexiones. Una variante poco común puede quedar sin nombre, o recibir el de la parte que sí conoce.
