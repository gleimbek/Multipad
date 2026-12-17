# Multipad 1.8.14 — descarga local, sin duplicados y Review sin contraseña

## Cambios
- **Submit descarga el ZIP en el dispositivo del alumno** (antes de enviarlo), y además lo guarda en Supabase con ID, nombre y hora. Si falla la red, el alumno conserva su copia.
- **Sin duplicados:** cada intento de entrega usa un `submission_id`; un reintento con el mismo contenido reutiliza el ID (el servidor responde `duplicate: true`) y no vuelve a descargar el ZIP.
- **Review Submissions ya no pide contraseña docente.** `MULTIPAD_TEACHER_PASSWORD` pasó a ser opcional: si no está configurado, `list` y `download` están abiertos. Si se configura, Multipad la pedirá automáticamente.
- La tabla de revisión muestra la **hora de recepción del servidor** (`created_at`); al pasar el cursor se ve la hora del ZIP en el dispositivo del alumno.

## Importante
Hay que **volver a desplegar** la Edge Function: `supabase functions deploy multipad-submissions --no-verify-jwt`.
El SQL no cambia.

## Seguridad
Sin contraseña, cualquiera que tenga la URL y la publishable key (visibles en `js/aula-cloud.js`) puede listar y descargar todas las entregas (ID, nombre y código de los alumnos). Para volver a protegerlo basta definir el secreto `MULTIPAD_TEACHER_PASSWORD`; no requiere cambios en el editor.
