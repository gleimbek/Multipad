# Multipad 1.9.0: ejercicios con imágenes, audio y video, y entrega que vacía el editor

## Docente: crear ejercicio
- "Archivos para el alumno" tiene dos partes: código (Documentos del espacio) e imágenes, audio y video (Imágenes). Cada una tiene su botón para agregar desde el equipo; también se pueden arrastrar.
- Lo que se agrega queda en el editor, en la carpeta `Ejercicios/<título>`, y marcado para el ejercicio.
- El archivo .mpaula lleva dentro el código y la multimedia.
- Se quitó "Mostrar al alumno el resultado de las pruebas".
- Límites: imagen 15 MB, audio o video 30 MB, 60 MB en total.

## Alumno
- Al abrir el .mpaula, el código aparece en Documentos del espacio y la multimedia en Imágenes.
- Puede crear archivos nuevos aunque el ejercicio traiga archivos. Sigue sin poder pegar texto de fuera ni abrir otros archivos de código.

## Entrega
- El ZIP lleva el código y también las imágenes, el audio y el video. Máximo 14.5 MB. Si no cabe todo, se omiten primero los archivos que dio el docente y se anota en register.txt.
- Después de enviar, Multipad se vacía: documentos, imágenes, carpetas, pestañas, nombre y código del alumno, vista previa, consola y otras ventanas. La página se recarga para que no quede ningún proceso.
- Si hay archivos ajenos al ejercicio, se avisa y se pueden descargar antes.
- Se conservan los ajustes (tema, idioma) y, si los hay, "Mis ejercicios" y las claves del docente.
- Si el envío falla, no se borra nada.

## Vista previa (Run)
- `location.href = 'https://…'` rompía todo el script de la página. Corregido.
- Al ejecutar se cierra el panel de instrucciones, que tapaba la vista previa.
- `otra.html#seccion` baja hasta la sección. Los enlaces a archivos de texto muestran su contenido.
- `<iframe src="otra.html">` muestra la página del proyecto.
- Formularios: los externos abren una pestaña nueva y los que no tienen `action` recargan la página.
- Se respeta `preventDefault()` en enlaces y formularios.
- `href="www.sitio.com"` sin `https://` explica el error y ofrece el enlace correcto.

## Limitación
- `localStorage` no está disponible dentro de la vista previa, porque corre aislada del editor.
