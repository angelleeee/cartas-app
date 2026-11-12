import { linkCardhobby } from "../cardhobby";

/**
 * El nombre de un vendedor: si tiene cargado su ID de CardHobby es un link a
 * su perfil (en una pestaña nueva); si no, texto normal.
 */
export function NombreVendedor({
  seller,
  className = "",
}: {
  seller: { name: string; cardhobbyId?: string | null };
  className?: string;
}) {
  if (!seller.cardhobbyId) return <span className={className}>{seller.name}</span>;
  return (
    <a
      href={linkCardhobby(seller.cardhobbyId)}
      target="_blank"
      rel="noreferrer"
      className={`hover:underline decoration-gold-dark/60 underline-offset-2 ${className}`}
      title="Ver su perfil en CardHobby (pestaña nueva)"
    >
      {seller.name}
      <span className="text-gold-dark text-[0.8em] ml-1" aria-hidden>
        ↗
      </span>
    </a>
  );
}
