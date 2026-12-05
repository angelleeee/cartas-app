# Cartas Backend

API REST en Node + TypeScript + Express + Prisma (PostgreSQL). La puesta en marcha está en el [README principal](../README.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Levanta la API con recarga automática |
| `npm test` | Tests |
| `npm run build` / `npm start` | Compila a `dist/` y la ejecuta |
| `npx prisma migrate dev --name <nombre>` | Crea una migración después de cambiar el esquema |
| `npx prisma migrate deploy` | Aplica las migraciones pendientes |
| `npm run prisma:studio` | Explorador de la base |

## Variables de entorno (`.env`)

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL |
| `PORT` | Puerto de la API (4000 por defecto) |
| `GOOGLE_SCRIPT_URL` | Opcional, para exportar a Google Sheets |

## Estructura

```
prisma/              esquema y migraciones
google-apps-script/  script que arma las planillas
src/
  server.ts          app Express
  routes/            un router por sección
  services/          reglas del negocio
  lib/               Prisma, paginación y utilidades
```

Servicios principales:

| Archivo | Qué resuelve |
|---|---|
| `distribution.service.ts` | Costo real de cada carta |
| `lots.service.ts` | Reparto del precio de los lotes y de los envíos de Card Hobby |
| `maritimo.service.ts` | Reparto de los gastos de cada barco |
| `sales.service.ts` | Registrar y anular ventas |
| `inventory-sync.service.ts` | Mantiene Inventario al día con Compras y Ventas |
| `busqueda.service.ts` | Filtros de texto sin distinguir tildes |
| `wishes.service.ts` | Lista de deseos de clientes |
| `pendientes.service.ts` | Paneles del Dashboard |

## Rutas

`/products` · `/purchases` · `/sales` · `/expenses` · `/shipments` · `/sellers` · `/customers` · `/wishes` · `/orders` · `/dashboard` · `/stats` · `/checklists` · `/exchange-rate` · `/export` · `/health`

### Listas paginadas

Con `page` y `pageSize` devuelven `{ items, total, page, pageSize }`:

| Ruta | Notas |
|---|---|
| `GET /products` | `agruparLotes=true` junta cada lote en una fila; `ocultarVendidas=true`; `mes=AAAA-MM`; `lote=<id>` |
| `GET /purchases/items?month=AAAA-MM` | Una fila por carta, con el resumen del mes |
| `GET /sales/concretadas` | Agrupadas por cliente |
| `GET /expenses` | `focus=<id>` salta a la página de ese gasto |

## Para tener en cuenta

- Las fechas se guardan a medianoche UTC del día elegido: los meses se cortan en UTC.
- Una operación sobre un lote grande (300 cartas) tiene que hacerse en bloque y con `TX_MARCAR`; de a una carta, la transacción se corta por tiempo.
