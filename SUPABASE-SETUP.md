# Configuración de entregas automáticas de Multipad

Esta versión guarda el ZIP de cada alumno en el bucket privado `multipad-submissions` y crea el registro correspondiente en `public.multipad_submissions`. Review Submissions consulta la tabla al abrirse y vuelve a consultar cada 15 segundos.

## 1. Ejecutar el SQL

En el proyecto Supabase configurado en `js/aula-cloud.js`, abrir **SQL Editor**, pegar y ejecutar el contenido de:

`supabase/migrations/202612150001_multipad_submissions.sql`

La tabla y el bucket son privados. No se crean políticas de lectura/escritura para usuarios anónimos.

## 2. Configurar la Edge Function

La función está en:

`supabase/functions/multipad-submissions/index.ts`

En Supabase, crear/desplegar la Edge Function con el nombre exacto `multipad-submissions`. En la configuración de la función, desactivar la verificación JWT del gateway (equivalente a `verify_jwt = false` en `supabase/config.toml`). La aplicación envía la publishable key únicamente en el encabezado `apikey`; no la envía como Bearer porque una publishable key no es un JWT de usuario. La propia función valida la contraseña docente en las operaciones `list` y `download`.

Configurar el secreto **MULTIPAD_TEACHER_PASSWORD** con una contraseña larga y exclusiva. No colocar esa contraseña en el código ni en el archivo `.mpaula`.

La función utiliza las variables de entorno estándar de Supabase `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. La `service_role` key debe permanecer exclusivamente en el entorno seguro de la Edge Function; nunca copiarla al frontend.

Con Supabase CLI, desde la carpeta del proyecto:

```bash
supabase secrets set MULTIPAD_TEACHER_PASSWORD="REEMPLAZAR_POR_UNA_CONTRASENA_LARGA"
supabase functions deploy multipad-submissions --no-verify-jwt
```

Si se despliega desde el Dashboard, crear la función y configurar el secreto allí; asegurarse de que la verificación JWT de la función esté desactivada.

## 3. Flujo de uso

1. El docente crea y exporta el assignment `.mpaula` normalmente.
2. El estudiante abre el assignment, trabaja y pulsa **Submit**.
3. Multipad crea el ZIP con los archivos del estudiante y `register.txt`, lo envía a la Edge Function y espera confirmación de almacenamiento.
4. Si Supabase confirma la entrega, Multipad cierra la sesión del alumno y limpia únicamente los documentos temporales del assignment. Si falla la conexión, la sesión permanece abierta para reintentar.
5. El docente abre **Review Submissions**, introduce la contraseña docente y ve las entregas almacenadas. La lista se actualiza automáticamente cada 15 segundos; también hay un botón para actualizar manualmente.

## Seguridad y límites

- El bucket de entregas es privado; la descarga se realiza mediante enlaces firmados de corta duración, generados después de validar la contraseña docente.
- La contraseña docente es compartida para este panel en esta versión. Cualquier persona que conozca esa contraseña puede consultar todas las entregas del proyecto.
- La acción de envío está abierta para que los alumnos puedan entregar sin iniciar sesión. El servidor valida los campos y el tamaño/formato básico del ZIP, pero esta versión no implementa un sistema de matrícula o lista de IDs autorizados ni protección avanzada contra envíos abusivos.
- Tamaño máximo del ZIP: 15 MB.


## Diagnóstico de conexión en 1.8.13

- La llamada del navegador usa `apikey` y `Content-Type`, siguiendo el ejemplo `fetch` oficial de Supabase Functions.
- Se eliminó `Authorization: Bearer <publishable-key>` para evitar tratar la publishable key como JWT.
- Se amplió la respuesta CORS para permitir `apikey`, `content-type`, `x-client-info` y `x-supabase-api-version`.
- Si el navegador no puede establecer conexión (error de red/CORS/función ausente), Multipad muestra una explicación que indica qué comprobar.
- Después de actualizar el ZIP, hay que volver a desplegar la Edge Function incluida con `--no-verify-jwt`; cambiar solo los archivos del editor no actualiza la función que ya está en Supabase.


## Cambios en 1.8.14
- **Configura siempre `MULTIPAD_TEACHER_PASSWORD` antes de publicar Multipad.**
- Review Submissions **no pide contraseña** por defecto. El secreto `MULTIPAD_TEACHER_PASSWORD` es opcional; si lo defines, Multipad lo solicitará al abrir Review Submissions. Sin él, las entregas son visibles para cualquiera con la URL y la publishable key del proyecto.
- Submit descarga una copia del ZIP en el dispositivo del alumno antes de enviarla.
- Hay que volver a desplegar la función: `supabase functions deploy multipad-submissions --no-verify-jwt`.
