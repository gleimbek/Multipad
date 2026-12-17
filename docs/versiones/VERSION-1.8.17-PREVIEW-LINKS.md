# Multipad 1.8.17 — navegación entre páginas en la vista previa y salida limpia del ejercicio

## Salir del ejercicio
"Salir del ejercicio" ahora cierra todo lo del ejercicio (pestañas, vista previa y barra) y el editor vuelve a su modo normal. Los archivos se conservan en su carpeta.

## Vista previa de proyectos con varias páginas
- Los enlaces del menú (`<a href="otra.html">`), los formularios con `action`, `location.href = '...'`, `location.assign/replace(...)` y `window.open('pagina.html')` abren la otra página del proyecto dentro de la vista previa, en vez de dar "Error response".
- Los enlaces a imágenes (.png, .jpg, .svg…), sonidos (.mp3, .wav, .ogg…) y videos (.mp4, .webm) los muestran dentro de la vista previa.
- Botón "Atrás" en la barra de la vista previa; `history.back()` también funciona.
- Los enlaces externos (https://…) se abren en una pestaña nueva.
- Si falta la página, aparece un aviso claro en lugar de un error.
- Las imágenes y sonidos que el código llama por nombre (`new Audio('sonido.mp3')`, `img.src = 'foto.png'`) también se cargan.
- El panel lateral de archivos ahora acepta audio y video además de imágenes.
- Las rutas relativas (`pages/contacto.html`, `../img/foto.png`) funcionan con carpetas abiertas; con archivos abiertos en Multipad se busca por nombre.

## Limitaciones
- Un `<iframe src="otra.html">` dentro de la página no se resuelve.
- Los destinos de `location` construidos con código muy complejo (por ejemplo, lógica larga en varias líneas) pueden no interceptarse.
