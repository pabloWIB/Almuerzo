# Almuerzo

**Elige qué pedir en Crepes & Waffles Colombia.** Desliza la carta plato a plato, guarda tus favoritos, compáralos y comparte tu selección.

**[almuerzo.wiblabs.com.co](https://almuerzo.wiblabs.com.co)** | [Instalación](docs/INSTALACION.md) | [Contacto y bandeja](docs/CONTACTO.md) | [Reportar un problema](https://github.com/pabloWIB/almuerzo/issues)

<p>
  <img src="docs/img/portada-escritorio.webp" alt="Portada de Almuerzo en escritorio" width="68%">
  <img src="docs/img/portada-movil.webp" alt="Portada de Almuerzo en móvil" width="24%">
</p>
<p>
  <img src="docs/img/app-escritorio.webp" alt="Elegir plato deslizando tarjetas" width="68%">
  <img src="docs/img/app-movil.webp" alt="La app en móvil" width="24%">
</p>
<p>
  <img src="docs/img/carta-escritorio.webp" alt="Carta completa con búsqueda y categorías" width="68%">
  <img src="docs/img/avatar-movil.webp" alt="Editor de avatar" width="24%">
</p>

## Funciones

- **Elegir plato:** tarjetas que se deslizan a la derecha para guardar y a la izquierda para descartar, con botones, teclado y deshacer.
- **La carta:** 269 productos en 23 categorías (almuerzo, bebidas, postres y helados, brunch), con búsqueda por nombre o ingrediente y filtros.
- **Favoritos y comparación:** revisa lo guardado, compara hasta tres opciones y comparte la lista por enlace.
- **Descartar grupos:** antes de empezar o durante la selección, descarta pendientes por ingrediente, preferencia o categoría completa. Revisa las coincidencias y deshaz todo el grupo con un toque; los favoritos se conservan.
- **Guardar la selección:** marca uno o varios favoritos para descargar imágenes PNG con fotos y nombres, en páginas de hasta seis platos. Puedes seleccionar todos tus favoritos con un toque. Las copias JSON para recuperar decisiones siguen disponibles en las opciones.
- **Sin registro:** como invitado todo se guarda en el navegador; puedes descargar y recuperar tus decisiones.
- **Cuenta por correo (opcional):** código de un solo uso para sincronizar entre dispositivos.
- **Perfil y comunidad:** nombre, usuario, ciudad y avatar; publicar tu perfil y tus favoritos es opcional. Popularidad por ciudad.
- **Avatares:** editor con todas las opciones del estilo Notionists de DiceBear (pelo, ojos, cejas, boca, nariz, ropa, gafas, barba, gesto, insignia, fondo y volteo).
- **Contacto:** formulario con referencia, límites de frecuencia y bandeja privada para responder por correo.
- **Legal y privacidad:** páginas de privacidad, cookies, términos y aviso legal; analítica sin cookies.

## Tecnología

| Parte | Detalle |
| --- | --- |
| Interfaz | HTML, CSS y JavaScript sin framework ni dependencias; tipografías abiertas autoalojadas |
| API | Funciones Node.js 24 en Vercel (`api/router.js`) |
| Datos | Supabase (Postgres + Auth) en el esquema `mi_almuerzo`, con RLS |
| Correo | Resend para códigos de acceso, avisos y respuestas |
| Seguridad | CSP sin scripts en línea, cookies HttpOnly, comprobación de origen, límites HMAC |
| Analítica | Vercel Web Analytics (sin cookies) |

```
api/        API: sesión, estado, perfiles, comunidad, contacto, fotos, avatares
lib/        Catálogo, validación, Supabase, correo y contacto
public/     Portada, app, páginas legales, estilos, iconos y OG
database/   Migraciones SQL (001–004) e instalador único
tests/      Pruebas con node:test (sin red ni servicios externos)
```

## Desarrollo

```sh
cp .env.example .env.local
npm run dev     # http://127.0.0.1:4173
npm test
npm run check
```

No hay dependencias. Sin Supabase funciona el modo invitado. La configuración completa está en [Instalación](docs/INSTALACION.md).

## Datos y fotografías

El catálogo se obtuvo del [sitio oficial de domicilios](https://domicilios.crepesywaffles.com/) el 8 de diciembre de 2026; disponibilidad y precios varían por ciudad y sede. Almuerzo es una aplicación independiente: las marcas y fotografías pertenecen a Crepes & Waffles, se sirven desde sus URL oficiales y no se incluyen en este repositorio. Publicar este código no concede derechos sobre ellas.

Las descripciones abreviadas se cotejaron con sus fichas oficiales el 9 de diciembre de 2026. Los detalles muestran el texto completo; las tarjetas mantienen un resumen visual para facilitar la selección.

Avatares [Notionists](https://www.dicebear.com/styles/notionists/) de Zoish (CC0 1.0), generados con [DiceBear](https://www.dicebear.com/). Tipografías Poiret One, Jost y Barlow Condensed bajo SIL Open Font License ([créditos](public/fonts/README.md)).

## Autor

Desarrollado por **[WIB Labs](https://wiblabs.com.co/)**: [GitHub](https://github.com/pabloWIB) | [LinkedIn](https://www.linkedin.com/company/wiblabs) | [Instagram](https://www.instagram.com/wib.labs/)

## Licencia

El código está bajo licencia [MIT](LICENSE). La licencia cubre solo el código de este repositorio: no las marcas, fotografías ni datos de la carta de Crepes & Waffles.
