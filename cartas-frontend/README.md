# Cartas Frontend

React + TypeScript + Vite + Tailwind v4. La puesta en marcha está en el [README principal](../README.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en `http://localhost:5173` |
| `npm run build` | Chequea los tipos y compila a `dist/` |
| `npm run lint` | Linter (oxlint) |

En desarrollo, `/api/*` se manda a `http://localhost:4000` (ver `vite.config.ts`).

## Estructura

```
src/
  main.tsx, App.tsx   entrada y rutas (una por sección del menú)
  index.css           variables de color y capa base de Tailwind
  api/                cliente HTTP (client.ts), tipos (types.ts) y cotizaciones (tasas.ts)
  pages/              una por sección: Dashboard, Estadisticas, Inventario, Ventas,
                      EnviosMaritimos, Vendedores, Clientes, y Login (la pantalla de entrada)
    Compras/          index.tsx (la página), tipos, constantes, helpers (cartas, lotes,
                      borrador), hooks/ y components/ (tabla, tarjeta de lote, modales)
    Gastos/           index.tsx (la página), tipos, constantes, helpers, adicionales y
                      components/ (campos, modales de edición, recalcular y llegadas)
  components/         compartidos: ventanas (vender, cobrar, precio, avisar, exportar),
                      tablas, filtros, paginación, menú y barra superior
  *.ts                utilidades: format (montos y fechas), aviso y oferta (mensajes de
                      WhatsApp), vendedores, cardhobby, claseFiltro, useAviso, usePaginacion
```

## Estado

Lo que estaba en la lista de pendientes, según el código actual:

| Qué | Estado |
|---|---|
| Fotos de cartas | **Descartado:** no se va a hacer. El campo `Product.photoUrl`, que nunca se usó, se sacó de la base. |
| Importador de Excel | **Pendiente.** No hay importación de planillas; lo que existe es «Importar checklist» en Compras, que toma una lista pegada como texto. |
| Buscador global | **Pendiente.** Cada página tiene sus propios filtros (Inventario busca por varios datos, sin importar tildes), pero no hay una búsqueda de toda la app. |
| Reportes | **Hecho en parte.** Estadísticas (ganancia y gastos por mes, filtrable por categoría), los paneles del Dashboard y la exportación del inventario de un mes a Google Sheets. No hay reportes descargables (PDF o Excel). |
| Autenticación | **Hecho.** Pantalla de entrada con una clave (`pages/Login.tsx`); el token se guarda en el navegador y `api/client.ts` lo manda en cada pedido. Si vence, vuelve a pedir la clave. |

## Convenciones

- **Montos y fechas:** `montoCorto`, `montoExacto` y `fechaCorta` de `format.ts`.
- **Tablas largas:** `usePaginacion` (guarda la página en la URL) con `<Paginacion>`.
- **Avisos cortos:** `useAviso`.
- **Colores y estilo común:** variables y capa base en `index.css`.
