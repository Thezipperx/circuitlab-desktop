# CircuitLab Studio 0.36

## 0.36.0 · El osciloscopio se maneja como uno real

**Escala y posición**

- **La pantalla tiene 8 divisiones verticales,** en vez de 4, y el gráfico ya no se aplasta al abrir Cursores o Medidas.
- **Cada canal tiene su escala, su posición y su acople:** CC muestra la señal completa, y CA le quita su nivel continuo para ver de cerca un rizado o un ruido. Se guardan con el circuito.
- **Las ondas se arrastran.** También el cero de cada canal y el nivel de disparo. En Ajustes, **Mover todas las señales juntas** las mueve a la vez.
- **En automático, una tensión continua** queda en el medio de la pantalla, con el 0 V a la vista.

**En pausa**

- **La rueda y s/div cambian la escala de tiempo de la curva.** Antes solo cambiaba el número. La rueda acerca donde está el puntero.
- **Al acercarte, el tramo se vuelve a calcular** y la curva gana detalle.
- **Se puede volver hacia atrás** hasta diez pantallas.

**Cursores**

- **Los de tiempo y los de nivel se ven a la vez,** y se arrastran.

## Una pieza dañada se ve, y se repara ahí mismo

Cuando algo se rompe, un aviso sobre el esquema dice qué pieza fue y por qué, con el botón **Reparar y repetir**. Antes había que buscarlo al final del menú Simulación.

## Más rápido, con los mismos resultados

| Circuito | Menos tiempo de cálculo |
|---|---|
| Estación de medición | 32 % |
| Anillo de seis placas | 9 % |
| Bus de datos | 8 % |
| Banco de contadores | 7 % |
| Computadora de 8 bits | 3 % |
| Multiplicador serie | 3 % |

En el anillo de seis placas la mejora se nota después de la primera corrida.

Los 371 ejemplos dan lo mismo que en la 0.35.2, dígito por dígito: 1113 comparaciones en continua, transitorio y continuación.

## Para tener en cuenta

- Un proyecto con una escala vertical guardada a mano muestra el doble de rango, por las 8 divisiones.
- El centro de tensión salió de Ajustes: ahora se arrastra la onda. Los proyectos que lo tenían guardado lo conservan.
- En una ventana chica, el aviso de pieza dañada puede tapar la etiqueta de una pieza que esté muy arriba.

Lo que trajo la versión anterior está en [MEJORAS-0.35.md](MEJORAS-0.35.md).
