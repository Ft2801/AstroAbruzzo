/*
  Verifica server-side del token Cloudflare Turnstile.
  
  Usa fetch diretto all'API di verifica Turnstile, senza SDK.
  La chiave segreta è letta dalla variabile d'ambiente TURNSTILE_SECRET_KEY.
  
  Documentazione API: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
*/

const URL_VERIFICA_TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface RisultatoTurnstile {
  ok: boolean;
  errore?: string;
}

/*
  Verifica il token Turnstile inviato dal client.
  
  Parametri:
  - secretKey: TURNSTILE_SECRET_KEY dalla variabile d'ambiente
  - token: il valore cf-turnstile-response inviato dal form
  - ip: l'IP del client (opzionale ma raccomandato per maggiore sicurezza)
*/
export async function verificaTurnstile(
  secretKey: string,
  token: string,
  ip?: string
): Promise<RisultatoTurnstile> {
  if (!secretKey || secretKey.trim() === "") {
    console.error("TURNSTILE_SECRET_KEY non configurata.");
    return { ok: false, errore: "Configurazione anti-bot non disponibile" };
  }

  if (!token || token.trim() === "") {
    return { ok: false, errore: "Token anti-bot mancante" };
  }

  const corpo: Record<string, string> = {
    secret: secretKey,
    response: token,
  };

  if (ip) {
    corpo["remoteip"] = ip;
  }

  try {
    // Timeout di 5 secondi per evitare che un'API Turnstile lenta o irraggiungibile
    // tenga appesa la richiesta del Worker fino al timeout globale della piattaforma.
    // AbortController e supportato nei runtime Workers moderni.
    const risposta = await fetch(URL_VERIFICA_TURNSTILE, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(corpo).toString(),
      signal: AbortSignal.timeout(5000),
    });

    if (!risposta.ok) {
      console.error(`Turnstile API errore HTTP: ${risposta.status}`);
      return { ok: false, errore: "Errore durante la verifica anti-bot" };
    }

    const dati = await risposta.json() as {
      success: boolean;
      "error-codes"?: string[];
    };

    if (!dati.success) {
      const codici = dati["error-codes"]?.join(", ") ?? "sconosciuto";
      console.error("Turnstile verifica fallita:", codici);
      return { ok: false, errore: "Verifica anti-bot fallita. Riprova." };
    }

    return { ok: true };
  } catch (errore) {
    if (errore instanceof DOMException && errore.name === "TimeoutError") {
      console.error("Turnstile API timeout oltre 5 secondi");
      return { ok: false, errore: "Verifica anti-bot in timeout. Riprova." };
    }
    if (errore instanceof Error && errore.name === "AbortError") {
      console.error("Turnstile API richiesta interrotta");
      return { ok: false, errore: "Verifica anti-bot interrotta. Riprova." };
    }
    console.error("Errore fetch Turnstile:", errore);
    return { ok: false, errore: "Errore di rete durante la verifica anti-bot" };
  }
}
