# Portal de Selección en Google Apps Script

Réplica del portal (hoy en Supabase + Vercel) como **web app de Apps Script** con **Google Sheets** como base de datos y **Google Drive** para los PDF. Tiene las mismas funciones: Pipeline, Choferes y Ayudantes (base de camioneros y ayudantes), Estadísticas, Gráficos, Análisis, Informe (CSV de búsquedas y base de postulantes), PDFs, reaperturas y sustituciones, y la finalización automática a los 90 días hábiles.

## Cómo está armado

| Supabase | Apps Script |
|---|---|
| Tablas Postgres | Una hoja por tabla en la planilla (`busquedas`, `candidatos`, `estado_log`, `historial`, `psicotecnicos`, `verificaciones`, `archivos`, `profiles`) |
| `supabase-js` en el navegador | `client/gs-client.js`: misma API (`sb.from().select().eq()…`) sobre `google.script.run` |
| Consultas / RLS | `src/Db.gs` (filtros, orden, tablas anidadas, insert/update/delete con bloqueo) |
| `busquedas_resumen()` | `dbRpc('busquedas_resumen')` en `Db.gs` |
| Supabase Auth | `src/Auth.gs`: email + contraseña (hash SHA-256 con salt) en la hoja `profiles` |
| Storage `Busquedas-pdfs` | `src/Storage.gs`: carpeta de Drive |
| pg_cron 90 días hábiles | `src/Finalizar.gs`: disparador diario |

El frontend **no se reescribió**: `build.mjs` toma `index.html`, `styles.css` y los `.js` de la raíz del repo y genera los `.html` de `src/`. Si cambiás algo del portal original, corré de nuevo:

```bash
node apps-script/build.mjs
```

## Despliegue (una sola vez)

1. **Crear la planilla**: en Google Sheets, planilla nueva (ej. "Portal de selección — Base") → *Extensiones → Apps Script*.
2. **Subir el código** (elegí una):
   - Con [clasp](https://github.com/google/clasp): `npm i -g @google/clasp`, `clasp login`, copiar `.clasp.json.example` a `apps-script/.clasp.json` con el *ID del script* (Configuración del proyecto) y, desde `apps-script/`, `clasp push`.
   - A mano: en el editor crear cada archivo de `src/` con el mismo nombre (los `.gs` como *Secuencia de comandos* y los `.html` como *HTML*, sin la extensión) y pegar el contenido. En *Configuración del proyecto* tildar "Mostrar appsscript.json" y pegar el de `src/`.
3. **Configurar**: recargar la planilla → menú **Portal → 1) Configurar**. Autorizar los permisos. Crea las hojas, la carpeta de PDFs en Drive y el disparador diario.
4. **Usuarios**: menú **Portal → Crear / actualizar usuario** (email, contraseña, nombre, rol `admin` o `selector`). El rol `admin` habilita la descarga de la base de postulantes.
5. **Publicar**: en el editor, *Implementar → Nueva implementación → Aplicación web*. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario** (el portal pide su propio login). Copiar la URL `/exec`.
6. **PDFs**: compartir la carpeta "Portal de selección — PDFs" de Drive con el equipo (lector) para que puedan abrir los archivos.
7. **Google Sites** (opcional): *Insertar → Incorporar → URL* con la URL `/exec`.

Al actualizar el código: *Implementar → Administrar implementaciones → editar → Nueva versión* (la URL no cambia).

## Migrar los datos actuales desde Supabase

1. En *Configuración del proyecto → Propiedades del script* agregar:
   - `SUPABASE_URL` = `https://nhlkndwwsuybnejbyigk.supabase.co`
   - `SUPABASE_SERVICE_KEY` = la *service_role key* (Supabase → Project Settings → API). No la pegues en el código.
2. Menú **Portal → Importar datos desde Supabase**. Copia todas las tablas (se puede repetir; pisa el contenido de cada hoja).
3. Los perfiles se importan con su email, pero **sin contraseña**: definirla con *Crear / actualizar usuario* (mismo email).
4. PDFs: ejecutar `importarPdfsDesdeSupabase` desde el editor. Si son muchos y se corta a los 6 minutos, volver a ejecutar (saltea los ya copiados).
5. Al terminar, borrar `SUPABASE_SERVICE_KEY` de las propiedades.

## Notas

- **Login con cuenta de Google**: si la organización usa Google Workspace y la web app se publica dentro del dominio, quien entra con un email que está en `profiles` pasa sin contraseña.
- **La planilla es la base**: se puede mirar y filtrar, pero conviene no editar a mano `id` ni `busqueda_id`, ni borrar la fila de encabezados. Las columnas nuevas se agregan solas al guardar.
- **Rendimiento**: cada consulta es una llamada a Apps Script (~0,5–1,5 s). Para varios miles de filas anda bien; más allá conviene archivar búsquedas viejas en otra planilla.
- **Permisos**: igual que con la *anon key* de Supabase, cualquier usuario logueado puede leer y editar búsquedas; los perfiles solo se tocan desde la planilla.

## Probar local (sin Google)

`test/gas-mock.mjs` simula Sheets/Drive/Properties en memoria y `test/server.mjs` sirve el portal generado:

```bash
node apps-script/build.mjs
node apps-script/test/server.mjs   # http://localhost:8787 — admin@test.com / clave123
```
