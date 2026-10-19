# Cartas App

ERP simple para gestionar la compra, envío e inventario de cartas coleccionables (fútbol, básquet, Pokémon, tenis, Fórmula 1, etc.) traídas desde China y vendidas en Argentina.

## Estructura del proyecto

```
cartas-backend/    API en Express + Prisma (PostgreSQL)
cartas-frontend/   SPA en React + Vite + Tailwind
```

## Backend (`cartas-backend`)

- **Stack**: Express, Prisma ORM, PostgreSQL, Zod.
- **Rutas principales**: `products`, `sellers`, `customers`, `purchases`, `orders`, `shipments`, `expenses`, `sales`, `dashboard`, `exchange-rate`, `checklists`, `stats`.

### Configuración

1. Copiá `cartas-backend/.env.example` a `cartas-backend/.env` y completá `DATABASE_URL` con tu conexión a PostgreSQL.
2. Instalá dependencias y aplicá las migraciones:

   ```bash
   cd cartas-backend
   npm install
   npx prisma migrate deploy
   npm run dev
   ```

   El servidor queda escuchando en `http://localhost:4000` (configurable con `PORT`).

> **Error de autenticación**: si `prisma migrate` falla con "Authentication failed", la contraseña del usuario de PostgreSQL no coincide con la de `DATABASE_URL` en el `.env`. Corregí el `.env` con la contraseña real de tu instalación.

## Frontend (`cartas-frontend`)

- **Stack**: React 19, React Router, Vite, Tailwind CSS, Recharts.
- Proxea `/api` hacia `http://localhost:4000` (ver `vite.config.ts`).

### Configuración

```bash
cd cartas-frontend
npm install
npm run dev
```

La app queda disponible en `http://localhost:5173`.

### Páginas

Dashboard, Estadísticas, Inventario, Compras, Envíos, Ventas, Gastos, Vendedores, Clientes.

## Funcionalidad destacada

- **Compras**: carga rápida de cartas por vendedor/tanda, con selectores contextuales de colección/insert/paralela basados en un checklist de referencia, y categoría fija (Fútbol, Básquet, Pokémon, Tenis, Fórmula 1, Marvel, Otros).
- **Inventario**: filtro por tipo, estado, jugador, categoría, colección, insert y paralela.
- **Ventas**: las cartas a concretar se agrupan por cliente (un renglón por cliente, no por carta). Desde "Ver detalle" se ve todo lo que compró con el precio de cada carta y el total, se registra el pago o se anula, y con "Avisar por WhatsApp" se arma el listado del pedido —cartas, montos, total, y quién lo entrega y cuándo—, se puede editar el texto y se abre el chat del cliente en la aplicación de WhatsApp con el mensaje ya escrito.
- **Estadísticas**: resumen mensual de compras, ventas, gastos y ganancia neta.
- **Exportar a Google Sheets** (desde Inventario): elegís un mes y las cartas compradas ese mes —con colección, insert, paralela, estado, costo real y venta— se guardan en una planilla propia, "Inventario cartas 2026-10", dentro de la carpeta *Cartas - Exportaciones* de tu Drive. Volver a exportar el mismo mes actualiza esa misma planilla.

### Configurar Google Sheets (una sola vez)

La planilla la crea un Apps Script que corre con tu cuenta de Google (una cuenta de servicio no puede crear planillas: no tiene espacio en Drive).

1. Entrá a [script.google.com](https://script.google.com/), creá un proyecto nuevo y pegá el contenido de `cartas-backend/google-apps-script/Exportar.gs`.
2. *Implementar → Nueva implementación → Aplicación web*, con "Ejecutar como: Yo" y "Quién tiene acceso: Cualquier usuario". Autorizá el acceso a Drive y Sheets cuando lo pida.
3. Copiá la URL de la aplicación web (termina en `/exec`) en `GOOGLE_SCRIPT_URL` de `cartas-backend/.env` y reiniciá la API. Esa URL hace de contraseña: quien la tenga puede crear planillas en la carpeta, así que no la compartas.

Si después cambiás el script, hay que publicar una versión nueva (*Implementar → Administrar implementaciones → Editar → Versión nueva*) para que la URL use el código nuevo.
