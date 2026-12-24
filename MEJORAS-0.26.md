# CircuitLab Studio 0.26.0

## Velocidad

- **Matriz del circuito:** se recorren solo los casilleros que existen y se eliminan primero los nudos con menos vecinos. En la fuente de 240 W quedan 813 valores por resolver, en lugar de 7644.
- **Menos iteraciones:** en los circuitos de 48 incógnitas o más, un paso de refinamiento quita el error de redondeo. En la fuente ese error superaba la tolerancia del cálculo, y el motor daba vueltas de más.
- **Modelos:** los parámetros de cada componente se preparan una vez por simulación y no en cada iteración.

Tiempos con `node qa/circuitos-grandes.mjs` en la misma computadora:

| Circuito | 0.25.0 | 0.26.0 |
|---|---|---|
| Fuente conmutada de 240 W | 140 s | 40 s |
| Variador trifásico | 140 s | 48 s |
| Estación de medición | 137 s | 33 s |
| Computadora de 8 bits | 73 s | 37 s |
| Amplificador de audio | 11 s | 5 s |

## Comprobación

- De las 700 simulaciones de los ejemplos incluidos, 699 dan exactamente lo mismo que en la 0.25.0 y una difiere en 4·10⁻¹⁶.
- En el variador, la velocidad, el par, la corriente y las pérdidas del motor coinciden hasta la quinta cifra.
- En la computadora y el amplificador las tensiones coinciden con un margen menor que una parte por millón.

Hay diferencias donde el resultado dependía del redondeo:

- **Variador:** cuando la portadora y la referencia valen exactamente lo mismo en una muestra, el comparador puede cambiar un paso antes o después.
- **Fuente:** la tensión entre el lado de red y el lado aislado no está definida por el circuito, y cambia.
- **Estación:** un bit de un dato, porque la lectura analógica cae al borde de un escalón del conversor.

## Límites

- El instante en que cruza un comparador se aproxima con el paso de cálculo. En un PWM hecho con comparadores, como el del variador, el ancho de cada pulso tiene ese margen. Más muestras lo reducen.
