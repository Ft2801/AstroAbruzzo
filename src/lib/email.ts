/*
  Modulo per l'invio di email transazionali tramite Resend.

  Usa l'API REST di Resend direttamente tramite fetch, senza SDK,
  per contenere le dipendenze npm al minimo.

  API Resend: https://api.resend.com/emails (POST)
  Piano gratuito: 3000 email/mese, 1 dominio verificato.

  La chiave API è letta dalla variabile d'ambiente RESEND_API_KEY.
  Il mittente è letto da EMAIL_MITTENTE.

  Tutte le funzioni di questa libreria sono fire-and-forget sicure:
  loggano gli errori ma non li rilanciano verso il chiamante,
  per evitare che un errore email blocchi operazioni critiche (es. iscrizione).

  Eccezione: inviaEmail lancia se l'API key non è configurata,
  perché in quel caso l'errore è di configurazione, non transiente.
*/

/*
  Dominio base del sito usato per comporre gli URL nelle email transazionali.
  Configurabile tramite la variabile d'ambiente SITO_DOMINIO; in sua assenza
  ricade sul dominio pubblico di produzione.
  Il valore è validato: deve iniziare con http:// o https:// per evitare
  schemi pericolosi (es. javascript:) nei link delle email. Se la variabile
  d'ambiente è compromessa o mal configurata, si ricade sul default sicuro.

  Nota: in Cloudflare Workers, process.env non espone le variabili [vars]
  di wrangler.toml. Le funzioni template accettano quindi un parametro
  opzionale dominioBase che i chiamanti popolano con env.SITO_DOMINIO
  estratto dal runtime di Cloudflare. Il fallback a DOMINIO_BASE qui sotto
  rimane per i test e per i contesti senza env (es. chiamate dirette).
*/

// DOMINIO_BASE è dichiarato prima della funzione validaDominio che lo
// utilizza: benché in JavaScript le const siano hoisted, la TDZ (Temporal
// Dead Zone) ne renderebbe rischioso l'uso in funzioni chiamate prima
// dell'inizializzazione del modulo. Dichiariamo quindi DOMINIO_BASE prima
// di validaDominio per evitare qualsiasi ambiguità.
const DOMINIO_BASE = "https://astroabruzzo.it";

