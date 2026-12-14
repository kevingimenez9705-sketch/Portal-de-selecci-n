# Portal de Selección en Google Apps Script

Réplica del portal (hoy en Supabase + Vercel) como **web app de Apps Script** con **Google Sheets** como base de datos y **Google Drive** para los PDF. Tiene las mismas funciones: Pipeline, Choferes y Ayudantes (base de camioneros y ayudantes), Estadísticas, Gráficos, Análisis, Informe (CSV de búsquedas y base de postulantes), PDFs, reaperturas y sustituciones, y la finalización automática a los 90 días hábiles.

## Cómo está armado

| Supabase | Apps Script |
|---|---|
| Tablas Postgres | Una hoja por tabla en la planilla (`busquedas`, `candidatos`, `estado_log`, `historial`, `psicotecnicos`, `verificaciones`, `archivos`, `profiles`) |
| `supabase-js` en el navegador | `client/gs-client.js`: misma API (`sb.from().select().eq()…`) sobre `google.script.run` |
| Consultas / RLS | `gs/Db.gs` (filtros, orden, tablas anidadas, insert/update/delete con bloqueo) |
| `busquedas_resumen()` | `dbRpc('busquedas_resumen')` en `Db.gs` |
| Supabase Auth | `gs/Auth.gs`: email + contraseña (hash SHA-256 con salt) en la hoja `profiles` |
| Storage `Busquedas-pdfs` | `gs/Storage.gs`: carpeta de Drive |
| pg_cron 90 días hábiles | `gs/Finalizar.gs`: disparador diario |

## Archivos para pegar (ya generados, no hace falta compilar nada)

En `src/` están los 5 archivos finales:

| Archivo en `src/` | En el editor de Apps Script |
|---|---|
| `Codigo.gs` | Archivo de secuencia de comandos `Codigo` |
| `Index.html` | Archivo HTML `Index` |
| `App.html` | Archivo HTML `App` |
| `Importar.html` | Archivo HTML `Importar` |
| `appsscript.json` | Manifiesto (Configuración del proyecto → "Mostrar el archivo de manifiesto appsscript.json") |

## Paso a paso para tener el link

1. Entrá a [script.google.com](https://script.google.com) → **Nuevo proyecto**. Ponele de nombre "Portal de Selección".
2. En `Código.gs` borrá todo y pegá el contenido de `src/Codigo.gs`. Guardá (Ctrl+S).
3. Botón **+** junto a "Archivos" → **HTML** → nombre `Index` (sin .html). Borrá lo que trae y pegá `src/Index.html`. Repetir con `App` y `Importar`.
4. ⚙️ **Configuración del proyecto** → tildar "Mostrar el archivo de manifiesto appsscript.json". Volver al editor, abrir `appsscript.json` y pegar el de `src/`.
5. Arriba, elegí la función **`setup`** y tocá **Ejecutar**. Aceptá los permisos (Revisar permisos → tu cuenta → Configuración avanzada → Ir a Portal de Selección → Permitir). En el registro aparece el link de la planilla creada ("Portal de selección — Base").
6. Abrí esa planilla: aparece el menú **Portal** (si no, recargala). **Portal → Crear / actualizar usuario** para cada persona (rol `admin` o `selector`).
7. **Implementar → Nueva implementación** → ⚙️ tipo **Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. **Implementar** → copiá la **URL de la aplicación web** (termina en `/exec`). Ese es el link del portal.
8. Compartí con el equipo la carpeta de Drive "Portal de selección — PDFs" (lector) para que puedan abrir los PDF.

Para cambios futuros: pegar los archivos nuevos y **Implementar → Administrar implementaciones → ✏️ → Versión: nueva → Implementar** (el link no cambia).

**Con clasp (opcional, desde la terminal):** `npm i -g @google/clasp`, `clasp login`, activar la API en [script.google.com/home/usersettings](https://script.google.com/home/usersettings), y desde `apps-script/`: `clasp create --type standalone --title "Portal de Selección" --rootDir src`, `clasp push`, `clasp deploy`. Después seguir desde el paso 5.

## Cargar datos desde CSV o Excel

En la planilla: **Portal → Importar desde CSV / Excel** → elegí el archivo de tu compu.

- **Excel con varias pestañas** llamadas como las tablas (`busquedas`, `candidatos`, `estado_log`, `historial`, `psicotecnicos`, `verificaciones`, `archivos`): importa todas de una.
- **CSV o Excel de una hoja**: elegís la tabla de destino.
- Fila 1 = nombres de columna del portal (`id`, `numero`, `puesto`, `selector`, `status`, `inicio`, `categoria`… y en las tablas hijas `busqueda_id`, `nombre`, `estado`…). Separador `,` o `;`.
- **Reemplazar** pisa la tabla; **Agregar** suma filas. Si falta `id`, se numera solo. Teléfonos y DNI con 0 adelante se mantienen.
- Postulantes de choferes y ayudantes sin búsqueda: dejar `busqueda_id` vacío y poner `categoria` = `choferes`.

## Mantenimiento (para quien edite el código)

Los archivos de `src/` se generan con `node apps-script/build.mjs` a partir del portal original (`index.html`, `styles.css`, `*.js` de la raíz), `gs/*.gs` y `client/`. Si se cambia el portal original, se corre de nuevo y se vuelven a pegar.

## Migrar desde Supabase (opcional, requiere la service key)

1. En *Configuración del proyecto → Propiedades del script* agregar:
   - `SUPABASE_URL` = `https://nhlkndwwsuybnejbyigk.supabase.co`
   - `SUPABASE_SERVICE_KEY` = la *service_role key* (Supabase → Project Settings → API). No la pegues en el código.
2. Menú **Portal → Importar desde Supabase (opcional)**. Copia todas las tablas (se puede repetir; pisa el contenido de cada hoja).
3. Los perfiles se importan con su email, pero **sin contraseña**: definirla con *Crear / actualizar usuario* (mismo email).
4. PDFs: ejecutar `importarPdfsDesdeSupabase` desde el editor. Si son muchos y se corta a los 6 minutos, volver a ejecutar (saltea los ya copiados).
5. Al terminar, borrar `SUPABASE_SERVICE_KEY` de las propiedades.

## Notas

- **Login con cuenta de Google**: si la organización usa Google Workspace y la web app se publica dentro del dominio, quien entra con un email que está en `profiles` pasa sin contraseña.
- **La planilla es la base**: se puede mirar y filtrar, pero conviene no editar a mano `id` ni `busqueda_id`, ni borrar la fila de encabezados. Las columnas nuevas se agregan solas al guardar.
- **Rendimiento**: cada consulta es una llamada a Apps Script (~0,5–1,5 s). Para varios miles de filas anda bien; más allá conviene archivar búsquedas viejas en otra planilla.
- **Permisos**: igual que con la *anon key* de Supabase, cualquier usuario logueado puede leer y editar búsquedas; los perfiles solo se tocan desde la planilla.

## Probar local (sin Google)

`test/gas-mock.mjs` simula Sheets/Drive/Properties en memoria y `test/server.mjs` sirve el portal generado (usa `src/`):

```bash
node apps-script/build.mjs
node apps-script/test/server.mjs   # http://localhost:8787 — admin@test.com / clave123
```
