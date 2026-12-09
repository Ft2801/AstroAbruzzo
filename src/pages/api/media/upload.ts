/*
  Endpoint POST /api/media/upload
  Richiede una sessione valida. Gli utenti non autenticati ricevono 401.

  Eccezione: la categoria "logo_gruppo" è accessibile anche agli utenti
  anonimi (serve per l'iscrizione pubblica a un gruppo). In questo caso
  l'upload viene registrato con id_uploader = NULL (anonimo) e un limite
  dimensione più restrittivo (2 MB) per ridurre il rischio di abuso.
*/

import type { APIRoute } from "astro";
import type { CategoriaMediaR2 } from "@/types";
import { PREFISSI_R2 } from "@/types";
import { ottieniAccountDaLocals } from "@/lib/auth";
import { registraUploadMedia } from "@/lib/db";
import { verificaTurnstile } from "@/lib/turnstile";

const DIMENSIONE_MAX_BYTE = 15 * 1024 * 1024;
const DIMENSIONE_MAX_BYTE_ANONIMO = 2 * 1024 * 1024;

/*
  Rate limiting in-memory per gli upload anonimi (categoria logo_gruppo).
  Limite: 5 upload per IP in 1 ora. Senza questo limite, un attaccante
  potrebbe inviare centinaia di richieste POST con file da 2MB ciascuno
  riempiendo il bucket R2 di oggetti orfani e causando costi crescenti.
  La Map è per-istanza Worker e viene azzerata al riavvio o al rideploy:
  è un deterrente efficace per attacchi non distribuiti. Per rate
  limiting persistente servirebbe KV o Durable Objects.
*/
const UPLOAD_ANONIMO_RATE_LIMIT_FINESTRA_MS = 60 * 60 * 1000;
const UPLOAD_ANONIMO_RATE_LIMIT_MAX = 5;

interface RecordUploadAnonimoRate {
  conteggio: number;
  primoTentativo: number;
}

const uploadAnonimoRateLimitMap = new Map<string, RecordUploadAnonimoRate>();

function verificaRateLimitUploadAnonimo(ip: string): boolean {
  const ora = Date.now();

  if (uploadAnonimoRateLimitMap.size > 200) {
    for (const [chiave, record] of uploadAnonimoRateLimitMap.entries()) {
      if (ora - record.primoTentativo > UPLOAD_ANONIMO_RATE_LIMIT_FINESTRA_MS) {
        uploadAnonimoRateLimitMap.delete(chiave);
      }
    }
  }

  const record = uploadAnonimoRateLimitMap.get(ip);
  if (!record || ora - record.primoTentativo > UPLOAD_ANONIMO_RATE_LIMIT_FINESTRA_MS) {
    uploadAnonimoRateLimitMap.set(ip, { conteggio: 1, primoTentativo: ora });
    return true;
  }

  record.conteggio += 1;
  return record.conteggio <= UPLOAD_ANONIMO_RATE_LIMIT_MAX;
}

/*
  Reset della Map del rate limit per upload anonimi. Esposizione destinata
  esclusivamente ai test di integrazione per isolare ogni scenario; non
  richiamare in codice di produzione.
*/
export function _resetRateLimitUploadAnonimoPerTest(): void {
  uploadAnonimoRateLimitMap.clear();
}

function estraiIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "sconosciuto"
  );
}

const MAGIC_BYTES = {
  JPEG: [0xff, 0xd8, 0xff],
  PNG: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  WEBP_RIFF: [0x52, 0x49, 0x46, 0x46],
  WEBP_WEBP: [0x57, 0x45, 0x42, 0x50],
  GIF_87A: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61],
  GIF_89A: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
} as const;

const ESTENSIONI: Record<string, string[]> = {
  jpeg: [".jpg", ".jpeg"],
  png: [".png"],
  webp: [".webp"],
  gif: [".gif"],
};

type TipoRilevato = "jpeg" | "png" | "webp" | "gif";

type RisultatoVerifica =
  | { ok: true; tipo: TipoRilevato }
  | { ok: false; messaggio: string };

function verificaMagicBytes(buffer: ArrayBuffer): RisultatoVerifica {
  const bytes = new Uint8Array(buffer, 0, Math.min(12, buffer.byteLength));

  if (
    bytes.length >= 3 &&
    bytes[0] === MAGIC_BYTES.JPEG[0] &&
    bytes[1] === MAGIC_BYTES.JPEG[1] &&
    bytes[2] === MAGIC_BYTES.JPEG[2]
  ) {
    return { ok: true, tipo: "jpeg" };
  }

  if (bytes.length >= 8) {
    const corrispondePng = MAGIC_BYTES.PNG.every(
      (byte, indice) => bytes[indice] === byte
    );
    if (corrispondePng) return { ok: true, tipo: "png" };
  }

  if (bytes.length >= 12) {
    const corrispondeRiff = MAGIC_BYTES.WEBP_RIFF.every(
      (byte, indice) => bytes[indice] === byte
    );
    const corrispondeWebp = MAGIC_BYTES.WEBP_WEBP.every(
      (byte, indice) => bytes[indice + 8] === byte
    );
    if (corrispondeRiff && corrispondeWebp) return { ok: true, tipo: "webp" };
  }

  if (bytes.length >= 6) {
    const corrispondeGif87 = MAGIC_BYTES.GIF_87A.every(
      (byte, indice) => bytes[indice] === byte
    );
    const corrispondeGif89 = MAGIC_BYTES.GIF_89A.every(
      (byte, indice) => bytes[indice] === byte
    );
    if (corrispondeGif87 || corrispondeGif89) return { ok: true, tipo: "gif" };
  }

  return {
    ok: false,
    messaggio: "Tipo di file non supportato. Il server accetta solo JPEG, PNG, WebP e GIF.",
  };
}

