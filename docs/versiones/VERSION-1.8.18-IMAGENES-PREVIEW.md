# Multipad 1.8.18: imágenes en su sección y vista previa limpia al entregar

## Sección Imágenes
- Los .svg aparecen en Imágenes y ya no en Documentos del espacio, incluidos los que ya estaban guardados. Al tocarlos se ve la imagen y se abre su código para editarlo.
- Las imágenes que se abren desde una carpeta conectada también se guardan en Imágenes.
- Se pueden soltar archivos del equipo en el panel lateral.
- Durante un ejercicio se puede soltar una imagen en el editor (antes solo funcionaba el botón de agregar imágenes).

## Vista previa (Run)
Estas formas de enlazar una imagen no se mostraban y ahora sí:
- Sin comillas: `<img src=foto.png>`.
- Con barra invertida de Windows: `<img src="images\foto.png">`. En un servidor conviene escribir `/`.
- Con un `>` dentro de otro atributo: `<img alt="a > b" src="foto.png">`.
- Nombres con ñ o acentos creados en macOS.
- `url(../img/foto.png)` dentro de un .css que está en una subcarpeta del proyecto.

## Al entregar o salir del ejercicio
- Se vacían la vista previa, la consola, la entrada (stdin) y el historial de "Atrás", y se cierra el panel Run.
- La ventana aparte de vista previa vuelve a "Esperando contenido…".
- Si el envío falla, todo queda como estaba para reintentar.

## Limitación
- El ZIP de la entrega lleva los archivos de texto y los .svg del ejercicio. Las imágenes png, jpg, webp, etc. de la sección Imágenes no viajan en el ZIP.
