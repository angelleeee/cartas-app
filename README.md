# Cartas App

Sistema de gestión para comprar cartas coleccionables en China (Card Hobby y otros), traerlas y venderlas en Argentina: fútbol, básquet, Pokémon, tenis, Fórmula 1, Marvel y accesorios.

```
cartas-backend/    API en Express + Prisma (PostgreSQL)
cartas-frontend/   Aplicación web en React + Vite + Tailwind
```

## Puesta en marcha

Hace falta [Node.js](https://nodejs.org/) y PostgreSQL (acá corre en Docker, en un contenedor llamado `cartas-db`).

### 1. Base de datos

La primera vez (poné tu propia contraseña):

```bash
docker run -d --name cartas-db -e POSTGRES_PASSWORD=TU_CLAVE -e POSTGRES_DB=cartas_db -p 5432:5432 -v cartas-data:/var/lib/postgresql postgres:18
```

Las siguientes veces alcanza con tener Docker Desktop abierto, o:

```bash
docker start cartas-db
```

### 2. Backend

```bash
cd cartas-backend
npm install
cp .env.example .env      # completar DATABASE_URL
npx prisma migrate deploy
npm run dev               # http://localhost:4000
```

### 3. Frontend

En otra terminal:

```bash
cd cartas-frontend
npm install
npm run dev               # http://localhost:5173
```

El frontend manda `/api/*` al backend (ver `vite.config.ts`).

## Qué hace cada página

| Página | Para qué |
|---|---|
| **Dashboard** | Ventas, ganancia, compras y gastos del mes; qué falta cobrar, últimas ventas, lotes por cargar, barcos sin llegar y compras por vendedor. |
| **Estadísticas** | Resumen mensual de compras, ventas, gastos y ganancia neta. |
| **Inventario** | Las cartas y productos, de a una página. Búsqueda y filtros (sin importar tildes), filtro por mes de compra, edición de cada carta (✎), venta suelta, de varias o de un lote entero. |
| **Compras** | Carga de cartas por vendedor, lotes (completos o sin detalle) y accesorios, con sugerencias de colección, insert y paralela. Estado de llegada de cada compra. Al cargar la última carta de un lote sin detalle, sus cartas pasan a ser individuales. |
| **Envíos marítimos** | Cada barco junta sus compras y sus gastos, y muestra lo invertido y lo recuperado. |
| **Vendedores** | Alta y edición. Con el ID de Card Hobby, el nombre abre su perfil. |
| **Ventas** | *A concretar*: un renglón por cliente, con el detalle, el cobro y el aviso por WhatsApp. *Concretadas*: por cliente, con costo, cobrado y ganancia. *Regalos*: ventas de cartas que te regalaron, sin costo; se cargan ahí mismo. |
| **Gastos** | Envíos de Card Hobby (se reparten entre las cartas), seguimiento y llegadas, y demás gastos. |
| **Clientes** | Historial, bloqueo y lista de deseos: «Para ofrecer» arma el mensaje con las cartas que busca cada uno. |

## Cómo funcionan las cosas

### Costo de una carta

**Costo real = lo pagado al vendedor + su parte del envío de Card Hobby + su parte de los gastos del barco + gastos propios de la carta.**

- El envío de Card Hobby se carga en **Gastos** y se reparte con **Recalcular** entre las cartas que vinieron en él (por cantidad).
- Los gastos de un envío marítimo se reparten entre todas las cartas del barco.
- Al cobrar una venta, el costo queda **congelado**: un cambio posterior no altera la ganancia de lo ya cobrado.

### Lotes

Un lote tiene un precio total y una cantidad comprada. El precio se divide siempre por esa cantidad, lleguen o no todas las cartas. Al cambiar la cantidad, agregar o quitar cartas, el precio y los envíos se vuelven a repartir solos.

### Ventas

Primero se anota la venta (queda **pendiente** y la carta **reservada**) y después se registra el pago, en dólares. Recién ahí cuenta como ingreso. Los productos con stock (por ejemplo, carpetas) se venden de a una o varias unidades.

Las cartas vendidas no se muestran en Inventario salvo que se marque **Mostrar vendidas**.

## Exportar a Google Sheets

Desde Inventario se elige un mes y las cartas compradas ese mes se guardan en una planilla propia, *"Inventario cartas AAAA-MM"*, en la carpeta *Cartas - Exportaciones* de Drive. Volver a exportar el mismo mes actualiza esa planilla.

Configuración (una sola vez). La planilla la crea un Apps Script que corre con tu cuenta de Google, porque una cuenta de servicio no puede crear planillas:

1. En [script.google.com](https://script.google.com/) creá un proyecto y pegá `cartas-backend/google-apps-script/Exportar.gs`.
2. *Implementar → Nueva implementación → Aplicación web*, con "Ejecutar como: Yo" y "Quién tiene acceso: Cualquier usuario". Autorizá Drive y Sheets.
3. Copiá la URL (termina en `/exec`) en `GOOGLE_SCRIPT_URL` de `cartas-backend/.env` y reiniciá la API. Esa URL hace de contraseña: no la compartas.

Si cambiás el script, publicá una versión nueva en *Implementar → Administrar implementaciones → Editar → Versión nueva*.

## Backups

La base vive en el contenedor, así que conviene copiarla fuera de la compu. En la PC principal hay una tarea programada de Windows, **«Backup base cartas»**, con su script en `%USERPROFILE%\cartas-backups` (fuera del repositorio): todos los días guarda una copia en Google Drive y OneDrive y conserva la última semana. El `LEEME.md` de esa carpeta explica cómo restaurar.

Una copia a mano:

```bash
docker exec cartas-db pg_dump -U postgres -d cartas_db -Fc -f /tmp/cartas.dump
```

```bash
docker cp cartas-db:/tmp/cartas.dump ./cartas.dump
```

## Antes de subir cambios

```bash
cd cartas-backend
npx tsc --noEmit -p .
npm test
```

```bash
cd cartas-frontend
npm run build
npm run lint
```

Se trabaja en la rama `dev` y se mergea a `main`.

## Problemas frecuentes

| Síntoma | Causa y arreglo |
|---|---|
| `Authentication failed` al conectar | La contraseña de `DATABASE_URL` no es la de la base. En Windows también pasa si un servicio de PostgreSQL instalado ocupa el puerto 5432 antes que `cartas-db`: detené ese servicio. |
| `prisma generate` falla con `EPERM` | El backend está corriendo y tiene tomado el motor de Prisma. Cortalo, generá y volvé a levantarlo. |
| La página no carga datos | Verificá que Docker Desktop esté abierto y el backend en el puerto 4000. |