function generaChiaveR2(categoria: CategoriaMediaR2, tipo: TipoRilevato): string {
  const ora = new Date();
  const anno = ora.getUTCFullYear();
  const mese = String(ora.getUTCMonth() + 1).padStart(2, "0");
  const uuid = crypto.randomUUID();
  // Per la chiave R2 usiamo sempre l'estensione canonica (.jpg per i JPEG),
  // indipendentemente dall'estensione del filename originale. Questo garantisce
  // chiavi uniformi e semplifica la validazione server-side in
  // src/lib/validazione-media.ts. La validazione dell'estensione del filename
  // originale avviene prima, in fase di cross-check con i magic bytes.
  const estensione = ESTENSIONI[tipo]![0]!;
  // PREFISSI_R2[categoria] include già lo slash finale, per coerenza con
  // validaChiaveR2 che usa startsWith sullo stesso prefisso.
  const prefisso = PREFISSI_R2[categoria];
  return `${prefisso}${anno}/${mese}/${uuid}${estensione}`;
}

function tipoAContentType(tipo: TipoRilevato): string {
  const mappa: Record<TipoRilevato, string> = {
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
  };
  return mappa[tipo];
}

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio temporaneamente non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return rispostaErrore(400, "Il corpo della richiesta deve essere multipart/form-data", "CONTENT_TYPE_NON_VALIDO");
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return rispostaErrore(400, "Impossibile leggere il corpo della richiesta", "FORM_DATA_NON_VALIDO");
  }

  const fileBlob = formData.get("immagine");
  if (!fileBlob || !(fileBlob instanceof File)) {
    return rispostaErrore(400, 'Campo "immagine" mancante o non è un file', "FILE_MANCANTE");
  }

  const categoriaRaw = formData.get("categoria");
  if (!categoriaRaw || typeof categoriaRaw !== "string") {
    return rispostaErrore(400, 'Campo "categoria" mancante', "CATEGORIA_MANCANTE");
  }

  const categorieLecite: CategoriaMediaR2[] = ["logo_gruppo", "fotografia", "immagine_inline"];
  if (!categorieLecite.includes(categoriaRaw as CategoriaMediaR2)) {
    return rispostaErrore(400, `Categoria non valida: ${categoriaRaw}`, "CATEGORIA_NON_VALIDA");
  }
  const categoria = categoriaRaw as CategoriaMediaR2;

  // Autenticazione: la categoria "logo_gruppo" può essere caricata anche da
  // utenti anonimi per l'iscrizione pubblica a un gruppo. In quel caso
  // l'uploader viene registrato come 0 (anonimo).
  const account = ottieniAccountDaLocals(locals);
  const isAnonymousUpload = !account && categoria === "logo_gruppo";
  if (!account && !isAnonymousUpload) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }

  // Per gli upload anonimi applichiamo rate limiting (5/ora/IP) e verifichiamo
  // il token Turnstile obbligatorio nel campo "token_turnstile" del multipart.
  // Il token anti-bot è richiesto per ridurre il rischio di abuso del flusso
  // pubblico: senza di esso la richiesta viene rifiutata con 400.
  if (isAnonymousUpload) {
    const ip = estraiIp(request);
    if (!verificaRateLimitUploadAnonimo(ip)) {
      return rispostaErrore(
        429,
        "Troppi upload da questo indirizzo IP. Riprova tra un'ora.",
        "RATE_LIMIT_SUPERATO"
      );
    }

    const tokenTurnstile = formData.get("token_turnstile");
    if (typeof tokenTurnstile !== "string" || tokenTurnstile.trim() === "") {
      return rispostaErrore(
        400,
        "Token anti-bot mancante",
        "TURNSTILE_MANCANTE"
      );
    }
    const risultatoTurnstile = await verificaTurnstile(
      env.TURNSTILE_SECRET_KEY,
      tokenTurnstile,
      ip
    );
    if (!risultatoTurnstile.ok) {
      return rispostaErrore(
        400,
        risultatoTurnstile.errore ?? "Verifica anti-bot fallita",
        "TURNSTILE_FALLITO"
      );
    }
  }

  // uploaderId è null per gli upload anonimi (logo gruppo in iscrizione
  // pubblica): la tabella media_uploads ha id_uploader nullable proprio per
  // supportare questo caso, e il trigger di ownership sul INSERT di gruppi
  // verifica solo la categoria, non l'uploader.
  const uploaderId: number | null = account?.id ?? null;
  const dimensioneMaxByte = isAnonymousUpload ? DIMENSIONE_MAX_BYTE_ANONIMO : DIMENSIONE_MAX_BYTE;

  // Pre-check Content-Length per evitare memory exhaustion: se il client dichiara
  // un corpo più grande del limite, rifiuta subito prima di caricare il file in memoria.
  const contentLength = parseInt(request.headers.get("content-length") ?? "0", 10);
  if (contentLength > dimensioneMaxByte) {
    const limiteMB = Math.round(dimensioneMaxByte / (1024 * 1024));
    return rispostaErrore(413, `File troppo grande (Content-Length: ${contentLength} byte). Massimo consentito: ${limiteMB} MB.`, "FILE_TROPPO_GRANDE");
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await fileBlob.arrayBuffer();
  } catch {
    return rispostaErrore(400, "Impossibile leggere il file", "LETTURA_FILE_FALLITA");
  }

  const verifica = verificaMagicBytes(buffer);
  if (!verifica.ok) {
    return rispostaErrore(415, verifica.messaggio, "TIPO_FILE_NON_SUPPORTATO");
  }
  const tipoRilevato = verifica.tipo;

  // Verifica coerenza tra estensione del filename e magic bytes rilevati.
  // Accettiamo sia .jpg che .jpeg per i file JPEG: entrambe le estensioni
  // sono valide e diffuserissime, rifiutare l'una o l'altra creerebbe
  // inconsistenze con la validazione delle chiavi R2 che le ammette entrambe.
  const nomeFile = fileBlob.name.toLowerCase();
  const estensioniAttese = ESTENSIONI[tipoRilevato]!;
  if (!estensioniAttese.some((ext) => nomeFile.endsWith(ext))) {
    return rispostaErrore(
      415,
      `L'estensione del file non corrisponde al contenuto rilevato. Atteso: ${estensioniAttese.join(" o ")}, rilevato: ${tipoRilevato}`,
      "ESTENSIONE_NON_CORRISPONDE"
    );
  }

  if (buffer.byteLength > dimensioneMaxByte) {
    const dimensioneMB = (buffer.byteLength / (1024 * 1024)).toFixed(1);
    const limiteMB = Math.round(dimensioneMaxByte / (1024 * 1024));
    return rispostaErrore(413, `File troppo grande: ${dimensioneMB} MB. Massimo consentito: ${limiteMB} MB.`, "FILE_TROPPO_GRANDE");
  }

  const chiave = generaChiaveR2(categoria, tipoRilevato);
  const contentTypeMime = tipoAContentType(tipoRilevato);

  const r2 = env.MEDIA as R2Bucket;
  try {
    await r2.put(chiave, buffer, {
      httpMetadata: {
        contentType: contentTypeMime,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
  } catch (errore) {
    console.error("Errore salvataggio R2:", errore);
    return rispostaErrore(500, "Errore durante il salvataggio del file", "SALVATAGGIO_FALLITO");
  }

  try {
    const oggettoSalvato = await r2.head(chiave);

    if (!oggettoSalvato) {
      console.error("Verifica R2 fallita: oggetto non trovato", { chiave });
      return rispostaErrore(500, "Errore di integrità: il file non è stato salvato correttamente", "VERIFICA_FALLITA");
    }

    if (oggettoSalvato.size !== buffer.byteLength) {
      console.error("Verifica R2 fallita: dimensione non corrisponde", {
        chiave,
        atteso: buffer.byteLength,
        trovato: oggettoSalvato.size,
      });
      try { await r2.delete(chiave); } catch { /* ignora */ }
      return rispostaErrore(500, "Errore di integrità: dimensione file non corrisponde", "VERIFICA_DIMENSIONE_FALLITA");
    }
  } catch (errore) {
    console.error("Errore verifica R2:", errore);
    return rispostaErrore(500, "Errore durante la verifica del file salvato", "VERIFICA_ERRORE");
  }

  // Registra l'upload nella tabella media_uploads per tracciare l'ownership.
  // Questo permette di verificare, quando un utente referenzia una chiave R2
  // in fotografie/articoli/gruppi, che la chiave appartenga effettivamente
  // a quell'utente (prevenzione IDOR sulle chiavi R2).
  try {
    const db = env.DB as D1Database;
    await registraUploadMedia(db, {
      chiave_r2: chiave,
      id_uploader: uploaderId,
      categoria,
    });
  } catch (errore) {
    console.error("Errore registrazione upload media_uploads:", errore);
    // Tenta di ripristinare lo stato precedente cancellando l'oggetto R2
    // appena caricato, per evitare di lasciare orfani non tracciati. Il
    // cron di pulizia media orfani li rimuove comunque dopo 7 giorni, ma
    // la cancellazione immediata mantiene coerente il sistema.
    try {
      await r2.delete(chiave);
    } catch (erroreDelete) {
      console.error("Errore cleanup R2 dopo fallimento DB:", erroreDelete);
    }
    return rispostaErrore(
      500,
      "Errore durante la registrazione dell'upload",
      "ERRORE_REGISTRAZIONE_UPLOAD"
    );
  }

  return new Response(JSON.stringify({ chiave }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
