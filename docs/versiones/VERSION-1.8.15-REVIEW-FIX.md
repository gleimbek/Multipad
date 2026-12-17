# Multipad 1.8.15 — corrección de Review Submissions

## Cambios
- La contraseña docente (si el servidor la exige) se pide ANTES de abrir el panel Review. Antes, el aviso se abría encima del panel y al cerrarse lo cerraba también, dejando la pantalla vacía.
- Si el servidor responde 401, el aviso explica que la Edge Function desplegada es anterior a 1.8.14 o que `MULTIPAD_TEACHER_PASSWORD` sigue configurado.
- Errores de red o función no desplegada se muestran dentro del panel, con el botón "Actualizar entregas".
- Submit funciona también en páginas sin `crypto.randomUUID` (http:// o file://): usa un generador de ID alternativo.

## Para que Review muestre las entregas sin contraseña
1. Volver a desplegar la función: `supabase functions deploy multipad-submissions --no-verify-jwt`
2. Borrar el secreto si existe: `supabase secrets unset MULTIPAD_TEACHER_PASSWORD`

## 1.8.16
- Mensajes más discretos: el alumno ya no ve el nombre del servicio en sus avisos. Al enviar solo ve "Enviando entrega…" y, al terminar, "Entrega enviada. Tu ZIP quedó descargado en tu dispositivo."
- El panel Review muestra solo el número de entregas.
