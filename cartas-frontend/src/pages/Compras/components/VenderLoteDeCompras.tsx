import { VenderLoteModal } from "../../../components/VenderLoteModal";
import { cartasVendibles, vendiblesSinLlegar } from "../lotes";
import type { PurchaseRow } from "../tipos";

/**
 * «Vender lote» desde la tarjeta del lote en Compras: arma lo que necesita el
 * modal compartido (cuántas cartas libres hay y lo que costaron).
 */
export function VenderLoteDeCompras({
  lote,
  onClose,
  onDone,
}: {
  lote: PurchaseRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const vendibles = cartasVendibles(lote);
  return (
    <VenderLoteModal
      purchaseId={lote.id}
      nombre={lote.lotName || "lote"}
      libres={vendibles.length}
      yaVendidas={lote.items.length - vendibles.length}
      sinLlegar={vendiblesSinLlegar(lote)}
      // Lo que costaron: lo pagado al vendedor más su parte del envío.
      costoUsd={vendibles.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity + Number(i.envioUsd ?? 0), 0)}
      precio={
        lote.lotSalePrice != null && lote.lotSalePriceCurrency
          ? { amount: Number(lote.lotSalePrice), currency: lote.lotSalePriceCurrency }
          : null
      }
      onClose={onClose}
      onDone={onDone}
    />
  );
}
