# Separación del servicio de WhatsApp

La aplicación web envía operaciones al worker por la red privada de Railway. El worker es el único que se conecta a WhatsApp y guarda las credenciales en PostgreSQL. Los enlaces QR y el estado siguen en los paneles autorizados de Ludox.

La autenticación privada usa una clave derivada de la referencia compartida de PostgreSQL. Para separar esa clave de la conexión, se puede configurar el mismo `WHATSAPP_WORKER_TOKEN` explícito en ambos servicios.

## Corte de producción

1. En el backend actual, mantener el volumen y activar temporalmente `WHATSAPP_GENERAL_EN_BD=true` mientras todavía es el único dueño de las conexiones. Verificar que el número general y los grupos vinculados vuelvan a aparecer conectados y que PostgreSQL tenga las entradas `creds` correspondientes en `whatsapp_sesion_datos`. Consultar solo si existen las filas, sin exportar sus valores. El respaldo local se conserva durante esta etapa.
2. Crear el servicio privado de Railway con `npm run start:whatsapp`, healthcheck `/salud`, una réplica, la referencia a la conexión existente de la base de datos. Mantenerlo desactivado inicialmente. Replicar las variables que usan sus tareas, incluidas las de resultados, alertas y `PUBLIC_BASE_URL` si aplica. Usar una rama de despliegue exclusiva para WhatsApp para que un push a la rama de la web no reconstruya este servicio.
3. Configurar el backend web con `WHATSAPP_WORKER_URL=http://<servicio>.railway.internal:<puerto>`. Al terminar ese despliegue, esperar el cierre de la instancia anterior antes de activar `WHATSAPP_BOT_ACTIVADO=true` en el worker. Configurar un margen de apagado de al menos 10 segundos en Railway para cerrar conexiones sin desvincular el teléfono.
4. Verificar estado, chats autorizados, comandos y envíos desde una sesión enlazada. Desplegar solo la web y comprobar que el worker mantiene su misma instancia. Reiniciar solo el worker y verificar que vuelven las sesiones guardadas sin QR.

Para volver al backend anterior, apagar primero el worker. Retirar la URL del backend, mantener el almacenamiento de sesión en PostgreSQL y habilitar allí el bot. Si WhatsApp ha revocado un vínculo, corresponde volver a vincular ese número desde el panel.
