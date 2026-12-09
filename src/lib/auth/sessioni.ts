/*
  Generazione token di sessione e gestione cookie.

  Token: crypto.getRandomValues su 32 byte, codificato in hex (64 caratteri).
  crypto.getRandomValues è disponibile nel runtime Workers senza dipendenze.

  SICUREZZA: il token grezzo (in chiaro) è memorizzato solo nel cookie del client.
  Nel database viene salvato SHA-256(token) (esadecimale, 64 char), mai il token grezzo.
  Questo previene l'uso diretto di token rubati in caso di leak del database:
  l'attaccante otterrebbe solo gli hash, non i token utilizzabili.

  Durata sessione: 30 giorni.
  Cookie: HttpOnly, Secure, SameSite=Strict, Path=/.
*/

const DURATA_SESSIONE_MS = 30 * 24 * 60 * 60 * 1000; // 30 giorni in ms
const NOME_COOKIE = "sessione_id";

/*
  Genera un token di sessione casuale sicuro.
  32 byte da crypto.getRandomValues, codificati in hex = 64 caratteri.
  Questo token viene inviato al client nel cookie e mai salvato in chiaro nel DB.
*/
export function generaTokenSessione(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/*
  Calcola SHA-256 di una stringa e restituisce l'hash in esadecimale (64 char).
  Usa crypto.subtle (Web Crypto API, disponibile in Cloudflare Workers).
  Questo hash viene salvato nel DB come chiave primaria della sessione.
*/
export async function hashTokenSessione(token: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(token);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/*
  Calcola la data di scadenza della sessione (30 giorni da ora).
  Restituisce una stringa in formato SQLite "YYYY-MM-DD HH:MM:SS"
  per garantire confronto lessicale coerente con datetime('now')
  nelle query SQL (vedi src/lib/db/sessioni.ts).
*/
export function calcolaScadenzaSessione(): string {
  // Formato SQLite: "YYYY-MM-DD HH:MM:SS" (compatibile con datetime('now'))
  return new Date(Date.now() + DURATA_SESSIONE_MS)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d{3}Z$/, "");
}

/*
  Costruisce il valore dell'header Set-Cookie per la sessione.
  Secure è sempre impostato: il sito funziona solo su HTTPS in produzione.
  In sviluppo locale Cloudflare Pages dev usa comunque HTTPS su localhost.
*/
export function costruisciCookieSessione(token: string, scadenza: string): string {
  const dataScadenza = new Date(scadenza).toUTCString();
  return [
    `${NOME_COOKIE}=${token}`,
    `Expires=${dataScadenza}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
  ].join("; ");
}

/*
  Costruisce il valore dell'header Set-Cookie per eliminare il cookie.
  Imposta la scadenza nel passato e svuota il valore.
*/
export function costruisciCookieEliminazione(): string {
  return [
    `${NOME_COOKIE}=`,
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
  ].join("; ");
}

/*
  Legge il token di sessione dal cookie della richiesta.
  Restituisce null se il cookie non è presente.
  Il token restituito è in chiaro (grezzo) e deve essere hashato prima
  di qualsiasi confronto con il DB.
*/
export function leggiTokenSessione(request: Request): string | null {
  const intestazioneCookie = request.headers.get("cookie");
  if (!intestazioneCookie) return null;

  const coppie = intestazioneCookie.split(";");
  for (const coppia of coppie) {
    const [chiave, ...valoreParts] = coppia.trim().split("=");
    if (chiave?.trim() === NOME_COOKIE) {
      return valoreParts.join("=").trim() || null;
    }
  }

  return null;
}

export { NOME_COOKIE };
