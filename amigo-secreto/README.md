# Amigo Secreto · salas con enlace (React + TypeScript + Supabase)

Cada persona entra desde su celular o computadora con el mismo enlace, elige su nombre, crea un PIN y descubre
en privado a quién le regala. El sorteo y la privacidad viven en el servidor (Postgres), no en el navegador.

## Puesta en marcha (≈10 minutos)
1. Crea un proyecto gratis en https://supabase.com.
2. En **SQL Editor**, pega y ejecuta `supabase/migrations/001_amigo_secreto.sql` (proyecto nuevo).
3. En **Project Settings → API** copia la *Project URL* y la clave *anon public*.
4. `cp .env.example .env` y pega esos dos valores.
5. `npm install` y `npm run dev` para probar en local.
6. Publicar: sube la carpeta a Vercel o Netlify (ya incluyen `vercel.json` y `public/_redirects` para las rutas `/sala/ABC123`).
   Añade las dos variables `VITE_SUPABASE_*` en el panel del hosting. Para servirla bajo `/amigo-secreto/`, define `VITE_BASE=/amigo-secreto/`.

## Cómo está protegido
- Las 4 tablas tienen **RLS activado sin políticas** y sin permisos para `anon`/`authenticated`: el navegador no puede leer ni escribir nada directamente.
- Todo pasa por funciones `SECURITY DEFINER` (`supabase/migrations`). Ninguna devuelve las asignaciones al organizador;
  `descubrir()` devuelve solo el destinatario de quien presenta **su** token.
- **Identidad:** el enlace general solo da acceso a la invitación. Quien elige un nombre recibe un token secreto aleatorio
  (se guarda hasheado) y fija un PIN (bcrypt). Un nombre ya elegido no se puede reclamar otra vez; para volver desde otro
  dispositivo se usa el PIN (5 intentos fallidos = bloqueo de 15 min). Si alguien suplantó a otra persona, el organizador
  puede **liberar** ese nombre desde su panel.
- **Organizador:** recibe un token propio al crear la sala (se guarda en su navegador y en su "enlace de organizador").
- **Sorteo:** barajado Fisher-Yates con aleatoriedad criptográfica + validación (sin autoasignaciones, un destinatario por persona,
  todos asignados, restricciones respetadas) y reintento automático. Se ejecuta bajo bloqueo de fila: dos inicios simultáneos no
  pueden coexistir. Las restricciones `UNIQUE`/`CHECK` de la tabla repiten esas reglas como última defensa.
- Cerrar la sala **destruye** las asignaciones.

## Pruebas (requieren Postgres instalado; la e2e también el binario de PostgREST)
- `npm run test:db`: ~700 sorteos (2 a 100 personas), uniformidad, restricciones, privacidad, bloqueo por PIN, concurrencia.
- `POSTGREST=/ruta/postgrest bash supabase/tests/e2e.sh`: flujo completo con `src/api.ts` real (supabase-js → PostgREST → Postgres).

## Límites a tener en cuenta
- La información se sincroniza consultando cada 6 s (no usa Realtime, porque las tablas no son legibles desde el navegador).
- Quien administra el proyecto de Supabase (dashboard o clave `service_role`) puede leer la tabla `assignments`; el misterio está garantizado frente a organizadores y participantes, no frente al dueño de la base de datos.
- Cualquiera puede crear salas. Si publicas la app abiertamente, activa los límites de peticiones de Supabase o añade un captcha.
- Quien pierda su token **y** su PIN debe pedirle al organizador que libere su nombre.
