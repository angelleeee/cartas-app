# Cartas Frontend

React + TypeScript + Tailwind v4, conectado a la API del backend (`cartas-backend`).

## Instalación

```bash
npm install
npm run dev
```

Corre en `http://localhost:5173` y proxea `/api/*` hacia `http://localhost:4000`
(el backend), configurado en `vite.config.ts`. Con el backend corriendo, no hace
falta ninguna otra variable de entorno.

## Estructura

```
src/
  api/client.ts     wrapper de fetch tipado
  api/types.ts      tipos que reflejan el schema de Prisma
  components/       Sidebar, TopBar, StatCard
  pages/            una página por sección (Dashboard, Inventario, Compras,
                     Pedidos, Envíos, Ventas, Gastos, Vendedores, Clientes)
```

## Diseño

Paleta pensada para un ERP interno, no una landing: base tinta (`--color-ink`)
para la barra lateral, fondo papel (`--color-paper`) para el contenido, acento
dorado (`--color-gold`) para estados activos y highlights — evocando el foil
de las cartas sin caer en un tema "gamer" oscuro. Definida en `src/index.css`
con `@theme` de Tailwind v4 (no hay `tailwind.config.js`, es la sintaxis nueva).

## Qué falta / próximos pasos

Esto cubre el flujo principal (registrar compra → armar pedido → crear envío
→ distribuir costos → vender → ver rentabilidad), pero todavía es una v1:

- Subida de fotos de cartas (punto 14 del brief) — no implementado.
- Importador de Excel (punto 17) — no implementado.
- Buscador global (punto 18) — no implementado.
- Reportes exportables (punto 21) — no implementado.
- Autenticación / login.

Decí cuál de estos priorizamos y seguimos.
