import type { Customer } from "../api/types";
import type { useComprador } from "./useComprador";
import { ComboBox } from "./ComboBox";
import { CampoContacto } from "./CampoContacto";

export function CamposComprador({
  comprador,
  customers,
  cls,
}: {
  comprador: ReturnType<typeof useComprador>;
  customers: Customer[];
  cls: string;
}) {
  const { buyerName, buyerContact, setBuyerContact, pickBuyer, elegido, isNew } = comprador;
  return (
    <>
      <div>
        <ComboBox
          value={buyerName}
          onChange={pickBuyer}
          options={customers.map((c) => c.name)}
          placeholder="Comprador (elegí o escribí uno nuevo)"
          className={cls}
        />
        {buyerName.trim() !== "" && (
          <p className={`text-xs mt-1 ${elegido?.blocked ? "text-negative" : "text-ink-muted"}`}>
            {elegido?.blocked
              ? "Este cliente está bloqueado: desbloquealo desde Clientes para venderle."
              : isNew
                ? "Cliente nuevo: se agregará a tu lista."
                : "Cliente existente."}
          </p>
        )}
      </div>
      <CampoContacto valor={buyerContact} onChange={setBuyerContact} placeholder="WhatsApp / contacto (opcional)" />
    </>
  );
}
