# Contacto de Almuerzo

## Páginas

- `/`: landing pública; `/app`: menú, favoritos y perfiles.
- `/contacto`: canales oficiales y formulario.
- `/contacto/gestion`: bandeja privada. Exige una cuenta por correo autorizada en `lib/contact-access.mjs` o en `CONTACT_ADMIN_EMAILS`.
- `/privacidad`, `/cookies`, `/terminos`, `/aviso-legal`: responsable del tratamiento y condiciones del servicio.

## Puesta en marcha

1. Instala la base de datos y expón `mi_almuerzo` ([Instalación](INSTALACION.md)).
2. Configura en el servidor `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL`, `CONTACT_ADMIN_EMAILS`, `CONTACT_RATE_SECRET` y `CRON_SECRET`. Rotar `CONTACT_RATE_SECRET` reinicia las huellas del límite de frecuencia.
3. Entra por correo con la cuenta de administración; su dirección exacta debe estar en la configuración del servidor (`lib/contact-access.mjs` o `CONTACT_ADMIN_EMAILS`). No se asignan administradores desde el perfil ni desde metadatos editables.
4. El cron `/api/cron/contact` (diario, 07:20 UTC) usa `CRON_SECRET`. Elimina huellas de más de 25 horas y casos resueltos o spam sin cambios durante 12 meses.
5. Activa `CONTACT_ENABLED=true`. Antes de eso, la página ofrece correo y WhatsApp sin simular recepción.

La API considera disponible el formulario cuando está activado y existen la base de datos, la clave de servidor y el secreto de frecuencia. Si el correo falla después de guardar, la solicitud queda registrada y el aviso pendiente.

## Gestión

La bandeja muestra el correo de la sesión activa. Si aún no has entrado, el botón «Iniciar sesión» devuelve a la bandeja después del código. Si la cuenta no está autorizada, «Cambiar de cuenta» cierra esa sesión y permite entrar con el correo de administración sin volver a la misma pantalla de acceso denegado.

La autorización exige una coincidencia exacta con la lista del proyecto en `lib/contact-access.mjs` o con `CONTACT_ADMIN_EMAILS`: una dirección con `+test` es una cuenta distinta y no hereda permisos de la dirección principal. El correo principal confirmado por el propietario está autorizado en la lista del proyecto. Para habilitar operadores adicionales, añádelos a `CONTACT_ADMIN_EMAILS` conservando las demás entradas y vuelve a desplegar. La interfaz nunca concede permisos; la API los comprueba en cada lectura y acción de la bandeja.

La bandeja filtra abiertas, en gestión, resueltas y spam, carga páginas de 25 y muestra autorización y respuestas. El texto nunca se inserta como HTML activo. Los datos de contacto no aparecen en perfiles ni en la comunidad. Conocer la URL o referencia no permite leer un mensaje.

La referencia `MA-…` se entrega solo después de confirmar el registro en la base de datos. No existe consulta pública por referencia ni correo. El visitante la conserva para consultar por los canales oficiales. No se envían confirmaciones automáticas a su correo: se evita convertir el formulario en un emisor de mensajes a terceros.

Los avisos van al destinatario configurado en `CONTACT_TO_EMAIL`. Las respuestas van al correo almacenado en la solicitud, nunca a uno arbitrario enviado desde el navegador del administrador. Se guardan antes de llamar al proveedor. Un envío confirmado resuelve el caso; uno fallido permanece pendiente y se reintenta con la misma clave y texto. «Enviada» significa aceptación por Resend, no entrega final ni lectura; revisa los rebotes en Resend.

Los reintentos de una respuesta o aviso se bloquean después de 23 horas, porque la idempotencia del proveedor dura 24 horas. Revisa primero la entrega en Resend cuando aparezca ese bloqueo. No crees una respuesta nueva sin comprobar el intento anterior. La interfaz conserva el texto pendiente. El cron realiza limpieza, no envíos: los avisos pendientes se revisan y reintentan desde la bandeja.

El formulario tiene campo trampa, validación de servidor y límite de cinco solicitudes por huella de IP y hora. Configura límites adicionales en el alojamiento si hay abuso. La huella usa HMAC con secreto privado. Los registros de infraestructura tienen retención independiente; configúrala con minimización de datos.

## Solicitudes de datos

Los motivos «Privacidad» y «Eliminación» llegan a esta bandeja. Verifica que quien solicita controla la cuenta antes de exportar o eliminar. No pidas documentos de identidad por el formulario. Para una supresión exclusiva de Almuerzo, elimina sus filas en `mi_almuerzo.user_states` y `mi_almuerzo.profiles` en una transacción, identificando al titular. **No elimines el usuario compartido de Supabase Auth** para una solicitud limitada a esta app: podría afectar otros servicios que compartan el proyecto. Revisa por separado los mensajes de contacto y cualquier solicitud sobre la identidad compartida. Los enlaces de listas compartidas contienen IDs de platos y no se revocan al eliminar una cuenta.

La limpieza no sustituye las solicitudes de supresión ni los plazos legales. Si existe una obligación de conservación, revisa el caso antes de cerrarlo. Configura también los registros y copias de seguridad de proveedores.

## Validación

`npm test` prueba los controladores en memoria, sustituyendo la red: no abren servicios externos ni envían correo.

Referencias: [Resend](https://resend.com/docs/api-reference/emails/send-email), [idempotencia](https://resend.com/docs/dashboard/emails/idempotency-keys), [seguridad del cron de Vercel](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#securing-cron-jobs).
