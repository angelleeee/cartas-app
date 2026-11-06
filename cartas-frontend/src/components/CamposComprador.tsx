import { useState } from "react";
import type { Customer } from "../api/types";
import { ComboBox } from "./ComboBox";
import { CampoContacto } from "./CampoContacto";

/** A quién se le vende: nombre y contacto, autocompletados si el cliente ya existe. */
export function useComprador(customers: Customer[]) {
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);

  function pickBuyer(name: string) {
    setBuyerName(name);
    const match = customers.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    setCustomerId(match?.id ?? null);
    // autocompletar contacto si el cliente ya existe y no escribiste otro
    if (match && (!buyerContact || customerId)) setBuyerContact(match.contact ?? "");
    if (!match && customerId) setBuyerContact("");
  }

  const elegido = customers.find((c) => c.name.toLowerCase() === buyerName.trim().toLowerCase());
  const isNew = buyerName.trim() !== "" && !elegido;

  return { buyerName, buyerContact, setBuyerContact, customerId, pickBuyer, elegido, isNew };
}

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
