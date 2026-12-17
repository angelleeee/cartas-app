import "dotenv/config";
import { crearApp } from "./app";
import { secretoDeFirma } from "./lib/auth";

// Sin clave la API no arranca: quedaría abierta a cualquiera que llegue al puerto.
const clave = process.env.APP_PASSWORD;
if (!clave) {
  console.error(
    "Falta APP_PASSWORD en cartas-backend/.env: es la clave para entrar a la app. Agregala y volvé a levantar la API."
  );
  process.exit(1);
}

const app = crearApp({ clave, secreto: secretoDeFirma(clave, process.env.AUTH_SECRET) });

const PORT = process.env.PORT ?? 4000;
app.listen(PORT, () => console.log(`API corriendo en http://localhost:${PORT}`));
