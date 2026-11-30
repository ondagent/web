# Release independiente de Onda Web

Web CI produce un artefacto estático; no cambia tráfico ni ejecuta un deploy. Para promover o restaurar se usa **el tarball que ya pasó el smoke**, nunca un build nuevo. El mismo tarball es el puente temporal para que Go sirva la UI sin Node, pnpm ni un checkout de Web.

## Configuración y hosting observados

- El cliente base concatena `VITE_API_URL` con las rutas HTTP y SSE. Si se omite, usa el mismo origen. `ONDA_API_TARGET` solo configura el proxy de desarrollo de Vite; no debe llegar al navegador ni usarse como upstream del artefacto.
- `VITE_PRIVY_ENABLED`, `VITE_PRIVY_APP_ID` y `VITE_PRIVY_DEVNET_RPC` también son de build. El perfil `pnpm build:release` excluye variables del cliente, incluso desde archivos `.env*`: API relativa y Privy apagado. `pnpm dev` y `pnpm build` conservan sus reglas. Activar Privy en este canal requeriría una decisión aparte, incluida la política de orígenes permitidos de su SDK. No se publica ninguna configuración privada.
- El HTML referencia Google Fonts; el smoke las bloquea y no depende de ellas. El frontend no configura el host del backend ni genera enlaces públicos de MCP: por ejemplo, `PUBLIC_BASE_URL` lo maneja la API al generar `signingUrl`.
- El repo tenía CI, no un workflow ni manifiesto de hosting. El README documenta un origen en Azure Container Apps donde se presenta la web junto con la API. La lectura de GitHub no listó deployments ni environments para Web y la consulta de Pages devolvió 404. Esto no verifica el ingreso de Azure, ni la configuración de ningún hosting externo. No se consultó la URL Azure ni se publicó una preview remota.

## Contrato de rutas en un mismo origen

| Rutas | Dueño y requisito |
| --- | --- |
| `/`, `/plan` (también `/plan/`), `/confirm/:id` | Web. Servir `dist/index.html` incluso si el navegador abre directamente esas rutas. Revalidar el HTML (`Cache-Control: no-cache` o equivalente). |
| `/assets/*` | Web. Servir archivos de `dist/assets/` con MIME correcto; los assets con hash se pueden cachear como inmutables. Un asset ausente da 404, no HTML. |
| `/api/v1/*`, `/health` | API. Reenviar métodos, cuerpo, cookies, CSRF, query, `Location` y `Set-Cookie` sin convertir errores en HTML de la SPA. No habilitar CORS para unirlos. |
| `GET /api/v1/events` | API SSE autenticado por cookie. `text/event-stream`; no cachear, transformar ni acumular chunks en el proxy. Ajustar timeout de lectura/idle al heartbeat real; verificar con más de un evento y una reconexión. |
| `/mcp`, `/oauth/*`, `/.well-known/*` | API, sin mover ni reescribir. Incluye `/oauth/authorize`, `/oauth/authorize/decision`, `/oauth/token`, `/oauth/register`, `/oauth/revoke` y el discovery de OAuth. Mantener `Host`/protocolo público según el contrato de Infra y conservar el `redirect_uri` registrado del cliente. |

El cliente no tiene un callback OAuth ni rutas de login/logout independientes. El login es un POST JSON que cambia la UI sin un 3xx; logout borra la cookie vía POST con CSRF y recarga la misma URL. El callback de Web relevante es el enlace de vuelta `/confirm/:id`: requiere sesión y consulta/presenta la propuesta. El smoke no firma ni llama a OAuth/MCP; sus callbacks reales y el ingreso público son comprobaciones pendientes de Infra si cambia el origen.

## Crear y verificar el artefacto

En PR, el SHA archivado es el **merge sintético** que GitHub chequeó; sirve para prueba/puente local. En un push a `main`, es el SHA exacto de `main`, elegible para una promoción posterior explícita. Ambos conservan install congelado, typecheck, tests, build y contrato API del tag de `package.json`. Cada corrida compila una sola vez y solo sube el archivo si también pasa Chromium sobre el tarball extraído, no sobre el `dist` original.

