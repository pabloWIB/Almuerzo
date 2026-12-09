# Instalación

## Desarrollo local

Requiere Node.js 24. No hay dependencias que instalar.

```sh
cp .env.example .env.local
npm run dev          # http://127.0.0.1:4173
npm test
npm run check
```

Cambia `APP_ORIGIN` al origen local. Sin Supabase funciona el modo invitado: las decisiones se guardan en el navegador y el acceso por correo y la comunidad muestran que no están disponibles. La interfaz nunca simula cuentas ni envíos.

## Base de datos (Supabase)

Todos los objetos de la aplicación viven en el esquema **`mi_almuerzo`**; no se crean tablas en `public` ni triggers sobre `auth.users`. Puede compartir un proyecto Supabase existente.

1. En **SQL Editor**, ejecuta una sola vez `database/INSTALAR.sql`. Reúne las migraciones 001 a 004 en una transacción; como alternativa, ejecuta esos cuatro archivos en orden (no ambos métodos).
2. En **Integrations → Data API → Settings → Exposed schemas**, añade `mi_almuerzo` conservando los esquemas existentes y guarda.
3. Comprueba que la API lo expone:

   ```sh
   curl "$SUPABASE_URL/rest/v1/profiles?select=username&limit=1" \
     -H "apikey: $SUPABASE_PUBLISHABLE_KEY" -H "Accept-Profile: mi_almuerzo"
   ```

   Debe responder `[]` (o filas), no `PGRST106`. Si el panel guarda el esquema pero la respuesta sigue siendo `PGRST106`, vuelve a guardar: PostgREST recarga su configuración y en proyectos pequeños el primer intento puede agotar el tiempo. Los registros de PostgREST deben mostrar más relaciones cargadas después del cambio.

Las sesiones usan cookies HttpOnly, SameSite=Lax y Secure en HTTPS. RLS limita las decisiones a su propietario; solo los favoritos de perfiles publicados se exponen a la comunidad. La clave de servicio se usa únicamente en el servidor para generar códigos de acceso y gestionar el contacto.

## Correo (Resend)

El acceso por correo genera el código con la API administrativa de Supabase y lo envía directamente con Resend, con su propia plantilla; no cambia el SMTP ni las plantillas globales del proyecto Supabase. Verifica el dominio del remitente en Resend y configura `CONTACT_FROM_EMAIL` con ese dominio.

Los límites de frecuencia usan huellas HMAC de IP y correo: cinco solicitudes por hora por huella y 60 segundos entre códigos al mismo correo. Los códigos nunca aparecen en respuestas JSON ni en registros.

## Variables

Todas están documentadas en [`.env.example`](../.env.example). Las claves nunca llegan al navegador ni al repositorio.

| Variable | Uso |
| --- | --- |
| `APP_ORIGIN` | Origen HTTPS definitivo; las escrituras rechazan otros orígenes |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Cuentas, favoritos y comunidad con RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor: códigos de acceso y contacto |
| `RESEND_API_KEY`, `CONTACT_FROM_EMAIL` | Envío de códigos, avisos y respuestas |
| `CONTACT_TO_EMAIL`, `CONTACT_ADMIN_EMAILS` | Destino de avisos y cuentas con acceso a la bandeja |
| `CONTACT_RATE_SECRET`, `CRON_SECRET` | Secretos aleatorios de al menos 32 caracteres |
| `AUTH_PROTECTED_EMAILS` | Correos que nunca pueden entrar por código (p. ej. cuentas de operador) |
| `AUTH_EMAIL_READY`, `CONTACT_ENABLED` | Activan acceso por correo y formulario cuando todo lo anterior está comprobado |

## Publicación en Vercel

Importa el repositorio como proyecto sin framework (salida `public`, Node.js 24), añade las variables y despliega. `vercel.json` define cabeceras de seguridad (CSP sin scripts en línea), las rutas de la app y el cron diario `/api/cron/contact`. Activa **Web Analytics** en el proyecto: la página carga `/_vercel/insights/script.js`, que no usa cookies.

Después de cada cambio de variables, vuelve a desplegar. Verifica el certificado, el acceso por correo con dos usuarios distintos y el formulario de contacto antes de anunciar el servicio.

## Catálogo

269 fichas públicas del sitio oficial de domicilios de Crepes & Waffles, consultadas el 8 de diciembre de 2026, en 23 categorías. Las fotos se sirven desde sus URL oficiales mediante `/api/photo/<id>`, con caché y lista cerrada de productos; no se guardan en el repositorio. Sus derechos y las marcas pertenecen a Crepes & Waffles.

`product_availability` permite añadir disponibilidad verificada por ciudad, producto, fuente y fecha. Los votos de la comunidad indican popularidad, no disponibilidad.
