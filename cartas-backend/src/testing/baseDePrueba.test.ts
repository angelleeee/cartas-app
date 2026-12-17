import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { nombreDeBase, validarBaseDePrueba } from "./baseDePrueba";

/** Los tests de integración borran su base: nunca puede ser la real. */
describe("validarBaseDePrueba: los tests de integración nunca usan la base real", () => {
  const real = "postgresql://postgres:x@localhost:5432/cartas_db?schema=public";
  const prueba = "postgresql://postgres:x@localhost:5432/cartas_test?schema=public";

  it("acepta una base que termina en _test y no es la real", () => {
    assert.equal(validarBaseDePrueba(prueba, real), prueba);
    assert.equal(validarBaseDePrueba(prueba, undefined), prueba);
  });

  it("sin TEST_DATABASE_URL no corre", () => {
    assert.throws(() => validarBaseDePrueba(undefined, real), /TEST_DATABASE_URL/);
    assert.throws(() => validarBaseDePrueba("  ", real), /TEST_DATABASE_URL/);
  });

  it("rechaza la base real y cualquiera que no termine en _test", () => {
    assert.throws(() => validarBaseDePrueba(real, undefined), /_test/);
    assert.throws(() => validarBaseDePrueba("postgresql://u:p@localhost/cartas_test_copia", undefined), /_test/);
    assert.throws(() => validarBaseDePrueba("no es una url", undefined), /no es válida/);
  });

  it("rechaza la misma base que DATABASE_URL, aunque se escriba distinto el host", () => {
    const realTest = "postgresql://postgres:x@localhost:5432/algo_test";
    assert.throws(() => validarBaseDePrueba("postgresql://otro:y@127.0.0.1/algo_test", realTest), /misma base/);
    // Otro servidor u otro puerto ya es otra base.
    assert.equal(validarBaseDePrueba("postgresql://u:p@localhost:5433/algo_test", realTest).length > 0, true);
  });

  it("nombreDeBase saca el nombre sin el ?schema", () => {
    assert.equal(nombreDeBase(prueba), "cartas_test");
  });
});
