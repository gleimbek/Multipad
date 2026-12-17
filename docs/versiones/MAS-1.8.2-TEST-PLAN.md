# Multipad 1.8.3 — MAS demo / prueba de aceptación

## Cambios incluidos

- El modo examen queda forzado al importar y crear assignments. El alumno no puede desactivarlo.
- El bloqueo de pegado externo queda siempre activado.
- En assignments sin archivos iniciales, el alumno puede crear archivos nuevos desde Multipad. Los documentos creados se vinculan a la sesión del assignment y quedan sujetos al bloqueo de pegado.
- Al abrir un assignment por primera vez se solicitan código de estudiante y nombre. Ambos quedan asociados a la sesión y a la entrega.
- El ZIP de entrega contiene un único archivo `entrega.cifrada.json`. El contenido se cifra con AES-256-GCM y la clave AES se envuelve con la clave pública RSA-OAEP del docente.
- Al crear la clave del docente se solicita una contraseña, se protege la clave privada con PBKDF2 + AES-GCM y se descarga un backup `.mpkey` cifrado. La clave privada no se incluye en el assignment ni en la entrega.
- En Revisar entregas se puede importar el backup `.mpkey`; el docente introduce la contraseña al descifrar la primera entrega.
- El código del estudiante se muestra en Revisar entregas y se incluye en el CSV.
- Mientras hay una sesión de estudiante activa, el menú Aula muestra únicamente acciones de estudiante; las funciones docentes también rechazan su apertura desde ese estado.
- El alumno puede renombrar archivos que haya creado en un assignment sin archivos iniciales; el índice de archivos se actualiza sin desplazar el historial de escritura.
- El ZIP incluye `LEEME.txt`, `submission_info.json` y `protected_data/entrega.cifrada.json`. Solo los metadatos no sensibles quedan visibles; los archivos y el historial permanecen cifrados.
- El historial de escritura también se conserva en assignments que comienzan vacíos.
- Se oculta la acción Comprobar al alumno y se elimina de las acciones del menú del estudiante.
- Se incrementa la versión del caché del service worker para forzar la descarga de los archivos actualizados.

## Prueba manual recomendada

1. Publicar el contenido de esta carpeta en el hosting y abrir Multipad en una ventana nueva.
2. En Aula → Crear ejercicio, completar título e instrucciones y activar **Students will start with an empty project (no starter files)**.
3. Confirmar que la sección 3 muestra Modo examen obligatorio y que sus controles no se pueden desactivar.
4. Exportar el `.mpaula`. Debe solicitar dos veces la contraseña del docente. Después, pulsar **Descargar backup de clave (.mpkey)** y guardar ese archivo en un lugar seguro.
5. Abrir el `.mpaula` en una sesión limpia del navegador. Debe pedir primero el código del estudiante y después el nombre.
6. Crear desde Multipad dos archivos (por ejemplo `index.html` y `style.css`) y escribir manualmente contenido.
7. Intentar pegar texto externo y arrastrar texto desde fuera. Debe bloquearse. El alumno debe poder seguir escribiendo y creando archivos.
8. Entregar. El ZIP debe contener `LEEME.txt`, `submission_info.json` y `protected_data/entrega.cifrada.json`, no archivos de código legibles ni `entrega.json` en texto plano.
9. En el navegador del docente, abrir Aula → Revisar entregas. Si es otro navegador/perfil, importar primero el `.mpkey`. Seleccionar el ZIP; Multipad debe solicitar la contraseña y luego mostrar el código y nombre del estudiante.
10. Abrir la entrega y comprobar que los archivos del alumno se restauran. Revisar la reproducción del historial.

## Límites que siguen vigentes

- El código y el nombre los introduce el alumno; sin un servidor institucional no se verifica que correspondan a la persona real.
- El backup `.mpkey` es imprescindible para recuperar la clave privada si se borra el almacenamiento del navegador o se cambia de dispositivo. La contraseña no permite reconstruir la clave si se pierde el backup.
- El navegador no puede impedir absolutamente que un alumno use otro dispositivo o software externo, ni probar por sí solo que cada carácter fue escrito físicamente a mano.
- Esta demo conserva el flujo de archivos de código de texto. La incorporación de imágenes y archivos ZIP como materiales iniciales del assignment todavía requiere una capa de recursos binarios y su restauración en el espacio de trabajo; no debe considerarse implementada en esta versión.
- La entrega se adjunta manualmente en Canvas. Multipad no la envía silenciosamente a Canvas.
