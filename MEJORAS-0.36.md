# CircuitLab Studio 0.36

## 0.36.1 · El osciloscopio, más completo

**Lo nuevo del osciloscopio**

- **La rueda depende de dónde está el puntero:** sobre los números de la izquierda cambia los V/div, y sobre los de abajo, el tiempo. Sobre las ondas hace lo que diga el botón **Rueda ↔ / ↕**, y `Shift` usa el otro eje. Un cartel dice qué cambió. `Ctrl` ya no cambia a V/div.
- **Disparo:** modos **Auto** y **Normal**, y el botón **Única**, que captura un disparo y se detiene. Si la señal no llegaba al nivel, lo mueve y avisa. La marca **T** de arriba mueve el flanco en la pantalla. Con disparo, el tiempo se cuenta desde el flanco, y el estado dice DISPARADO, ESPERANDO, AUTO o CAPTURADO.
- **Perillas:** un panel a la derecha con V/div, s/div, posición vertical y horizontal, nivel, **Marcha**, **Única** y **Autoset**.
- **Vista general al pausar:** una tira muestra toda la captura, y la ventana se arrastra.
- **+ Ref** deja la onda elegida punteada en el fondo, y dice qué valor tenía lo que cambiaste. No se guarda con el proyecto.
- **En Ajustes, Manejo** reúne «La rueda cambia», «Disparo en (%)», «Panel con perillas» y «Vista general al pausar».

**Arreglos del osciloscopio**

- **El esquema vuelve a su lugar** al minimizar o separar el osciloscopio que estaba a pantalla completa. Antes quedaba oculto.
- **Con acople CC o CA, las ondas ya no se pierden** al acercarte, y se pueden mover. Mover una señal en automático cambia solo su lugar: la escala sigue a la onda.
- **Al cambiar el acople,** una onda que quedaba cortada se corre lo justo para verse entera.
- **En pausa,** lo capturado antes de cambiar s/div también se vuelve a calcular al acercarte.
- **FFT y XY** muestran todos los números de sus ejes.
- **Si la señal no llega al nivel de disparo,** se avisa: «Sin disparo: A no llega a 99 V».
- **Una señal nula** se muestra a 1 V/div, y no a 1 µV/div.

**En vivo**

- **La ventana dibuja solo lo que cambia.** En una PC con Windows, su trabajo bajó del 85 al 50 % de un núcleo en el Bus de datos, y del 83 al 53 % en el Amplificador de audio.
- **Los circuitos digitales grandes se calculan más rápido:** un chip que ve lo mismo que antes no se vuelve a calcular. Los resultados son los mismos, dígito por dígito.

| Circuito | Tiempo de cálculo |
|---|---|
| Banco de contadores | 24 % menos |
| Computadora de 8 bits | 23 % menos |
| Multiplicador serie | 13 % menos |
| Bus de datos | 10 % menos |

En los circuitos que no son digitales, el cálculo puede tardar entre 1 y 2 % más.

**Ajustes**

- **Ver → Ajustes…** (`Ctrl+,`) permite desactivar la aceleración por hardware, por si la placa de video da problemas. El cambio en la ventana vale desde la próxima vez que abras el programa.

**Diálogos y placas**

- **Un diálogo se cierra aunque la ventana esté tapada o minimizada.** Antes podía quedar abierto, con el circuito nuevo ya cargado detrás.
- **Una placa de KiCad donde casi toda la corriente va por un plano** se lee entera. Antes se descartaba con «La corriente que admite una pista no es válida».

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
