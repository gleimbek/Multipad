# Multipad 1.8.12 — entregas automáticas en Supabase

## Cambios
- Submit genera el ZIP habitual con los archivos del alumno y `register.txt` y lo envía automáticamente al backend Supabase.
- El editor solo cierra y limpia la sesión temporal después de recibir confirmación del servidor. Si el envío falla, el trabajo permanece abierto para reintentar.
- Review Submissions ya no depende de importar ZIP locales: consulta Supabase al abrirse y actualiza la lista cada 15 segundos.
- Tabla de revisión con ID, Student Name, Date y File; permite descargar el ZIP original o abrir sus archivos en Multipad.
- El acceso a la lista y a las descargas requiere la contraseña docente guardada como secreto en Supabase.
- Los ZIP se guardan en un bucket privado y se descargan mediante enlaces firmados temporales.
- Se conserva el flujo visual y la estructura general de la versión 1.8.11.

## Archivos nuevos
- `js/aula-cloud.js`: URL del proyecto y publishable key.
- `supabase/migrations/202612150001_multipad_submissions.sql`: tabla privada e bucket privado.
- `supabase/functions/multipad-submissions/index.ts`: endpoint para guardar, listar y descargar entregas.
- `SUPABASE-SETUP.md`: pasos de configuración y despliegue.

## Verificación realizada
- Sintaxis de todos los módulos JavaScript comprobada con Node.js.
- Estructura del ZIP final y contenido de los archivos de configuración comprobados.
- No se pudo ejecutar una prueba de extremo a extremo contra el proyecto Supabase ni probar la interfaz en Chrome desde este entorno. Para que la nube funcione, el SQL y la Edge Function incluidos deben estar aplicados/desplegados en Supabase.
