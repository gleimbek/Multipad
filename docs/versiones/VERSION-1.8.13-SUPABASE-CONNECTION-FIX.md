# Multipad 1.8.13 — corrección de conexión Supabase

## Cambios
- La solicitud a la Edge Function envía la publishable key únicamente en `apikey`; elimina `Authorization: Bearer` con la publishable key.
- CORS de la Edge Function actualizado con los encabezados utilizados por la solicitud.
- Errores de red ahora indican que deben revisarse despliegue de la función, `verify_jwt` y CORS, en lugar de mostrar solo `Failed to fetch`.
- Se conserva el flujo de envío, registro, Storage privado y Review Submissions de 1.8.12.

## Importante
Para que el cambio de CORS llegue al servidor, se debe desplegar de nuevo `supabase/functions/multipad-submissions` en el proyecto correcto con `--no-verify-jwt`. La URL y publishable key del proyecto permanecen en `js/aula-cloud.js`.

## Verificación
La sintaxis JavaScript y el empaquetado ZIP se validan localmente. No se pudo hacer una llamada de red al proyecto Supabase desde este entorno, por lo que no se afirma que la entrega real esté ya confirmada.