function validaDominio(dominio: string | undefined): string {
  if (!dominio) return DOMINIO_BASE;
  // Accetta solo schemi http/https seguiti da un host con caratteri sicuri.
  // Questa validazione stringa previene injection di attributi HTML nei
  // template (es. spazi o virgolette nel dominio potrebbero rompere il tag <a href>).
  const match = /^(https?:\/\/[a-zA-Z0-9.\-]+(?::\d+)?(?:\/[^\s"'<>]*)?)$/.exec(dominio);
  if (match && match[1] !== undefined) return match[1];
  return DOMINIO_BASE;
}

/*
  Escapa i caratteri HTML speciali per prevenire XSS nelle email.
  Usata da tutti i template per interpolare campi utente in HTML.
*/
function escapaHtml(testo: string | null | undefined): string {
  if (testo == null) return "";
  return String(testo)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/*
  Sanifica una stringa destinata a diventare l'oggetto (header Subject)
  di un'email. Rimuove i caratteri di controllo CR, LF e null byte per
  prevenire CRLF injection (in header SMTP/Resend), e tronca a 200
  caratteri (con ellissi) per rispettare i limiti di visualizzazione
  dei client email più comuni. RFC 5322 ammette linee fino a 998
  caratteri, ma molti client troncano a 78-255: 200 è un buon
  compromesso per leggibilità e sicurezza.
*/
function sanificaPerEmailHeader(testo: string): string {
  const senzaCrlf = testo.replace(/[\r\n\x00]/g, " ").trim();
  if (senzaCrlf.length <= 200) return senzaCrlf;
  return senzaCrlf.slice(0, 197) + "...";
}

export interface ParametriEmail {
  destinatario: string;
  oggetto: string;
  corpo: string;
  corpoTesto?: string;
}

export interface RisultatoEmail {
  ok: boolean;
  id?: string;
  errore?: string;
}

/*
  Invia una email tramite l'API REST di Resend.
  
  Il parametro `env` contiene RESEND_API_KEY e EMAIL_MITTENTE
  iniettati dal runtime Cloudflare.
*/
export async function inviaEmail(
  env: { RESEND_API_KEY: string; EMAIL_MITTENTE: string },
  parametri: ParametriEmail
): Promise<RisultatoEmail> {
  const { RESEND_API_KEY, EMAIL_MITTENTE } = env;

  // Sanificazione CRLF: rimuove caratteri di controllo (CR, LF, TAB) e
  // null byte che potrebbero iniettare header SMTP o rompere la serializzazione JSON.
  const sanifica = (s: string): string => s.replace(/[\r\n\t\x00]/g, "");

  // Validazione indirizzo email del destinatario: accetta un singolo
  // indirizzo nel formato locale@dominio, rifiuta virgole, punti e virgole
  // o altri caratteri che potrebbero innescare recipient injection verso
  // provider SMTP. Lunghezza massima 254 caratteri (RFC 5321).
  const validaEmail = (s: string): boolean =>
    /^[^\s@;,<>()]+@[^\s@;,<>()]+\.[^\s@;,<>()]+$/.test(s) && s.length <= 254;

  if (!RESEND_API_KEY || RESEND_API_KEY.trim() === "") {
    console.error("RESEND_API_KEY non configurata. Email non inviata.");
    return { ok: false, errore: "API key non configurata" };
  }

  if (!EMAIL_MITTENTE || EMAIL_MITTENTE.trim() === "") {
    console.error("EMAIL_MITTENTE non configurata. Email non inviata.");
    return { ok: false, errore: "Mittente non configurato" };
  }

  const destinatarioSanificato = sanifica(parametri.destinatario).trim();
  if (!validaEmail(destinatarioSanificato)) {
    console.error("Destinatario email non valido:", parametri.destinatario);
    return { ok: false, errore: "Destinatario non valido" };
  }

  const corpo: Record<string, string> = {
    from: sanifica(EMAIL_MITTENTE),
    to: destinatarioSanificato,
    subject: sanifica(parametri.oggetto),
    html: parametri.corpo,
  };

  if (parametri.corpoTesto) {
    corpo["text"] = parametri.corpoTesto;
  }

  try {
    const risposta = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(5000),
    });

    if (!risposta.ok) {
      const testo = await risposta.text().catch(() => "risposta non leggibile");
      console.error(`Resend API errore ${risposta.status}:`, testo);
      return {
        ok: false,
        errore: `Errore API Resend: ${risposta.status}`,
      };
    }

    const dati = await risposta.json() as { id?: string };
    return dati.id ? { ok: true, id: dati.id } : { ok: true };
  } catch (errore) {
    // Distingui il timeout (AbortError / TimeoutError) da altri errori di rete
    // per fornire un messaggio più utile nei log.
    const nomeErrore = errore instanceof Error ? errore.name : "";
    if (nomeErrore === "TimeoutError" || nomeErrore === "AbortError") {
      console.error("Timeout nella fetch verso Resend (5s):", errore);
      return { ok: false, errore: "Timeout richiesta verso il provider email" };
    }
    console.error("Errore fetch verso Resend:", errore);
    return {
      ok: false,
      errore: errore instanceof Error ? errore.message : "Errore di rete",
    };
  }
}

/*
  Template email: notifica al super_admin per nuova iscrizione gruppo.
*/
export function templateNuovaIscrizione(datiGruppo: {
  nome: string;
  tipo: string;
  comune: string;
  provincia: string;
  email: string;
  idGruppo: number;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Nuova iscrizione gruppo: ${datiGruppo.nome}`);

  const corpo = `
    <h2>Nuova richiesta di iscrizione</h2>
    <p>Un nuovo gruppo ha richiesto l'iscrizione al portale AstroAbruzzo.</p>
    <table>
      <tr><td><strong>Nome:</strong></td><td>${escapaHtml(datiGruppo.nome)}</td></tr>
      <tr><td><strong>Tipo:</strong></td><td>${escapaHtml(datiGruppo.tipo)}</td></tr>
      <tr><td><strong>Comune:</strong></td><td>${escapaHtml(datiGruppo.comune)} (${escapaHtml(datiGruppo.provincia)})</td></tr>
      <tr><td><strong>Email:</strong></td><td>${escapaHtml(datiGruppo.email)}</td></tr>
    </table>
    <p>
      <a href="${dominio}/admin/gruppi/in-attesa">
        Vai alla pagina di moderazione
      </a>
    </p>
  `;

  const corpoTesto = `
Nuova richiesta di iscrizione

Nome: ${datiGruppo.nome}
Tipo: ${datiGruppo.tipo}
Comune: ${datiGruppo.comune} (${datiGruppo.provincia})
Email: ${datiGruppo.email}

Vai alla pagina di moderazione: ${dominio}/admin/gruppi/in-attesa
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

/*
  Template email: notifica al gruppo per approvazione.
*/
export function templateGruppoApprovato(datiGruppo: {
  nome: string;
  id: number;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Il tuo gruppo è stato approvato - AstroAbruzzo`);

  const corpo = `
    <h2>Iscrizione approvata</h2>
    <p>Il gruppo <strong>${escapaHtml(datiGruppo.nome)}</strong> è stato approvato
    e ora è visibile nel portale AstroAbruzzo.</p>
    <p>
      <a href="${dominio}/gruppi/${escapaHtml(String(datiGruppo.id))}">
        Visualizza la scheda del gruppo
      </a>
    </p>
    <p>
      Se non l'hai ancora fatto, contatta l'amministratore del portale
      per ricevere le credenziali di accesso e iniziare a pubblicare
      eventi, fotografie e articoli.
    </p>
  `;

  const corpoTesto = `
Iscrizione approvata

Il gruppo ${datiGruppo.nome} è stato approvato ed è ora visibile nel portale AstroAbruzzo.

Visualizza la scheda: ${dominio}/gruppi/${datiGruppo.id}

Contatta l'amministratore per ricevere le credenziali di accesso.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

/*
  Template email: notifica al gruppo per rifiuto.
*/
export function templateGruppoRifiutato(datiGruppo: {
  nome: string;
  nota: string | null;
}, _dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const oggetto = sanificaPerEmailHeader(`Aggiornamento sulla tua iscrizione - AstroAbruzzo`);

  const notaHtml = datiGruppo.nota
    ? `<p><strong>Motivazione:</strong> ${escapaHtml(datiGruppo.nota)}</p>`
    : "";

  const notaTesto = datiGruppo.nota
    ? `Motivazione: ${datiGruppo.nota}`
    : "";

  const corpo = `
    <h2>Iscrizione non approvata</h2>
    <p>La richiesta di iscrizione del gruppo <strong>${escapaHtml(datiGruppo.nome)}</strong>
    non è stata approvata.</p>
    ${notaHtml}
    <p>Per ulteriori informazioni puoi contattare l'amministratore del portale.</p>
  `;

  const corpoTesto = `
Iscrizione non approvata

La richiesta di iscrizione del gruppo ${datiGruppo.nome} non è stata approvata.
${notaTesto}

Per ulteriori informazioni contatta l'amministratore del portale.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}



export function templateEventoInAttesa(datiEvento: {
  titolo: string;
  nomeCreatore: string;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Nuovo evento in attesa di approvazione: ${datiEvento.titolo}`);

  const corpo = `
    <h2>Nuovo evento da moderare</h2>
    <p>L'utente <strong>${escapaHtml(datiEvento.nomeCreatore)}</strong> ha proposto
    un nuovo evento: <strong>${escapaHtml(datiEvento.titolo)}</strong>.</p>
    <p>
      <a href="${dominio}/admin/eventi/in-attesa">
        Vai alla pagina di moderazione eventi
      </a>
    </p>
  `;

  const corpoTesto = `
Nuovo evento da moderare

${datiEvento.nomeCreatore} ha proposto un nuovo evento: ${datiEvento.titolo}

Vai alla moderazione: ${dominio}/admin/eventi/in-attesa
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateEventoApprovato(datiEvento: {
  titolo: string;
  id: number;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Il tuo evento è stato approvato: ${datiEvento.titolo}`);

  const corpo = `
    <h2>Evento approvato</h2>
    <p>Il tuo evento <strong>${escapaHtml(datiEvento.titolo)}</strong> è stato
    approvato ed è ora visibile nel calendario di AstroAbruzzo.</p>
    <p>
      <a href="${dominio}/calendario/${escapaHtml(String(datiEvento.id))}">
        Visualizza l'evento
      </a>
    </p>
  `;

  const corpoTesto = `
Evento approvato

Il tuo evento "${datiEvento.titolo}" è stato approvato ed è ora visibile nel calendario.

Visualizza: ${dominio}/calendario/${datiEvento.id}
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateEventoRifiutato(datiEvento: {
  titolo: string;
  nota: string | null;
}, _dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const oggetto = sanificaPerEmailHeader(`Aggiornamento sul tuo evento: ${datiEvento.titolo}`);

  const notaHtml = datiEvento.nota
    ? `<p><strong>Motivazione:</strong> ${escapaHtml(datiEvento.nota)}</p>`
    : "";

  const notaTesto = datiEvento.nota ? `Motivazione: ${datiEvento.nota}` : "";

  const corpo = `
    <h2>Evento non approvato</h2>
    <p>Il tuo evento <strong>${escapaHtml(datiEvento.titolo)}</strong> non è
    stato approvato.</p>
    ${notaHtml}
    <p>Per ulteriori informazioni contatta l'amministratore.</p>
  `;

  const corpoTesto = `
Evento non approvato

Il tuo evento "${datiEvento.titolo}" non è stato approvato.
${notaTesto}

Per ulteriori informazioni contatta l'amministratore.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}



export function templateFotografiaInAttesa(dati: {
  titolo: string;
  nomeAutore: string;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Nuova fotografia in attesa: ${dati.titolo}`);

  const corpo = `
    <h2>Nuova fotografia da moderare</h2>
    <p><strong>${escapaHtml(dati.nomeAutore)}</strong> ha pubblicato una nuova fotografia:
    <strong>${escapaHtml(dati.titolo)}</strong>.</p>
    <p>
      <a href="${dominio}/admin/fotografie/in-attesa">
        Vai alla moderazione fotografie
      </a>
    </p>
  `;

  const corpoTesto = `
Nuova fotografia da moderare

${dati.nomeAutore} ha pubblicato: ${dati.titolo}

Vai alla moderazione: ${dominio}/admin/fotografie/in-attesa
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateFotografiaApprovata(dati: {
  titolo: string;
  id: number;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`La tua fotografia è stata approvata: ${dati.titolo}`);

  const corpo = `
    <h2>Fotografia approvata</h2>
    <p>La tua fotografia <strong>${escapaHtml(dati.titolo)}</strong> è stata approvata
    ed è ora visibile nella galleria di AstroAbruzzo.</p>
    <p>
      <a href="${dominio}/galleria/${escapaHtml(String(dati.id))}">
        Visualizza la fotografia
      </a>
    </p>
  `;

  const corpoTesto = `
La tua fotografia "${dati.titolo}" è stata approvata ed è ora visibile in galleria.

Visualizza: ${dominio}/galleria/${dati.id}
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateFotografiaRifiutata(dati: {
  titolo: string;
  nota: string | null;
}, _dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const oggetto = sanificaPerEmailHeader(`Aggiornamento sulla tua fotografia: ${dati.titolo}`);

  const notaHtml = dati.nota
    ? `<p><strong>Motivazione:</strong> ${escapaHtml(dati.nota)}</p>`
    : "";

  const notaTesto = dati.nota ? `Motivazione: ${dati.nota}` : "";

  const corpo = `
    <h2>Fotografia non approvata</h2>
    <p>La tua fotografia <strong>${escapaHtml(dati.titolo)}</strong> non è stata approvata.</p>
    ${notaHtml}
    <p>Per ulteriori informazioni contatta l'amministratore.</p>
  `;

  const corpoTesto = `
La tua fotografia "${dati.titolo}" non è stata approvata.
${notaTesto}

Per ulteriori informazioni contatta l'amministratore.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}



export function templateArticoloInAttesa(dati: {
  titolo: string;
  nomeAutore: string;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Nuovo articolo in attesa: ${dati.titolo}`);

  const corpo = `
    <h2>Nuovo articolo da moderare</h2>
    <p><strong>${escapaHtml(dati.nomeAutore)}</strong> ha scritto un nuovo articolo:
    <strong>${escapaHtml(dati.titolo)}</strong>.</p>
    <p>
      <a href="${dominio}/admin/articoli/in-attesa">
        Vai alla moderazione articoli
      </a>
    </p>
  `;

  const corpoTesto = `
Nuovo articolo da moderare

${dati.nomeAutore} ha scritto: ${dati.titolo}

Vai alla moderazione: ${dominio}/admin/articoli/in-attesa
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateArticoloApprovato(dati: {
  titolo: string;
  id: number;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader(`Il tuo articolo è stato approvato: ${dati.titolo}`);

  const corpo = `
    <h2>Articolo approvato</h2>
    <p>Il tuo articolo <strong>${escapaHtml(dati.titolo)}</strong> è stato approvato
    ed è ora visibile su AstroAbruzzo.</p>
    <p>
      <a href="${dominio}/articoli/${escapaHtml(String(dati.id))}">
        Leggi l'articolo
      </a>
    </p>
  `;

  const corpoTesto = `
Il tuo articolo "${dati.titolo}" è stato approvato.

Leggi: ${dominio}/articoli/${dati.id}
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateArticoloRifiutato(dati: {
  titolo: string;
  nota: string | null;
}, _dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const oggetto = sanificaPerEmailHeader(`Aggiornamento sul tuo articolo: ${dati.titolo}`);

  const notaHtml = dati.nota
    ? `<p><strong>Motivazione:</strong> ${escapaHtml(dati.nota)}</p>`
    : "";

  const notaTesto = dati.nota ? `Motivazione: ${dati.nota}` : "";

  const corpo = `
    <h2>Articolo non approvato</h2>
    <p>Il tuo articolo <strong>${escapaHtml(dati.titolo)}</strong> non è stato approvato.</p>
    ${notaHtml}
    <p>Per ulteriori informazioni contatta l'amministratore.</p>
  `;

  const corpoTesto = `
Il tuo articolo "${dati.titolo}" non è stato approvato.
${notaTesto}

Per ulteriori informazioni contatta l'amministratore.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateModificaAccount(dati: {
  nome: string;
  cognome: string;
  modifica: string;
}, _dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const oggetto = sanificaPerEmailHeader("Aggiornamento sul tuo account - AstroAbruzzo");
  const corpo = `
    <h2>Modifica account</h2>
    <p>Gentile <strong>${escapaHtml(dati.nome)} ${escapaHtml(dati.cognome)}</strong>,</p>
    <p>Ti informiamo che il tuo account è stato aggiornato. Dettaglio modifiche: <strong>${escapaHtml(dati.modifica)}</strong>.</p>
    <p>Per ulteriori chiarimenti puoi contattare l'amministratore del portale.</p>
  `;
  const corpoTesto = `
Modifica account

Gentile ${dati.nome} ${dati.cognome},

Ti informiamo che il tuo account è stato aggiornato. Dettaglio modifiche: ${dati.modifica}.

Per ulteriori chiarimenti contatta l'amministratore del portale.
  `.trim();

  return { oggetto, corpo, corpoTesto };
}

export function templateNuovoAccount(dati: {
  nome: string;
  cognome: string;
  email: string;
  passwordIniziale: string;
  ruolo: string;
}, dominioBase?: string): { oggetto: string; corpo: string; corpoTesto: string } {
  const dominio = validaDominio(dominioBase);
  const oggetto = sanificaPerEmailHeader("Credenziali di accesso - AstroAbruzzo");
  const ruoloTradotto = dati.ruolo === "super_admin" 
    ? "Super Amministratore" 
    : dati.ruolo === "referente_principale" 
      ? "Referente Principale" 
      : "Moderatore Gruppo";

  const corpo = `
    <h2>Benvenuto su AstroAbruzzo</h2>
    <p>Gentile <strong>${escapaHtml(dati.nome)} ${escapaHtml(dati.cognome)}</strong>,</p>
    <p>Il tuo account è stato creato con successo con il ruolo di <strong>${escapaHtml(ruoloTradotto)}</strong>.</p>
    <p>Di seguito le credenziali temporanee per l'accesso:</p>
    <table>
      <tr><td><strong>Email:</strong></td><td>${escapaHtml(dati.email)}</td></tr>
      <tr><td><strong>Password temporanea:</strong></td><td><code>${escapaHtml(dati.passwordIniziale)}</code></td></tr>
    </table>
    <p>Ti consigliamo di accedere al portale e modificare la password prima possibile.</p>
    <p><a href="${dominio}/login">Accedi al portale</a></p>
  `;

  const corpoTesto = `
Benvenuto su AstroAbruzzo

Gentile ${dati.nome} ${dati.cognome},

Il tuo account è stato creato con successo con il ruolo di ${ruoloTradotto}.

Di seguito le credenziali temporanee per l'accesso:
Email: ${dati.email}
Password temporanea: ${dati.passwordIniziale}

Ti consigliamo di accedere al portale e modificare la password prima possibile.
Accedi al portale: ${dominio}/login
  `.trim();

  return { oggetto, corpo, corpoTesto };
}
