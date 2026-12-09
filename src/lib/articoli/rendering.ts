import { normalizzaBaseUrl } from "@/lib/base-url";

/*
  Modulo per il rendering del corpo degli articoli.

  Il formato del corpo è testo semplice con segnaposto per immagini inline.
  Formato segnaposto: [[immagine:chiave_r2|didascalia]] o [[immagine:chiave_r2]]

  Il rendering avviene server-side in Astro. L'output è HTML sicuro:
  - Il testo ordinario è escaped e gli a-capo diventano <br>
  - I segnaposto riconosciuti vengono espansi in <figure> con <img> e <figcaption>
  - Nessun altro HTML viene accettato nel corpo (no XSS)

  Esempio:
    Input:  "Ecco la nebulosa.\n[[immagine:foto/2026/01/abc.webp|Nebulosa del Granchio]]"
    Output: "<p>Ecco la nebulosa.</p>
             <figure class=\"articolo-immagine\">
               <img src=\"/media/foto/2026/01/abc.webp\" alt=\"Nebulosa del Granchio\" loading=\"lazy\">
               <figcaption>Nebulosa del Granchio</figcaption>
             </figure>"
*/

// Regex per i segnaposto immagine
// Cattura: gruppo 1 = chiave_r2, gruppo 2 = didascalia (opzionale)
// La didascalia può contenere ] quando non è seguito da un altro ] (condizione
// di chiusura del segnaposto).
const REGEX_SEGNAPOSTO = /\[\[immagine:([^\]|]+)(?:\|((?:[^\]]|\](?!\]))*))?\]\]/g;

/*
  Escapa i caratteri HTML speciali nel testo.
  Usato per proteggere il testo ordinario del corpo.
*/
function escapaHtml(testo: string): string {
  return testo
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/*
  Regex di validazione delle chiavi R2 inline.
  Accetta solo caratteri sicuri (no http://, data:, javascript:).
  Estensioni permesse: webp, jpg, jpeg, png, gif.
  Dichiarata prima di rendiImmagineInline perché usata come
  defense-in-depth anche nel rendering (non solo nell'endpoint API).
*/
const REGEX_CHIAVE_VALIDA = /^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif)$/i;

/*
  Rende il corpo di un articolo come HTML sicuro.
  I segnaposto immagine vengono espansi, il testo ordinario viene escapato.
  Gli a-capo doppi diventano nuovi paragrafi, quelli singoli diventano <br>.
*/
export function rendiCorpoArticolo(corpo: string): string {
  // Dividi il corpo in parti: testo ordinario e segnaposto immagine
  const parti: string[] = [];
  let ultimoIndice = 0;

  // Reset lastIndex per sicurezza
  REGEX_SEGNAPOSTO.lastIndex = 0;

  let corrispondenza: RegExpExecArray | null;

  while ((corrispondenza = REGEX_SEGNAPOSTO.exec(corpo)) !== null) {
    // Testo prima del segnaposto
    if (corrispondenza.index > ultimoIndice) {
      const testoOrdinario = corpo.slice(ultimoIndice, corrispondenza.index);
      parti.push(rendiTestoOrdinario(testoOrdinario));
    }

    // Segnaposto immagine
    // La regex garantisce che il gruppo 1 (chiaveR2) sia sempre definito.
    const chiaveR2 = corrispondenza[1]!.trim();
    const didascalia = corrispondenza[2]?.trim() ?? "";

    if (chiaveR2) {
      parti.push(rendiImmagineInline(chiaveR2, didascalia));
    }

    ultimoIndice = corrispondenza.index + corrispondenza[0].length;
  }

  // Testo rimanente dopo l'ultimo segnaposto
  if (ultimoIndice < corpo.length) {
    parti.push(rendiTestoOrdinario(corpo.slice(ultimoIndice)));
  }

  return parti.join("\n");
}

/*
  Rende il testo ordinario come HTML con paragrafi e line break.
  Divide per doppio a-capo (paragrafi) e singolo a-capo (br).
*/
function rendiTestoOrdinario(testo: string): string {
  if (!testo.trim()) return "";

  // Dividi per paragrafi (doppio a-capo)
  const paragrafi = testo.split(/\n\n+/);

  return paragrafi
    .map((paragrafo) => {
      // Dividi per riga, escapa ogni riga e tieni solo le righe non vuote
      // per evitare di produrre <p><br></p> su paragrafi con sole righe vuote.
      const righeEscapate = paragrafo
        .split("\n")
        .map((riga) => escapaHtml(riga))
        .filter((riga) => riga.trim() !== "");

      if (righeEscapate.length === 0) return "";

      const contenuto = righeEscapate.join("<br>");
      return `<p class="articolo-paragrafo">${contenuto}</p>`;
    })
    .filter(Boolean)
    .join("\n");
}

