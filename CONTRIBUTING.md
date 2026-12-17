# Cómo trabajar en el repo

## Ramas

- **`main`**: lo que está probado y en uso. No se trabaja directo acá.
- **`dev`**: donde se junta el trabajo del día a día.
- **`feature/nombre`**: una rama por cambio, que sale de `dev`
  (ej: `feature/fotos-de-cartas`).

## Flujo

1. Partir de `dev` actualizada y crear la rama:
   ```
   git checkout dev
   git pull
   git checkout -b feature/nombre
   ```
2. Trabajar y commitear en la rama.
3. Cuando está lista, pasarla a `dev` (merge o pull request a `dev`) y
   borrar la rama.
4. **Release**: cuando lo que hay en `dev` está probado, pasar `dev` a `main`
   (pull request de `dev` a `main`).

## Antes de pasar a `dev` o `main`

El CI (`.github/workflows/ci.yml`) corre en cada push y pull request a `dev`
y `main`. Para no esperar a GitHub, se puede correr lo mismo a mano:

```
cd cartas-backend
npm run build
npm test
npm run test:db   # necesita TEST_DATABASE_URL en .env (ver README)

cd ../cartas-frontend
npm run build
npm run lint
```
