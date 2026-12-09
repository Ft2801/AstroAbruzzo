/*
  Endpoint POST /api/auth/logout
  
  Invalida la sessione corrente eliminando il record da D1
  e cancella il cookie di sessione.
  
  Non richiede che la sessione sia valida: se il cookie non c'è
  o la sessione non esiste, risponde comunque 200 (idempotente).
*/

import type { APIRoute } from "astro";
import { leggiTokenSessione, hashTokenSessione, costruisciCookieEliminazione } from "@/lib/auth";
import { eliminaSessione } from "@/lib/db";

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;

  const token = leggiTokenSessione(request);

  if (token && env) {
    const db = env.DB as D1Database;
    // Hash del token prima di cercarlo nel DB (il DB salva hash, non token grezzi)
    const tokenHash = await hashTokenSessione(token);
    // Elimina la sessione dal database (ignora errori: l'operazione è best-effort)
    await eliminaSessione(db, tokenHash).catch((errore) => {
      console.error("Errore eliminazione sessione al logout:", errore);
    });
  }

  const cookieEliminazione = costruisciCookieEliminazione();

  return new Response(
    JSON.stringify({ ok: true }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": cookieEliminazione,
      },
    }
  );
};
