import { useState } from "react";
import type { Customer } from "../api/types";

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
