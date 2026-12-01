# Icono de la web al añadirla a la pantalla de inicio (iOS)

Este documento explica cómo se resuelve el icono que aparece cuando alguien añade la web de Todoer a la pantalla de inicio del iPhone desde Safari, qué restricciones impone iOS y cómo quedó resuelto.

## Objetivo

Que el acceso directo muestre el icono de Todoer (disco negro con anillo y T blanca) y que se vea igual con la pantalla de inicio en modo Default, Dark, Clear o Tinted.

## Qué lee iOS al crear el acceso directo

- iOS usa la etiqueta `apple-touch-icon` del HTML. Si el diálogo de compartir y el de "Añadir a pantalla de inicio" muestran un icono, sale de ahí.
- Si la web declara que se puede abrir como app (metas `apple-mobile-web-app-capable` o `mobile-web-app-capable`), el diálogo activa por defecto "Abrir como app web". En ese modo iOS busca el icono en el manifiesto web. Si el manifiesto no existe o no tiene iconos, genera un icono falso con la primera letra del nombre sobre el color del tema. Por eso hace falta un manifiesto con iconos.
- El icono se guarda en el momento de añadir el acceso directo. Cambiar la imagen en el servidor no actualiza los accesos directos ya creados.
- Las zonas transparentes de la imagen se rellenan con un color sólido (negro en la mayoría de informes), así que el icono tiene que ser totalmente opaco.
- El `background_color` del manifiesto no influye en el icono de iOS. Se mantiene solo por coherencia con la pantalla de arranque.

## Restricciones

1. **Una web no puede declarar un icono distinto para Dark o Tinted.** Las variantes oscura y tintada existen solo para apps nativas. No hay un marcado oficial para webs, ni en el HTML ni en el manifiesto. Ningún proyecto consultado ha encontrado una forma verificada de hacerlo.
2. **iOS transforma automáticamente los iconos de webs cuando la pantalla de inicio está en Dark.** Lo observado es que un icono con fondo blanco pasa a fondo oscuro, y que todo lo que tenga ese mismo blanco, como el anillo y la T, se oscurece con él. El disco negro no cambia. El resultado es un icono casi ilegible.
3. **Los iconos que ya son oscuros no se alteran.** Un icono con fondo oscuro y la marca clara o de color se ve igual en Dark y en Light. Es la única solución que usan los proyectos que lo han resuelto: el fondo oscuro va incluido en la imagen.
4. **Los modos Clear y Tinted se ven mal para cualquier icono de web.** No hay solución conocida y se acepta.
5. **No se puede conservar el cuadrado blanco original y que se vea igual en Dark.** Es una consecuencia directa de las restricciones 2 y 3. Hay que elegir entre el cuadrado blanco, que se oscurece en Dark, y un fondo oscuro, que es igual en los dos modos. Se eligió el fondo oscuro.
6. **La caché del iPhone es agresiva.** Safari puede conservar el HTML y el icono anteriores. Hay que cambiar el nombre de los ficheros del icono y probar desde una pestaña privada.

La explicación del punto 2 es una deducción a partir de capturas reales de un iPhone con iOS 26 y de informes de otros proyectos. No está documentada por Apple.

## Qué se probó y qué pasó

| Intento | Resultado |
|---|---|
| Icono original con cuadrado blanco | Bien en Light. En Dark, fondo, anillo y T se oscurecen. |
| Mismo dibujo con el cuadrado negro y trazos blancos | Dark estable, pero el disco se funde con el fondo y el icono se percibe como el original con los colores invertidos. |
| Mismo dibujo con trazos en coral sobre negro | Igual en Light y en Dark. Funcionó, pero era otro icono. |
| Icono original con el cuadrado blanco sustituido por un gris grafito | Igual en Light y en Dark. Es la solución final. |

## Solución final

El icono es el dibujo original con las mismas proporciones: disco negro puro, anillo blanco y T blanca. El cuadrado blanco se sustituye por un gris grafito oscuro, `#1C1C1E`. Como el disco es negro puro y el fondo es grafito, el disco se distingue del fondo sin llegar a ser blanco.

