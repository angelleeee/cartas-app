# Cartas Backend

API REST en Node + TypeScript + Express + Prisma (PostgreSQL). La puesta en marcha está en el [README principal](../README.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Levanta la API con recarga automática |
| `npm test` | Tests (`node:test` + `ts-node`, archivos `src/**/*.test.ts`; no usan la base) |
| `npm run test:db` | Tests de integración (`src/**/*.dbtest.ts`) contra la base de `TEST_DATABASE_URL`, que se resetea en cada corrida (`scripts/test-db.ts`) |
| `npm run build` / `npm start` | Compila a `dist/` y la ejecuta |
| `npx prisma migrate dev --name <nombre>` | Crea una migración después de cambiar el esquema (después, `npx prisma generate`) |
| `npx prisma generate` | Arma el cliente de Prisma en `src/generated/prisma/` (no se sube a git) |
| `npx prisma migrate deploy` | Aplica las migraciones pendientes |
| `npm run prisma:studio` | Explorador de la base |

## Variables de entorno (`.env`)

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL |
| `PORT` | Puerto de la API (4000 por defecto) |
| `GOOGLE_SCRIPT_URL` | Opcional, para exportar a Google Sheets |
| `APP_PASSWORD` | Obligatoria: la clave para entrar |
| `AUTH_SECRET` | Opcional: secreto para firmar las sesiones (si falta, sale de `APP_PASSWORD`) |
| `TEST_DATABASE_URL` | Solo para `npm run test:db`: base aparte terminada en `_test` (nunca la de `DATABASE_URL`) |

## Estructura

```
prisma/                esquema y migraciones
prisma.config.ts       configuración de Prisma 7: carga .env y dice dónde están la base, el esquema y las migraciones
google-apps-script/    Exportar.gs: el script que arma las planillas de Google Sheets
src/
  server.ts            lee .env, exige APP_PASSWORD y levanta la API
  app.ts               crearApp(): la app Express con el login y un router por sección
  routes/              un router por sección (*.routes.ts)
  services/            reglas del negocio, con sus tests al lado (*.test.ts)
  lib/                 auth.ts (tokens de sesión y límite de intentos), prisma.ts (cliente único), paginacion.ts, mes.ts (rango UTC de un mes),
                       cardhobby.ts (ID de vendedor de Card Hobby)
  middleware/          errorHandler.ts: httpError, asyncHandler y traducción de errores de Prisma
  generated/prisma/    cliente de Prisma generado (npx prisma generate; no se sube a git)
  testing/             para los tests de integración: chequeo de la base de prueba, API logueada y vaciarBase()
scripts/
  test-db.ts           npm run test:db: valida y resetea la base de prueba y corre los *.dbtest.ts
```

Servicios:

| Archivo | Qué resuelve |
|---|---|
| `distribution.service.ts` | Costo real de cada carta y reparto de un envío (Shipment) por cantidad, valor, peso o a mano |
| `lots.service.ts` | Reparto del precio de los lotes y de los envíos de Card Hobby |
| `maritimo.service.ts` | Reparto de los gastos de cada barco |
| `sales.service.ts` | Registrar y anular ventas, ganancia y margen, reparto del cobro entre cartas |
| `currency.service.ts` | Conversión a USD (`monto × tasa`) y redondeos |
| `inventory-sync.service.ts` | Mantiene Inventario al día con Compras y Ventas |
| `status.service.ts` | Estados de llegada de cartas y lotes |
| `llegadas.service.ts` | Si una carta ya llegó y se puede entregar |
| `cards.service.ts` | Datos con los que se carga una carta |
| `checklist.service.ts` | Checklist de referencia: se completa solo con cada compra |
| `customers.service.ts` | Bloqueo de clientes (da de baja sus ventas pendientes) |
| `wishes.service.ts` | Lista de deseos de clientes |
| `busqueda.service.ts` | Filtros de texto sin distinguir tildes |
| `inmovilizado.service.ts` | Plata inmovilizada: costo real de lo no vendido, por situación |
| `antiguedad.service.ts` | Hace cuántos días está cada carta sin vender |
| `pendientes.service.ts` | Paneles del Dashboard |
| `sheets.service.ts` | Exportación a Google Sheets por el Apps Script |

## Rutas

Montadas en `src/app.ts`, sin prefijo `/api` (ese lo agrega el proxy del frontend). Todas piden `Authorization: Bearer <token>`, salvo `/health` y `/auth/login`.

| Prefijo | Endpoints |
|---|---|
| `/products` | `GET /` · `PUT /:id/price` · `GET /facets` · `GET /:id` · `POST /` · `POST /sync` · `PUT /:id` · `DELETE /:id` |
| `/sellers` | `GET /` · `GET /:id` · `POST /` · `PUT /:id` · `DELETE /:id` |
| `/customers` | `GET /` · `GET /:id` · `POST /` · `PUT /:id` · `PUT /:id/block` · `PUT /:id/unblock` · `DELETE /:id` |
| `/purchases` | `GET /` · `GET /items` · `GET /players` · `POST /` · `POST /lots` · `PUT /lots/:id/price` · `PUT /lots/:id/disassemble` · `PUT /lots/:id` · `POST /lots/:id/cards` · `PUT /items/:itemId` · `DELETE /items/:itemId` · `PUT /:id/status` · `PUT /items/:itemId/status` · `DELETE /:id` |
| `/shipments` | `GET /` · `GET /:id` · `GET /:id/candidates` · `POST /` · `PUT /:id` · `POST /:id/purchases` · `DELETE /:id/purchases/:purchaseId` · `DELETE /:id` · `POST /:id/distribute` |
| `/expenses` | `GET /` · `POST /` · `GET /:id/distribution-candidates` · `POST /:id/distribute` · `GET /:id/arrivals` · `PUT /:id/arrivals` · `PUT /:id/arrivals/completed` · `PUT /:id` · `PUT /:id/tracking` · `PUT /:id/shipment` · `DELETE /:id` |
| `/sales` | `POST /quick` · `POST /quick-batch` · `POST /gift` · `GET /regalos` · `PUT /:id/pay` · `POST /pay-batch` · `POST /lot` · `GET /` · `GET /concretadas` · `GET /:id` · `POST /` · `DELETE /:id` · `POST /:id/block-buyer` |
| `/dashboard` | `GET /summary` · `GET /rentabilidad` |
| `/exchange-rate` | `GET /` · `POST /` · `GET /history` |
| `/checklists` | `GET /sets` · `GET /sports` · `POST /import` · `GET /sets/:id/cards` · `POST /sets/:id/cards` · `DELETE /sets/:id` · `POST /register` |
| `/stats` | `GET /` |
| `/export` | `GET /sheets` · `POST /inventario` |
| `/wishes` | `GET /` · `POST /` · `GET /matches` · `POST /check` · `DELETE /:id` |
| `/auth` | `POST /login` · `GET /me` |
| `/health` | `GET` (responde `{ ok: true }`) |

### Listas paginadas

Con `page` y `pageSize` devuelven `{ items, total, page, pageSize }`:

| Ruta | Notas |
|---|---|
| `GET /products` | `agruparLotes=true` junta cada lote en una fila; `ocultarVendidas=true`; `mes=AAAA-MM`; `lote=<id>`; `masDeDias=N` (sin vender hace más de N días); `orden=antiguas` (más antiguas primero) |
| `GET /purchases/items?month=AAAA-MM` | Una fila por carta, con el resumen del mes |
| `GET /sales/concretadas` | Agrupadas por cliente |
| `GET /expenses` | `focus=<id>` salta a la página de ese gasto |

## Para tener en cuenta

- Las fechas se guardan a medianoche UTC del día elegido: los meses se cortan en UTC.
- Una operación sobre un lote grande (300 cartas) tiene que hacerse en bloque y con `TX_MARCAR`; de a una carta, la transacción se corta por tiempo.
