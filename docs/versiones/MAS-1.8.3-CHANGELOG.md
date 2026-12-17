# Multipad 1.8.3 — correcciones MAS

## Cambios
- Menú Aula restringido a acciones de estudiante durante una sesión activa.
- Bloqueo adicional de entrada a las pantallas docentes Crear ejercicio, Mis ejercicios y Revisar entregas mientras hay una sesión activa.
- Renombrado de archivos creados por el alumno en assignments sin archivos iniciales; se conserva el orden de índices del historial.
- ZIP de entrega con instrucciones para el docente (`LEEME.txt`), metadatos no sensibles (`submission_info.json`) y contenido cifrado en `protected_data/entrega.cifrada.json`.
- Revisar entregas informa que solicitará la contraseña y que debe importarse el backup `.mpkey` si la clave privada no está en ese navegador.
- Caché del service worker incrementada a `multipad-mas-demo-1.8.3`.

## Límites
- El nombre y el código son declarados por el estudiante; sin autenticación institucional en un servidor no se verifica la identidad real.
- El backup `.mpkey` y su contraseña siguen siendo necesarios para recuperar la clave privada en otro navegador o dispositivo.
- La entrega se adjunta manualmente en Canvas.
- Esta demo no incorpora todavía materiales iniciales binarios (imágenes/ZIP).