Propiedades de la imagen:

- PNG opaco, sin canal alfa, en sRGB.
- Tres tamaños: 180, 192 y 512 píxeles.
- Sin esquinas redondeadas ni sombras. iOS aplica su propia máscara.

### Piezas de la web

- **HTML**: una etiqueta `apple-touch-icon` de 180 píxeles con `sizes`, una etiqueta `icon` de 192 píxeles y un enlace al manifiesto.
- **Manifiesto web**: nombre, `start_url`, `scope`, `display` en `standalone`, `background_color` con el color del grafito y los tres iconos.
- **Ficheros**: los iconos versionados en una carpeta propia y una copia del icono de 180 en la raíz con el nombre `apple-touch-icon.png`, porque iOS también la pide por defecto. Hay copias de 192 y 512 en la raíz.
- **Caché**: el HTML y el manifiesto se sirven con `Cache-Control: no-cache` en la configuración de Firebase Hosting, para que ningún dispositivo se quede con una página antigua.
- **Versionado**: el número de versión forma parte del nombre del fichero y no de una query. Para cambiar el icono se generan ficheros con un nombre nuevo y se actualizan el HTML y el manifiesto.

### Cómo regenerar el icono

Se parte del icono maestro de 1024 píxeles de la app nativa y se sigue este proceso:

1. Rellenar un lienzo de 1024 × 1024 con el color `#1C1C1E`.
2. Recortar con un círculo centrado en el lienzo de 388 píxeles de radio. Es un radio justo dentro del borde negro del disco original, así no se cuela nada del blanco exterior.
3. Dibujar dentro del círculo la imagen original a escala 1.
4. Exportar como PNG sin canal alfa.
5. Reducir con `sips -z 180 180`, `sips -z 192 192` y `sips -z 512 512`.

Un script de Swift con CoreGraphics lo hace en pocas líneas:

```swift
import CoreGraphics
import ImageIO
import Foundation

let args = CommandLine.arguments            // origen, destino
let n = 1024
let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil)!
let img = CGImageSourceCreateImageAtIndex(src, 0, nil)!
let ctx = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
ctx.setFillColor(CGColor(red: 28.0/255, green: 28.0/255, blue: 30.0/255, alpha: 1))
ctx.fill(CGRect(x: 0, y: 0, width: n, height: n))
let c = CGFloat(n) / 2
ctx.addEllipse(in: CGRect(x: c - 388, y: c - 388, width: 776, height: 776))
ctx.clip()
ctx.draw(img, in: CGRect(x: 0, y: 0, width: n, height: n))
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL,
                                           "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
CGImageDestinationFinalize(dest)
```

Si el icono maestro cambia de tamaño o de proporciones, hay que ajustar el radio del recorte para que quede dentro del borde negro del disco.

## Cómo probarlo en un iPhone

1. Borrar el acceso directo anterior de la pantalla de inicio.
2. Cerrar Safari del todo.
3. Abrir una pestaña privada y entrar en la web con una query nueva, por ejemplo con `?i=` seguido de un número que no se haya usado. Así Safari no reutiliza ningún icono guardado.
4. Entrar siempre por el dominio de `firebaseapp.com`, no por el de `web.app`. El login con Google en iOS solo funciona en el dominio que coincide con el del servicio de autenticación.
5. Compartir, "Añadir a pantalla de inicio". El icono que se ve en el diálogo es el que se guardará.
6. Cambiar la pantalla de inicio entre Default y Dark desde Personalizar y comprobar que el icono no cambia.

## Limitaciones conocidas

- El cuadrado blanco del icono original no se conserva. A cambio, el icono es igual en todos los modos.
- En Clear y Tinted el icono se ve peor que en Default y Dark, como cualquier icono de web.
- Si en el futuro Apple documenta variantes de icono para webs, esta solución se podrá revisar.
- Los accesos directos ya creados no se actualizan solos. Hay que borrarlos y volver a añadirlos.
