# CircuitLab Studio 0.20: modelos 3D

La vista **3D** deja de usar cuerpos genéricos. Muestra los modelos reales del proyecto y, para lo que no tenga modelo, una biblioteca propia dibujada a partir de cada huella.

## Modelos reales

- **Del proyecto y de KiCad:** se cargan los modelos que indica cada huella, con su desplazamiento, rotación y escala. Se resuelven `${KIPRJMOD}`, `${KICAD10_3DMODEL_DIR}` y las variables de versiones anteriores.
- **Formatos:** `.wrl` se lee directamente y conserva sus colores. `.step` y `.stp` se convierten con el `kicad-cli` de KiCad, que debe estar instalado.
- **Archivos faltantes:** si la huella pide `.wrl` y solo existe `.step`, o al revés, se usa el que esté. Si no hay ninguno, se dibuja el modelo propio.
- **Velocidad:** los 29 modelos de mini_lab_fuente se cargan en unos 2 segundos la primera vez. Después salen de una copia local, que se renueva si cambia el archivo.
- **Seguridad:** solo se leen modelos dentro de la carpeta del proyecto y de las carpetas de modelos de KiCad.
- **Sin KiCad:** los `.wrl` del proyecto se siguen leyendo. Lo demás usa los modelos propios.

El control **Modelos KiCad** alterna entre los modelos reales y los propios.

## Biblioteca propia

Cada modelo se construye con los pads, el contorno de fabricación y las medidas del nombre de la huella. Por eso encaja en cada variante de un encapsulado y no necesita archivos.

| Huellas de KiCad 10 | Cantidad |
|---|---:|
| Con modelo de su familia | 14.232 |
| Con cuerpo genérico | 25 |
| Sin cuerpo: agujeros, fiduciales, puntos de prueba, logos | 1.176 |
| **Total** | **15.433** |

- **Pasivos:** chips con electrodos y código impreso, resistencias axiales con bandas de color según el valor, electrolíticos con ventilación y franja de polaridad, tantalio, film, disco, varistores, bobinas, toroides y chokes bobinados.
- **Semiconductores:** SOIC, TSSOP, QFP, QFN, BGA, PLCC con patas J, DIP, SIP, SOT, TO-92, TO-220, TO-247 y cápsulas metálicas, con el valor impreso.
- **Optoelectrónica:** LED redondos, acodados y SMD con lente translúcida, displays de 7 segmentos, barras de LED, LDR, sensores reflectivos y de ranura, módulos LCD y OLED.
- **Conectores:** tiras de pines, zócalos, IDC, JST, Molex, borneras con tornillos, USB, HDMI, RJ45, D-Sub, audio, coaxiales, tarjetas SD y SIM, bananas.
- **Otros:** interruptores, teclas mecánicas, encoders, potenciómetros, trimmers, relés, transformadores, cristales, buzzers, disipadores, portapilas, sensores, válvulas, módulos y placas como Raspberry Pi Pico y Arduino.

## Imagen

- **Materiales:** metal, plástico, cerámica y vidrio tienen su propia respuesta a la luz. Las lentes y el vidrio son translúcidos.
- **Luz:** iluminación de estudio, sombras proyectadas y sombra de contacto bajo cada pieza.
- **Placa:** máscara con el cobre en relieve, serigrafía, acabado ENIG, HASL u OSP y canto de FR-4. Las soldaduras se ven del lado opuesto a la pieza.
- **Exportar:** el botón **Imagen** guarda un PNG de 3840 píxeles de ancho, sin la interfaz.

## Validación

- **Contra KiCad:** se compararon 716 huellas, hasta 12 por biblioteca, con el modelo real de KiCad. El error mediano es de 0,15 mm en planta y 0,42 mm en altura. El 61 % queda dentro de la tolerancia: 0,5 mm o 10 % del tamaño en planta, y 0,5 mm o 15 % de la altura.
- **Encapsulados comunes:** SOIC, QFP, QFN, DIP y chips pasivos quedan a menos de 0,2 mm de altura, y BGA a 0,4 mm. Lo que más se aleja son los conectores y las piezas de potencia.
- **Proyecto real:** mini_lab_fuente carga sus 29 modelos, incluidos los dos `.wrl` propios, y puebla 103 de 106 huellas. Las otras tres no llevan cuerpo.
- **Biblioteca:** las 15.433 huellas se construyen sin errores.
- **Pruebas:** 656 pruebas automáticas, 25 de ellas nuevas para los modelos. La prueba del programa instalable también pasa.

## Corregido

- **Perfil de pruebas:** la aplicación ignoraba `--user-data-dir` y siempre abría el perfil real. Ahora lo respeta, de modo que una prueba no puede escribir en los proyectos del usuario.
- **Copia local de modelos:** se descarta cuando cambia el lector, para que no queden mallas viejas.
- **Curvas facetadas:** los cuerpos que llegan como tiras planas se suavizan, sin perder las aristas reales.

## Límites

- **Altura de conectores:** el contorno da la planta, pero no la altura. Las series con tabla propia se acercan al modelo real. El resto usa un valor típico y puede diferir en varios milímetros.
- **Formas específicas:** los modelos propios representan la familia, no el producto exacto. Para ver la pieza exacta hace falta su modelo de KiCad.
- **Cuerpos genéricos:** quedan 25 huellas poco comunes, como motores o módulos de audio.
- **Sigue pendiente de 0.19:** las imágenes dentro de las hojas, las reglas `.kicad_dru` y las hojas exportadas unidas en una sola.
