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
  api/          cliente HTTP, tipos y cotizaciones
  pages/        una por sección del menú
  components/   ventanas (vender, cobrar, avisar), tablas, filtros, menú
  *.ts          utilidades: formatos, mensajes de WhatsApp, paginación
```

## Convenciones

- **Montos y fechas:** `montoCorto`, `montoExacto` y `fechaCorta` de `format.ts`.
- **Tablas largas:** `usePaginacion` (guarda la página en la URL) con `<Paginacion>`.
- **Avisos cortos:** `useAviso`.
- **Colores y estilo común:** variables y capa base en `index.css`.
