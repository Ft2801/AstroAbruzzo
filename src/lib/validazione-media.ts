/*
  Utility di validazione delle chiavi R2 fornite dai client.

  Le chiavi R2 sono stringhe opache generate dal server (vedi
  /api/media/upload) nella forma:
    - fotografie/AAAA/MM/uuid.webp
    - loghi/AAAA/MM/uuid.png
    - inline/AAAA/MM/uuid.jpg

  Quando però un client invia una chiave (es. nel campo chiave_r2 di una
  fotografia o logo_chiave_r2 di un gruppo), occorre validare che:
    1. inizi con il prefisso corretto per la categoria
    2. abbia una lunghezza massima ragionevole (prevenzione DoS)
    3. contenga solo caratteri sicuri (no http://, data:, javascript:)

  Questo modulo centralizza quella logica per tutti gli endpoint che
  accettano chiavi R2 fornite dall'utente. I prefissi per categoria sono
  importati da src/types/media.ts per garantire coerenza singola fonte
  di verità tra generazione e validazione delle chiavi.
*/

import { PREFISSI_R2, type CategoriaMediaR2 } from "@/types/media";

export type CategoriaChiaveR2 = CategoriaMediaR2;

/*
  Verifica che una chiave R2 sia valida per la categoria specificata.
  Ritorna true se la chiave è accettabile, false altrimenti.

  Criteri:
    - Deve iniziare con il prefisso della categoria (con slash finale)
    - Lunghezza massima 300 caratteri
    - Deve matchare la regex ^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif)$ (case-insensitive)
*/
export function validaChiaveR2(
  chiave: string,
  categoria: CategoriaChiaveR2
): boolean {
  const prefisso = PREFISSI_R2[categoria];
  if (!chiave.startsWith(prefisso)) return false;
  if (chiave.length > 300) return false;
  return /^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif)$/i.test(chiave);
}
