# Multipad 1.8.11 — ajustes Student / Teacher

- El docente exporta el assignment como `.mpaula` sin crear ni proteger una clave y sin contraseña.
- Se retiraron las opciones de publicar en la nube, copiar enlace, enlace local y backup de clave.
- No se solicita al docente una lista de IDs autorizados.
- El alumno conserva su identidad ingresada al iniciar; Submit reutiliza ID y nombre.
- El menú Student conserva Exit Assignment.
- El ZIP de entrega contiene los archivos del espacio del assignment y `register.txt` (ID, nombre, fecha/hora y título del assignment), sin carpetas ni metadatos auxiliares.
- Al entregar, se cierran las pestañas temporales del assignment, se eliminan solo sus documentos temporales y el editor vuelve al modo normal; los documentos personales fuera de esa carpeta se conservan.
- Review Submissions se simplificó: importar ZIP, visualizar ID/nombre/assignment/fecha, descargar el ZIP recibido y abrir los archivos.
- Se retiraron Descargar tabla e Importar backup de clave.
- Se mantiene compatibilidad de lectura con entregas ZIP de versiones anteriores.

## Alcance de verificación
Se validan sintaxis de módulos y estructura del ZIP. La prueba de flujo real en Chrome (docente → exportar → alumno → entregar → importar en Review Submissions) debe completarse en el equipo destino.