El resumen de la corrida enlaza el artefacto `onda-web-dist-<sha-completo>` y la corrida/intento con su duración. GitHub conserva el artefacto por 30 días. El bundle descargado contiene:

- `onda-web-dist.tar.gz`, con `dist/index.html` y `dist/assets/`.
- `onda-web-dist.tar.gz.sha256`, SHA-256 **del tarball**, distinto del digest del ZIP de transporte de GitHub.
- `metadata.json`, con SHA de código, hash del tarball, perfil, referencia, versión Web/API, fecha de empaquetado y enlace al intento.

Para la prueba en un checkout limpio de Web (Node 24, pnpm fijado por el repo; en Linux, usar `--with-deps` para instalar dependencias de Chromium cuando corresponda):

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test && pnpm check:contract
pnpm build:release
bundle="$(mktemp -d)/release"
pnpm pack:release "$bundle"
pnpm exec playwright install chromium
pnpm smoke:release "$bundle"
```

La prueba inicia un servidor efímero en `127.0.0.1` con API y credenciales ficticias. Chromium no contacta otros orígenes. Comprueba login, cookie `HttpOnly; SameSite=Lax; Path=/`, sesión tras recargar, enlace de confirmación, logout y vuelta a sesión anónima en el mismo URL. En una misma respuesta SSE abierta recibe dos cambios visibles antes de que el servidor la cierre; luego comprueba reconexión autenticada y un tercer cambio. Retira el shell para simular una publicación incompleta, comprueba el 404, extrae de nuevo el tarball sano con verificación del hash y repite el smoke completo. La URL de loopback que registra existe solo mientras corre la prueba. Esto no mide buffering, cookies HTTPS ni expiración de sesión en el ingreso real.

## Consumir desde Go, promover y volver atrás

1. Descargar el bundle desde un run verde autorizado. Confirmar en el resumen y `metadata.json` que el SHA coincide con el commit esperado y que el hash coincide con el registrado por CI. El checksum por sí solo no acredita procedencia; confiar en la corrida de origen, no en un tarball y sidecar sin procedencia.
2. Desde el directorio que contiene el bundle, validar y extraer a un directorio **nuevo**, no sobre el que está sirviendo tráfico. No requiere Node:

   ```sh
   shasum -a 256 -c onda-web-dist.tar.gz.sha256
   stage="$(mktemp -d)"
   tar -xzf onda-web-dist.tar.gz -C "$stage"
   test -f "$stage/dist/index.html" && test -d "$stage/dist/assets"
   ```

   Para Go, `$stage/dist` es la raíz estática. En una imagen, copiar ese árbol en la ubicación configurada para el shell; excluir el bundle y su metadata del docroot. CI de API puede usar su fixture propia sin resolver un artefacto mutable de Web.
3. En una promoción futura, prever un puntero o revisión protegida que seleccione un directorio inmutable identificado por SHA. Registrar SHA, SHA-256, enlace, host y hora de activación tanto del candidato como del último sano. Conservar el bundle sano completo en almacenamiento interno aprobado **antes** de que venza su retención en Actions, y conservar sus assets mientras existan páginas abiertas de esa versión.
4. Si falla el smoke del host real, devolver el puntero/revisión al último sano o extraer su tarball verificado a un directorio limpio y seleccionarlo. Confirmar que el host entrega el shell y assets de ese SHA; repetir login/logout, deep link y SSE. Un rollback solo de Web no debe cambiar API, SQLite ni el origen público. Si también cambió Go, Infra debe coordinar su rollback y la compatibilidad de SQLite por separado.

**Puerta de corte:** no hay promoción ni deploy implementados. Para activar un futuro flujo se necesita aprobación explícita y protección del entorno. Infra debe confirmar la ruta pública y el orden de rutas, el comportamiento real del ingreso (HTTPS/cookie, redirects y SSE), el último artefacto sano recuperable y el rollback Go/SQLite. El artefacto y el smoke local por sí solos no autorizan un corte.
