import express from "express";
import cors from "cors";
import compression from "compression";
import { errorHandler } from "./middleware/errorHandler";

import { productsRouter } from "./routes/products.routes";
import { sellersRouter } from "./routes/sellers.routes";
import { customersRouter } from "./routes/customers.routes";
import { purchasesRouter } from "./routes/purchases.routes";
import { ordersRouter } from "./routes/orders.routes";
import { shipmentsRouter } from "./routes/shipments.routes";
import { expensesRouter } from "./routes/expenses.routes";
import { salesRouter } from "./routes/sales.routes";
import { dashboardRouter } from "./routes/dashboard.routes";
import { exchangeRouter } from "./routes/exchange.routes";
import { checklistsRouter } from "./routes/checklists.routes";
import { statsRouter } from "./routes/stats.routes";
import { exportRouter } from "./routes/export.routes";
import { wishesRouter } from "./routes/wishes.routes";
import { authRouter, exigirSesion, type ConfigAuth } from "./routes/auth.routes";

/** La app Express, sin escuchar en ningún puerto (así se puede probar). */
export function crearApp(auth: ConfigAuth) {
  const app = express();
  app.use(cors());
  // Las listas (sobre todo Inventario) viajan comprimidas: ~10 veces menos datos.
  app.use(compression());
  app.use(express.json());

  // Login: todo lo que sigue, salvo /health y /auth/login, necesita sesión.
  app.use(exigirSesion(auth));
  app.use("/auth", authRouter(auth));

  app.use("/products", productsRouter);
  app.use("/sellers", sellersRouter);
  app.use("/customers", customersRouter);
  app.use("/purchases", purchasesRouter);
  app.use("/orders", ordersRouter);
  app.use("/shipments", shipmentsRouter);
  app.use("/expenses", expensesRouter);
  app.use("/sales", salesRouter);
  app.use("/dashboard", dashboardRouter);
  app.use("/exchange-rate", exchangeRouter);
  app.use("/checklists", checklistsRouter);
  app.use("/stats", statsRouter);
  app.use("/export", exportRouter);
  app.use("/wishes", wishesRouter);

  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use(errorHandler);
  return app;
}