/*
  Rende un segnaposto immagine come elemento HTML figure.
  Defense-in-depth: la chiave R2 viene validata con REGEX_CHIAVE_VALIDA
  prima del rendering. Se la chiave non è valida (es. contiene http://,
  data:, javascript:, //, o caratteri non ammessi), il segnaposto viene
  espanso come testo vuoto invece di produrre un <img src> potenzialmente
  pericoloso. La validazione è ridondante rispetto al controllo che
  l'endpoint POST /api/articoli fa su input, ma protegge contro articoli
  che potrebbero essere stati scritti direttamente nel DB (es. migrazioni
  storiche) o contro regressioni future del lato API.
*/
function rendiImmagineInline(chiaveR2: string, didascalia: string): string {
  // Validazione defense-in-depth: se la chiave non rispetta il formato
  // atteso, non emettere il tag <img>. Questo previene che una chiave
  // malevola (es. 'javascript:alert(1)' o '//evil.com/x.jpg') venga
  // interpolata nell'attributo src.
  if (!REGEX_CHIAVE_VALIDA.test(chiaveR2)) {
    return "";
  }

  const chiaveEscapata = escapaHtml(chiaveR2);
  const altText = didascalia
    ? escapaHtml(didascalia)
    : "Immagine articolo";

  const base = normalizzaBaseUrl();
  // Le chiavi R2 valide non iniziano mai con "/" (il prefisso categoria
  // è sempre 'fotografie/', 'loghi/', 'inline/'). Manteniamo comunque
  // il ramo startsWith("/") per retrocompatibilità con chiavi mock
  // del tipo '/img/mock/foto1.jpg' usate dal mock-db in demo.
  const src = chiaveEscapata.startsWith("/")
    ? `${base}${chiaveEscapata}`
    : `${base}/media/${chiaveEscapata}`;

  let html = `<figure class="articolo-immagine">\n`;
  html += `  <img src="${src}" alt="${altText}" loading="lazy" decoding="async">\n`;

  if (didascalia) {
    html += `  <figcaption class="articolo-immagine-didascalia">${escapaHtml(didascalia)}</figcaption>\n`;
  }

  html += `</figure>`;
  return html;
}

/*
  Estrae tutte le chiavi R2 dai segnaposto presenti nel corpo.
  Usato dopo la creazione dell'articolo per registrare le immagini
  nella tabella immagini_inline.
*/
export function estraiChiaviR2DalCorpo(
  corpo: string
): { chiaveR2: string; didascalia: string | null }[] {
  const risultati: { chiaveR2: string; didascalia: string | null }[] = [];

  REGEX_SEGNAPOSTO.lastIndex = 0;

  let corrispondenza: RegExpExecArray | null;

  while ((corrispondenza = REGEX_SEGNAPOSTO.exec(corpo)) !== null) {
    // La regex garantisce che il gruppo 1 (chiaveR2) sia sempre definito.
    const chiaveR2 = corrispondenza[1]!.trim();
    const didascaliaRaw = corrispondenza[2]?.trim();
    const didascalia = didascaliaRaw && didascaliaRaw.length > 0
      ? didascaliaRaw
      : null;

    if (chiaveR2) {
      risultati.push({ chiaveR2, didascalia });
    }
  }

  return risultati;
}

/*
  Genera un estratto del corpo rimuovendo i segnaposto immagine
  e troncando il testo alla lunghezza specificata.
  Usato per la preview degli articoli nell'elenco.
*/
export function generaEstratto(corpo: string, lunghezzaMax: number = 200): string {
  // Rimuovi i segnaposto immagine
  const testoSolo = corpo.replace(REGEX_SEGNAPOSTO, "").trim();

  if (testoSolo.length <= lunghezzaMax) return testoSolo;

  // Tronca senza spezzare parole
  const troncato = testoSolo.slice(0, lunghezzaMax);
  const ultimoSpazio = troncato.lastIndexOf(" ");

  return ultimoSpazio > lunghezzaMax * 0.8
    ? troncato.slice(0, ultimoSpazio) + "..."
    : troncato + "...";
}

/*
  Valida tutte le chiavi R2 presenti nei segnaposto immagine del corpo.
  Ritorna { ok: true } se tutte le chiavi sono valide.
  Ritorna { ok: false, chiaveInvalida } alla prima chiave non valida.

  Usato dall'endpoint POST /api/articoli per prevenire segnaposto
  con chiavi malevole (http://, data:, javascript:, ecc.).
*/
export function validaChiaviInline(
  corpo: string
): { ok: true } | { ok: false; chiaveInvalida: string } {
  const chiavi = estraiChiaviR2DalCorpo(corpo);

  for (const { chiaveR2 } of chiavi) {
    if (!REGEX_CHIAVE_VALIDA.test(chiaveR2)) {
      return { ok: false, chiaveInvalida: chiaveR2 };
    }
  }

  return { ok: true };
}
