# Desarrollo local de la web contra la API pública

Guía para trabajar en la UI desde tu máquina contra la API que ya está desplegada, sin backend local. Esta guía vive en `ondagent/web`; la API está en [`ondagent/api`](https://github.com/ondagent/api). Probada de punta a punta desde un clon limpio (en el monorepo original, antes del split; tras el split se reverificó desde un clon limpio de `ondagent/web` solo el arranque, el proxy hacia una API Go local (`/health`, `/api/v1/assets`) y la UI, no el recorrido completo de registro y compra): registro, login, wallet paper, chat, recarga y stream SSE funcionan, y la cookie de sesión sobrevive al proxy.

## Qué necesitás

- Node 24 o superior y pnpm 12 (`corepack enable` lo habilita con la versión fijada en el repo).
- Git y un navegador moderno. Nada más: la API pública no pide claves ni variables de entorno.

```bash
git clone https://github.com/ondagent/web
cd web
corepack enable
pnpm install
```

## El camino corto: proxy de Vite hacia la API pública

```bash
pnpm dev
```

Abrí http://localhost:5173. Eso es todo.

Dejá `VITE_API_URL` sin configurar para que la web llame a rutas relativas (`/api/v1/...`) contra el mismo origen: el servidor de Vite. `vite.config.ts` reenvía esas rutas a la API pública, que por defecto es `https://onda.wonderfulsky-b50ff12c.eastus.azurecontainerapps.io`. El [perfil de release](web-release.md) ignora `VITE_*` y siempre usa rutas relativas.

Rutas que se reenvían, y por qué cada una:

| Prefijo | Qué cubre |
| --- | --- |
| `/api` | Todo el contrato web: `auth/register`, `auth/login`, `auth/logout`, `me`, `wallets`, `wallets/{id}/deposit`, `quotes`, `chat/message`, `confirmations/{id}` (y `confirm`/`reject`/`present`), `portfolio`, `transactions`, `assets`, `assets/{symbol}`, `settings/mcp-tokens`, `settings/mcp-test`, `paper-plan` y `events` (SSE). |
| `/mcp` | El servidor MCP de Onda, si estás probando el panel de agentes. |
| `/oauth`, `/.well-known` | El flujo OAuth del MCP (`oauth/authorize`, `oauth/token`, `oauth/register`, `oauth/revoke`, metadata del servidor). |
| `/health` | Chequeo rápido de que el proxy llega y qué versión corre del otro lado. |

Para apuntar a otra instancia —una revisión de staging, o el backend local del camino largo— no edites el archivo:

```bash
ONDA_API_TARGET=http://127.0.0.1:3001 pnpm dev
```

### Por qué proxy y no CORS

La API no manda headers `Access-Control-*` y responde `404` a los `OPTIONS` de preflight, así que un `fetch` cross-origin desde `localhost:5173` queda bloqueado por el navegador. El proxy evita el problema en lugar de cambiarlo: el navegador habla con un solo origen y el reenvío lo hace Node. No agregues CORS a la API para destrabar el desarrollo; sería un cambio de seguridad en producción para resolver un problema que se resuelve en el servidor de desarrollo.

## La cookie de sesión: no hace falta tocar nada

El servidor manda `Set-Cookie: session=<id>; Max-Age=...; Path=/; HttpOnly; SameSite=Lax`, sin `Domain` y sin `Secure`. A través del proxy, el navegador ve que la respuesta vino de `localhost`, así que guarda la cookie para ese host:

| Atributo | Valor observado | Consecuencia |
| --- | --- | --- |
| `domain` | `localhost` (host-only, sin `Domain`) | La cookie se manda en cada request a `localhost:5173`, incluidos los proxeados. |
| `path` | `/` | Cubre todas las rutas. |
| `httpOnly` | `true` | El JavaScript de la página no la ve; `fetch` la manda solo con `credentials: "include"`, que es lo que ya hace la web. |
| `sameSite` | `Lax` | Alcanza porque todo es un único origen desde el punto de vista del navegador. |
| `secure` | `false` | Funciona sobre `http://localhost`. Si fuera `true`, el navegador la descartaría por no ser HTTPS. |

No hubo que cambiar nada: ni `cookieDomainRewrite`, ni HTTPS local, ni flags. Si algún día el servidor empezara a mandar `Domain=<host-de-azure>` o `Secure`, la sesión dejaría de persistir en desarrollo; el arreglo correcto es del lado del servidor, no un parche en el proxy.

## Qué se probó

Clon limpio de la rama, `pnpm install`, `pnpm dev`, Chromium headless, locale es-AR, contra la API pública:

- `POST /api/v1/auth/register` → `201`, `POST /api/v1/auth/login` → `200`, cookie de sesión guardada para `localhost` con los atributos de la tabla de arriba.
- `POST /api/v1/wallets` y `POST /api/v1/wallets/{id}/deposit` → `200`; el portfolio muestra US$ 100 paper.
- `POST /api/v1/chat/message` con "Invertí 10 USD en el S&P 500" → `200` y la tarjeta de confirmación con precio real de Jupiter ("1 SPYx = US$ 749,40"), lista para el gesto de firma.
- Recarga de la página: la sesión sigue viva (`/api/v1/me` → `200`) sin volver a loguearse.
- `GET /api/v1/events` a través del proxy: `200`, llegan los eventos `ready` y `quotes`, y el `EventSource` queda en `readyState 1`. El proxy no bufferea el stream.
- `GET /health` a través del proxy: `200` con `{"version":"0.10.1","mcpEnabled":true,"executionEnabled":false,...}`.
- `/plan` en la web: la página carga contra producción (hoy corre con `PAPER_PLAN_ENABLED=true`) y `GET /api/v1/paper-plan` responde `{"mode":"paper","plan":null,...}` para un usuario nuevo.
- Sin errores de página en consola durante todo el recorrido.

El mismo recorrido se repitió con el backend Go local del camino largo, con idéntico resultado.

Un detalle que vas a ver: si hacés ráfagas de requests en paralelo, algunos `GET /api/v1/portfolio` vuelven `502` con `{"error":{"code":"JUPITER_UNAVAILABLE","message":"Jupiter price HTTP 429"}}`. Es el tier keyless de Jupiter rate-limiteando, no el proxy ni Azure: pasa igual pegándole directo a la API. La web reintenta y se recupera; si estás probando en loop, espaciá las corridas. Ese mismo caso explica un detalle que vimos en el ensayo: si el snapshot del portfolio no está disponible en el momento del mensaje, la tarjeta de confirmación muestra "Saldo después: US$ 0,00" aunque la wallet tenga US$ 100 (el saldo sale del snapshot, no de la wallet, y se corrige con el siguiente refresh).

## Probar contra producción tiene límites

- **Es paper y compartido.** `EXECUTION_ENABLED=false`, sin fondos reales, pero la base es única y la comparten todos: el usuario que crees queda ahí para siempre, la app no expone borrado de usuarios. Usá un email descartable y no cargues datos personales.
- **Los cuatro usuarios `*@example.test` que ya existen son sintéticos**, de los smokes de despliegue. No son tuyos ni sirven como cuenta de pruebas: creá la tuya.
- **Ventanas de deploy.** El entorno corre una sola réplica y los despliegues reinician la revisión. Lo vimos pasar: durante unos diez minutos del deploy del 29 de noviembre la URL devolvió `Error 404 - This Container App is stopped or does not exist` y `/health` en 404, y volvió sola al terminar la ventana. No es tu código: esperá unos minutos y reintentá `/health`. Si no vuelve, avisá en lugar de debuggear el frontend.
- **Jupiter keyless.** El precio se trae en vivo y el tier público tiene límites; ver arriba.

## El camino largo: backend Go local, sin depender de la red

Si querés tocar también el backend, o correr con el plan paper prendido y tu propia base, levantá la API localmente en modo paper. Clonás el repo de la API aparte (la versión de API que esta web apunta está en `onda.apiVersion` de `package.json`; usá el tag `v<esa versión>` para que coincidan):

```bash
git clone --branch v0.13.1 https://github.com/ondagent/api
cd api/backend-go
PORT=3001 \
DATABASE_PATH=./data/app.sqlite \
PAPER_PLAN_ENABLED=true \
EXECUTION_ENABLED=false \
EXECUTION_MODE=paper \
AGENT_MODE=parser \
PUBLIC_BASE_URL=http://localhost:5173 \
SESSION_SECRET="$(openssl rand -hex 32)" \
go run ./cmd/onda-api
```

En otra terminal:

```bash
ONDA_API_TARGET=http://127.0.0.1:3001 pnpm dev   # desde el clon de ondagent/web
```

Notas que ahorran tiempo:

- Hace falta Go 1.27 y una carpeta `./data/` escribible; la base SQLite se crea sola en el primer arranque.
- El arranque verifica los mints contra Jupiter y **falla cerrado** si alguno no verifica. El tier keyless a veces devuelve rate limit: reintentá el arranque, no es un error de código.
- `EXECUTION_ENABLED=false` es el default y no hay que tocarlo: todo lo que se ejecuta es paper. La API no carga `.env` (no hay dotenv), así que las variables van en el entorno del comando.
- `PAPER_PLAN_ENABLED=true` es lo que habilita `/api/v1/paper-plan*` y la pantalla `/plan`. Sin ese flag las rutas no existen y la web muestra el aviso de función no disponible.
- `MCP_ENABLED=true` habilita `/mcp`; por defecto está apagado y `POST /mcp` responde `404 MCP_DISABLED`.
- El registro público funciona igual que en producción: creá tu usuario desde la propia pantalla.
- `PUBLIC_BASE_URL` es la base que viaja en el `signingUrl` de las propuestas; con el proxy apuntando a `localhost`, tiene que ser `http://localhost:5173` para que el link del MCP abra tu pantalla.

## Si algo no anda

| Síntoma | Causa habitual |
| --- | --- |
| `401` en `/api/v1/me` al abrir la página | Normal: todavía no hay sesión. Deja de pasar después del login. |
| `502` con `JUPITER_UNAVAILABLE` | Rate limit del tier keyless de Jupiter. Esperá y reintentá; no es el proxy. |
| `404` en `/mcp` con el backend local | `MCP_ENABLED` está apagado (default). |
| `404` con `Error 404 - This Container App is stopped or does not exist` | Ventana de deploy en producción; esperá y reintentá `/health`. |
| `403`/`blocked by CORS policy` | Estás llamando la API desde otro origen sin pasar por el proxy: usá las rutas relativas y `ONDA_API_TARGET`. |
| La sesión no persiste | Alguien agregó `Domain` o `Secure` a la cookie del servidor; el proxy no lo puede arreglar. |

## Lo que no cambia

Nada de esto toca producción ni el código del servidor: el único archivo involucrado es `vite.config.ts`, que solo se usa en desarrollo (`pnpm build` no lo mira). No agregues headers CORS a la API, no toques la configuración del Container App y no commitees secretos ni credenciales de prueba.
