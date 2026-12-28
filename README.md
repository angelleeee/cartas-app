# Cartas App

Sistema de gestión para comprar cartas coleccionables en China (Card Hobby y otros), traerlas y venderlas en Argentina: fútbol, básquet, Pokémon, tenis, Fórmula 1, Marvel y accesorios.

```
cartas-backend/    API en Express + Prisma (PostgreSQL)
cartas-frontend/   Aplicación web en React + Vite + Tailwind
```

## Puesta en marcha

Hace falta [Node.js](https://nodejs.org/) 20.19 o más nuevo (lo pide Prisma 7) y PostgreSQL (acá corre en Docker, en un contenedor llamado `cartas-db`).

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
npx prisma generate       # arma el cliente de Prisma en src/generated/
npm run dev               # http://localhost:4000
```

### 3. Frontend

En otra terminal:

```bash
cd cartas-frontend
npm install
npm run dev               # http://localhost:5173
```

El frontend manda `/api/*` al backend sacándole el `/api` (ver `vite.config.ts`).

### Variables de entorno

Van en `cartas-backend/.env` (el modelo es `.env.example`). El frontend no usa ninguna.

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL. Con el contenedor de arriba: `postgresql://postgres:TU_CLAVE@localhost:5432/cartas_db?schema=public` |
| `PORT` | Puerto de la API (4000 si no se pone) |
| `APP_PASSWORD` | **Obligatoria.** La clave para entrar a la app. Sin ella la API no arranca |
| `AUTH_SECRET` | Opcional: secreto para firmar las sesiones. Si falta, se deriva de `APP_PASSWORD` |
| `GOOGLE_SCRIPT_URL` | Opcional: URL del Apps Script para exportar a Google Sheets (ver más abajo) |
| `TEST_DATABASE_URL` | Solo para `npm run test:db`: una base aparte que se borra en cada corrida, por ejemplo `postgresql://postgres:TU_CLAVE@localhost:5432/cartas_test?schema=public` (ver Tests) |

## Qué hace cada página

Las rutas salen de `cartas-frontend/src/App.tsx`.

| Página | Ruta | Para qué |
|---|---|---|
| **Dashboard** | `/` | Ventas, ganancia, compras y gastos del mes; la plata inmovilizada en lo que no se vendió; qué falta cobrar, últimas ventas, lotes por cargar, barcos sin llegar y compras por vendedor. |
| **Estadísticas** | `/estadisticas` | Resumen mensual de compras, ventas, gastos (con envíos) y ganancia neta. Las ventas se cuentan por mes de compra o de cobro, según lo que se elija, y cada tarjeta lo dice. |
| **Inventario** | `/inventario` | Las cartas y productos, de a una página. Búsqueda y filtros (sin importar tildes), filtro por mes de compra, hace cuánto está sin vender cada carta (con filtro de más de 30, 60, 90 o 180 días y orden «Más antiguas primero»), edición de cada carta (✎), venta suelta, de varias o de un lote entero. |
| **Compras** | `/compras` | Carga de cartas por vendedor, lotes (completos o sin detalle) y accesorios, con sugerencias de colección, insert y paralela. Estado de llegada de cada compra. Un lote con todas sus cartas cargadas sigue siendo lote hasta que se toca «Desarmar lote»: ahí sus cartas pasan a ser individuales. Con «Ocultar» se lo saca de la lista sin desarmarlo. |
| **Envíos marítimos** | `/envios` | Cada barco junta sus compras y sus gastos, y muestra lo invertido y cuánto falta recuperar o, si ya lo superó, la ganancia. |
| **Vendedores** | `/vendedores` | Alta y edición. Con el ID de Card Hobby, el nombre abre su perfil. |
| **Ventas** | `/ventas` | *A concretar*: un renglón por cliente, con el detalle, el cobro y el aviso por WhatsApp. *Concretadas*: por cliente, con costo, cobrado y ganancia. *Regalos*: ventas de cartas que te regalaron, sin costo; se cargan ahí mismo. |
| **Gastos** | `/gastos` | Envíos de Card Hobby y de Página amarilla (se reparten entre las cartas), seguimiento y llegadas, y demás gastos. |
| **Clientes** | `/clientes` | Historial, bloqueo y lista de deseos: «Para ofrecer» arma el mensaje con las cartas que busca cada uno. |

En el celular (menos de 768 px) las tablas se ven como tarjetas, una por fila y con todos sus botones. Es la misma tabla: la clase `tabla-tarjetas` de `index.css`, con el nombre de cada dato en `data-label`.

Los números se muestran en formato argentino (84.000 y 561,84) con las funciones de `cartas-frontend/src/format.ts`.

## API

El backend (`cartas-backend/src/server.ts`) expone un router por sección, sin prefijo `/api` (ese lo agrega solo el frontend). La lista completa de endpoints está en el [README del backend](cartas-backend/README.md#rutas).

| Prefijo | Para qué |
|---|---|
| `/products` | Inventario: cartas y productos, filtros, precio de venta |
| `/purchases` | Compras, lotes y estado de llegada de cada carta |
| `/sales` | Ventas: anotar, cobrar, regalos, lotes, anular |
| `/expenses` | Gastos, reparto de envíos de Card Hobby, seguimiento y llegadas |
| `/shipments` | Envíos marítimos y sus compras |
| `/sellers` | Vendedores |
| `/customers` | Clientes y bloqueo |
| `/wishes` | Lista de deseos de clientes |
| `/checklists` | Checklist de referencia (colecciones, inserts y paralelas) |
| `/exchange-rate` | Cotizaciones |
| `/dashboard` | Datos del Dashboard |
| `/stats` | Estadísticas por mes |
| `/export` | Exportación a Google Sheets |
| `/auth` | Login: `POST /auth/login` con la clave devuelve el token de sesión |
| `/health` | Chequeo de que la API está viva |

### Login

La app pide una sola clave, `APP_PASSWORD`. Al entrar, la API entrega un token firmado que vale 30 días y el navegador lo manda en cada pedido; sin token, todo salvo `/health` y `/auth/login` responde 401. Después de 10 intentos fallidos desde una misma IP, el login se frena 15 minutos. «Cerrar sesión», al pie del menú, borra el token de ese navegador; cambiar `APP_PASSWORD` cierra las sesiones de todos.

Para usarla desde el celular fuera de tu casa, la conexión tiene que ir cifrada (por ejemplo con Tailscale o detrás de HTTPS): la clave y el token viajan en cada pedido.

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

### Plata inmovilizada

La tarjeta del Dashboard suma el costo real de todo lo que no se vendió, incluido lo reservado, y lo separa en **en camino**, **en Argentina disponible** y **reservado**.

- «En Argentina» es lo marcado como **Llegó**; el estado del barco no cuenta.
- Los productos con stock suman por unidad y los regalos valen 0.
- De los lotes sin terminar de cargar entra también la parte que falta cargar.
- Las cartas marcadas como que no llegaron no suman: se muestran aparte.
- No incluye los gastos que todavía no se repartieron.

### Antigüedad del stock

Los días se cuentan desde que la carta llegó a Argentina (el momento en que se la marcó como llegada). Si ese dato no existe, por ejemplo porque la compra se cargó directamente como llegada, se cuentan desde la fecha de compra y se aclara «desde la compra». Lo que no llegó todavía dice «en camino». Un lote tiene la antigüedad de su carta más vieja.

«Más de 90 días», en el Dashboard, cuenta solo cartas cargadas, para coincidir con la lista de Inventario que abre.

## Exportar a Google Sheets

Desde Inventario se elige un mes y las cartas compradas ese mes se guardan en una planilla propia, *"Inventario cartas AAAA-MM"*, en la carpeta *Cartas - Exportaciones* de Drive. Volver a exportar el mismo mes actualiza esa planilla.

Configuración (una sola vez). La planilla la crea un Apps Script que corre con tu cuenta de Google, porque una cuenta de servicio no puede crear planillas:

1. En [script.google.com](https://script.google.com/) creá un proyecto y pegá `cartas-backend/google-apps-script/Exportar.gs`.
2. *Implementar → Nueva implementación → Aplicación web*, con "Ejecutar como: Yo" y "Quién tiene acceso: Cualquier usuario". Autorizá Drive y Sheets.
3. Copiá la URL (termina en `/exec`) en `GOOGLE_SCRIPT_URL` de `cartas-backend/.env` y reiniciá la API. Esa URL hace de contraseña: no la compartas.

Si cambiás el script, publicá una versión nueva en *Implementar → Administrar implementaciones → Editar → Versión nueva*.

## Backups

La base vive en el contenedor, así que conviene copiarla fuera de la compu. En la PC principal hay una tarea programada de Windows, **«Backup base cartas»**, con su script en `%USERPROFILE%\cartas-backups` (fuera del repositorio): todos los días guarda una copia en la compu (OneDrive) y conserva la última semana; una vez por semana sube una a Google Drive (`Mi unidad\backup_cartas\semanales`, las últimas 4) y avisa con una notificación si la copia semanal no llega a la nube. El `LEEME.md` de esa carpeta explica cómo restaurar.

No hay un `npm run backup` en el repo: el script vive en esa carpeta. Para hacer un backup en el momento con ese script:

```powershell
powershell -ExecutionPolicy Bypass -File $env:USERPROFILE\cartas-backups\backup.ps1 -Forzar
```

Para probar que un backup sirve sin tocar la base real, se restaura en una base aparte, se cuentan las cartas y se la borra:

```powershell
$f = "RUTA\cartas_db_AAAA-MM-DD_HHMM.dump"; docker cp $f cartas-db:/tmp/prueba.dump; docker exec cartas-db createdb -U postgres cartas_prueba; docker exec cartas-db pg_restore -U postgres -d cartas_prueba /tmp/prueba.dump; docker exec cartas-db psql -U postgres -d cartas_prueba -c 'SELECT count(*) FROM "Product";'; docker exec cartas-db dropdb -U postgres cartas_prueba; docker exec cartas-db rm /tmp/prueba.dump
```

Una copia a mano, sin el script:

```bash
docker exec cartas-db pg_dump -U postgres -d cartas_db -Fc -f /tmp/cartas.dump
```

```bash
docker cp cartas-db:/tmp/cartas.dump ./cartas.dump
```

## Tests, CI y ramas

Los tests del backend usan el runner de Node (`node:test` con `ts-node`) y están al lado de lo que prueban (`src/**/*.test.ts`): la plata (reparto de envíos, costo real, lotes, ventas, conversión de monedas), búsqueda, llegadas, lista de deseos, paginación, plata inmovilizada y antigüedad del stock. No necesitan la base.

Aparte están los tests de integración (`src/**/*.dbtest.ts`): prueban los flujos enteros contra la API (`crearApp()`, entrando con una clave de prueba) y una base PostgreSQL **de prueba**: cargar una compra, reservar una venta, cobrarla (costo congelado y ganancia), anularla, cargar un lote sin detalle, la plata inmovilizada, la antigüedad del stock y la ganancia de ventas de varias unidades. Se corren con:

```bash
cd cartas-backend
npm run test:db
```

Usan `TEST_DATABASE_URL` (en `.env`), nunca `DATABASE_URL`. Con el contenedor de arriba alcanza con una base `cartas_test` en el mismo Postgres: se crea sola y el backup diario no la incluye (solo vuelca `cartas_db`). Cada corrida la **borra y le aplica las migraciones desde cero**, y cada test la vacía antes de empezar. Para no tocar nunca la real, `test:db` se niega a correr si el nombre no termina en `_test`, si es la misma base que `DATABASE_URL` o si Prisma iba a conectarse a otra base que la pedida. Si lo corre un agente de IA (por ejemplo Claude Code), Prisma 7 además frena el reseteo hasta que le des permiso.

Antes de subir cambios, lo mismo que corre el CI:

```bash
cd cartas-backend
npm run build
npm test
```

```bash
cd cartas-frontend
npm run build
npm run lint
```

El CI (`.github/workflows/ci.yml`, GitHub Actions) corre esos cuatro comandos en cada push y pull request a `dev` y `main`, y además `npm run test:db` contra un Postgres de prueba que levanta solo para esa corrida.

Se trabaja en `dev` (o en ramas `feature/nombre` que salen de `dev`) y `dev` pasa a `main` como release. El flujo está en [CONTRIBUTING.md](CONTRIBUTING.md).

## Problemas frecuentes

| Síntoma | Causa y arreglo |
|---|---|
| `Authentication failed` al conectar | La contraseña de `DATABASE_URL` no es la de la base. En Windows también pasa si un servicio de PostgreSQL instalado ocupa el puerto 5432 antes que `cartas-db`: detené ese servicio. |
| `Cannot find module '../generated/prisma/client'` | Falta generar el cliente de Prisma: `npx prisma generate` (también después de cambiar el esquema o de `migrate dev`, que en Prisma 7 ya no lo genera solo). |
| La página no carga datos | Verificá que Docker Desktop esté abierto y el backend en el puerto 4000. |
