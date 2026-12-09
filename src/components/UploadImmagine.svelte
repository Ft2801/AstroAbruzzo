<script lang="ts">
  /*
    Componente di upload immagini con elaborazione interamente nel browser.
    
    Flusso:
    1. Validazione file (tipo MIME, dimensione)
    2. Decodifica con createImageBitmap()
    3. Resize con OffscreenCanvas (fallback su Canvas)
    4. Codifica WebP (fallback JPEG)
    5. Anteprima con conferma esplicita
    6. Invio al server via fetch + FormData
    7. Gestione risposta e callback
    
    Nessun effetto magnetico, nessun cursore personalizzato.
    Nessuna dipendenza npm oltre Svelte.
  */

  import type { CategoriaMediaR2 } from "@/types";
  import { normalizzaBaseUrl } from "@/lib/base-url";

  // ---- Props ----
  interface Props {
    categoria: CategoriaMediaR2;
    /*
      Callback opzionali. Quando il componente è usato dentro un altro
      componente Svelte (es. FormIscrizioneGruppo) i callback vengono
      invocati normalmente. Quando il componente è montato da una pagina
      Astro tramite client:load, i callback non sopravvivono al confine
      Astro->Svelte: in quel caso il componente emette eventi custom su
      window ('upload-immagine:success' e 'upload-immagine:errore') che
      la pagina può ascoltare con addEventListener.
    */
    onSuccess?: (chiaveR2: string) => void;
    onError?: (messaggio: string) => void;
    etichetta?: string;
    opzionale?: boolean;
    /*
      Token Turnstile per gli upload anonimi di logo_gruppo.
      L'endpoint /api/media/upload richiede token_turnstile per gli upload
      anonimi (categoria logo_gruppo senza autenticazione). Il componente
      padre (es. FormIscrizioneGruppo) deve fornire il token Turnstile
      già risolto dal widget.
      Per gli utenti autenticati il token non è richiesto e viene ignorato.
    */
    tokenTurnstile?: string;
  }

  let {
    categoria,
    onSuccess,
    onError,
    etichetta = "Seleziona immagine",
    opzionale = false,
    tokenTurnstile = "",
  }: Props = $props();

  // ---- Utility per notificare successo/errore ----
  function notificaSuccesso(chiave: string): void {
    if (typeof onSuccess === "function") {
      onSuccess(chiave);
    }
    window.dispatchEvent(
      new CustomEvent("upload-immagine:success", {
        detail: { categoria, chiave },
      })
    );
  }

  function notificaErrore(messaggio: string): void {
    if (typeof onError === "function") {
      onError(messaggio);
    }
    window.dispatchEvent(
      new CustomEvent("upload-immagine:errore", {
        detail: { categoria, messaggio },
      })
    );
  }

  // ---- Costanti ----
  const DIMENSIONE_MAX_INPUT_BYTE = 25 * 1024 * 1024; // 25 MB
  const DIMENSIONE_MAX_SERVER_BYTE = 15 * 1024 * 1024; // 15 MB (limite server)
  const LATO_LUNGO_MAX_PX = 3000;
  const QUALITA_WEBP = 0.85;
  const QUALITA_JPEG_FALLBACK = 0.92;
  const TIPI_MIME_ACCETTATI = ["image/jpeg", "image/png", "image/webp", "image/gif"];

  // ---- Stato ----
  type Fase =
    | "inattivo"
    | "elaborazione"
    | "anteprima"
    | "caricamento"
    | "completato"
    | "errore";

  let fase = $state<Fase>("inattivo");
  let messaggioErrore = $state<string>("");
  let avvisoNonBloccante = $state<string>("");
  let blobElaborato = $state<Blob | null>(null);
  let urlAnteprima = $state<string>("");
  let dimensioniFinali = $state<{ larghezza: number; altezza: number } | null>(null);
  let tipoFinale = $state<string>("");
  let chiaveR2Ricevuta = $state<string>("");

  let inputFile = $state<HTMLInputElement | null>(null);

  // Pulizia URL oggetto quando cambia o il componente viene distrutto
  $effect(() => {
    return () => {
      if (urlAnteprima) {
        URL.revokeObjectURL(urlAnteprima);
      }
    };
  });

  // ---- Formattazione dimensione file ----
  function formattaDimensione(byte: number): string {
    if (byte < 1024) return `${byte} B`;
    if (byte < 1024 * 1024) return `${Math.round(byte / 1024)} KB`;
    return `${(byte / (1024 * 1024)).toFixed(1)} MB`;
  }

  // ---- Verifica magic bytes lato client ----
  // Confronta i primi byte del file con le firme note di JPEG, PNG, WebP, GIF.
  // Aggiunge un livello di difesa oltre al controllo MIME type del browser.
  function verificaMagicBytes(bytes: Uint8Array): boolean {
    if (bytes.length < 12) return false;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return true;
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return true;
    }
    // WebP: "RIFF" .... "WEBP"
    if (
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    ) {
      return true;
    }
    // GIF87a o GIF89a: "GIF8"
    if (
      bytes[0] === 0x47 && // G
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x38 && // 8
      (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 o 9
      bytes[5] === 0x61 // a
    ) {
      return true;
    }
    return false;
  }

  // ---- Calcolo dimensioni di resize ----
  function calcolaDimensioniResize(
    larghezzaOriginale: number,
    altezzaOriginale: number
  ): { larghezza: number; altezza: number } {
    const latoLungo = Math.max(larghezzaOriginale, altezzaOriginale);

    if (latoLungo <= LATO_LUNGO_MAX_PX) {
      return { larghezza: larghezzaOriginale, altezza: altezzaOriginale };
    }

    const rapporto = LATO_LUNGO_MAX_PX / latoLungo;
    return {
      larghezza: Math.round(larghezzaOriginale * rapporto),
      altezza: Math.round(altezzaOriginale * rapporto),
    };
  }

  // ---- Codifica su canvas con fallback ----
  async function codificaSuCanvas(
    bitmap: ImageBitmap,
    larghezza: number,
    altezza: number
  ): Promise<{ blob: Blob; tipo: string; avviso: string }> {
    // Prova OffscreenCanvas prima (Web Worker friendly, più performante)
    const supportaOffscreen =
      typeof OffscreenCanvas !== "undefined";

    let blob: Blob | null = null;
    let tipo = "image/webp";
    let avviso = "";

    if (supportaOffscreen) {
      const canvas = new OffscreenCanvas(larghezza, altezza);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Impossibile ottenere il contesto 2D da OffscreenCanvas");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, larghezza, altezza);

      // Prova WebP
      blob = await canvas.convertToBlob({ type: "image/webp", quality: QUALITA_WEBP });

      // Verifica che il browser abbia davvero prodotto WebP
      if (!blob || blob.type !== "image/webp") {
        blob = await canvas.convertToBlob({ type: "image/jpeg", quality: QUALITA_JPEG_FALLBACK });
        tipo = "image/jpeg";
        avviso = "Il browser non supporta l'esportazione WebP. L'immagine è stata convertita in JPEG.";
      }
    } else {
      // Fallback su Canvas classico (DOM)
      const canvas = document.createElement("canvas");
      canvas.width = larghezza;
      canvas.height = altezza;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Impossibile ottenere il contesto 2D da Canvas");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, larghezza, altezza);

      // Prova WebP tramite toBlob
      blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/webp", QUALITA_WEBP);
      });

      // Verifica il tipo effettivo prodotto
      if (!blob || blob.type !== "image/webp") {
        blob = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob(resolve, "image/jpeg", QUALITA_JPEG_FALLBACK);
        });
        tipo = "image/jpeg";
        avviso = "Il browser non supporta l'esportazione WebP. L'immagine è stata convertita in JPEG.";
      }
    }

    if (!blob) {
      throw new Error("Impossibile codificare l'immagine. Prova con un file diverso.");
    }

    return { blob, tipo, avviso };
  }

  // ---- Gestore selezione file ----
  async function gestisciSelezioneFile(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];

    if (!file) return;

    // Reset stato precedente
    messaggioErrore = "";
    avvisoNonBloccante = "";
    blobElaborato = null;
    if (urlAnteprima) {
      URL.revokeObjectURL(urlAnteprima);
      urlAnteprima = "";
    }
    dimensioniFinali = null;
    tipoFinale = "";

    // 1. Validazione tipo MIME
    if (!TIPI_MIME_ACCETTATI.includes(file.type)) {
      messaggioErrore = `Tipo di file non supportato: ${file.type || "sconosciuto"}. Accetta solo JPEG, PNG e WebP.`;
      fase = "errore";
      notificaErrore(messaggioErrore);
      return;
    }

    // 2. Validazione dimensione
    if (file.size > DIMENSIONE_MAX_INPUT_BYTE) {
      messaggioErrore = `Il file è troppo grande (${formattaDimensione(file.size)}). Dimensione massima: ${formattaDimensione(DIMENSIONE_MAX_INPUT_BYTE)}.`;
      fase = "errore";
      notificaErrore(messaggioErrore);
      return;
    }

    // 3. Validazione magic bytes lato client: lettura dei primi 12 byte
    //    per verificare che la firma reale del file corrisponda a una
    //    delle immagini ammesse. Il MIME type riportato dal browser è
    //    basato sull'estensione e non è affidabile.
    try {
      const bufferHeader = await file.slice(0, 12).arrayBuffer();
      const bytes = new Uint8Array(bufferHeader);
      const magicValido = verificaMagicBytes(bytes);
      if (!magicValido) {
        messaggioErrore =
          "La firma del file non corrisponde a un'immagine JPEG, PNG, WebP o GIF valida. Il file potrebbe essere corrotto o contraffatto.";
        fase = "errore";
        notificaErrore(messaggioErrore);
        return;
      }
    } catch {
      messaggioErrore =
        "Impossibile leggere l'intestazione del file. Riprova con un file diverso.";
      fase = "errore";
      notificaErrore(messaggioErrore);
      return;
    }

    fase = "elaborazione";

    try {
      // 3. Decodifica con createImageBitmap (API nativa, zero dipendenze)
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        throw new Error("Impossibile decodificare l'immagine. Il file potrebbe essere corrotto.");
      }

      const { larghezza: lw, altezza: lh } = calcolaDimensioniResize(
        bitmap.width,
        bitmap.height
      );

      // 4. Codifica con resize
      const { blob, tipo, avviso } = await codificaSuCanvas(bitmap, lw, lh);
      bitmap.close();

      if (avviso) {
        avvisoNonBloccante = avviso;
      }

      // Controllo pre-upload: il blob è già sotto il limite server?
      if (blob.size > DIMENSIONE_MAX_SERVER_BYTE) {
        throw new Error(
          `L'immagine elaborata (${formattaDimensione(blob.size)}) supera il limite di ${formattaDimensione(DIMENSIONE_MAX_SERVER_BYTE)}. Prova con un file di origine più piccolo.`
        );
      }

      blobElaborato = blob;
      dimensioniFinali = { larghezza: lw, altezza: lh };
      tipoFinale = tipo;

      // 5. Anteprima
      if (urlAnteprima) URL.revokeObjectURL(urlAnteprima);
      urlAnteprima = URL.createObjectURL(blob);

      fase = "anteprima";
    } catch (errore) {
      messaggioErrore =
        errore instanceof Error
          ? errore.message
          : "Errore durante l'elaborazione dell'immagine.";
      fase = "errore";
    }
  }

  // ---- Invio al server ----
  async function inviaAlServer(): Promise<void> {
    if (!blobElaborato) return;

    fase = "caricamento";
    messaggioErrore = "";

    try {
      const formData = new FormData();
      // Il filename deve terminare con l'estensione corretta per il cross-check
      // server-side tra estensione e magic bytes.
      const estensione = tipoFinale === "image/webp" ? ".webp" : ".jpg";
      formData.append("immagine", blobElaborato, `immagine${estensione}`);
      formData.append("categoria", categoria);
      // Aggiungiamo il token Turnstile solo per la categoria logo_gruppo
      // quando il prop tokenTurnstile è stato fornito dal componente padre.
      // L'endpoint /api/media/upload richiede il token solo per gli upload
      // anonimi (categoria logo_gruppo senza autenticazione): per gli utenti
      // autenticati il server ignora il token e verifica la sessione.
      // L'invio di un token vuoto o assente è sicuro: il server risponde
      // 400 TURNSTILE_MANCANTE solo nel caso anonimo.
      if (categoria === "logo_gruppo" && tokenTurnstile) {
        formData.append("token_turnstile", tokenTurnstile);
      }

      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/media/upload`, {
        method: "POST",
        body: formData,
      });

      if (!risposta.ok) {
        let messaggioServer = `Errore del server (HTTP ${risposta.status})`;
        try {
          const corpo = await risposta.json() as { errore?: string };
          if (corpo.errore) messaggioServer = corpo.errore;
        } catch {
          // La risposta non è JSON valido, usa il messaggio generico
        }
        throw new Error(messaggioServer);
      }

      const dati = await risposta.json() as { chiave: string };

      if (!dati.chiave) {
        throw new Error("Il server non ha restituito la chiave R2.");
      }

      chiaveR2Ricevuta = dati.chiave;
      fase = "completato";
      notificaSuccesso(dati.chiave);
    } catch (errore) {
      messaggioErrore =
        errore instanceof Error
          ? errore.message
          : "Errore durante il caricamento. Riprova.";
      fase = "errore";
      notificaErrore(messaggioErrore);
    }
  }

  // ---- Annulla e ricomincia ----
  function annulla(): void {
    fase = "inattivo";
    messaggioErrore = "";
    avvisoNonBloccante = "";
    blobElaborato = null;
    if (urlAnteprima) {
      URL.revokeObjectURL(urlAnteprima);
      urlAnteprima = "";
    }
    dimensioniFinali = null;
    tipoFinale = "";
    // Reset input file per permettere la riselezione dello stesso file
    if (inputFile) {
      inputFile.value = "";
    }
  }

  // ---- Riprova dopo errore ----
  function riprova(): void {
    fase = "inattivo";
    messaggioErrore = "";
    if (inputFile) {
      inputFile.value = "";
    }
  }
</script>

<div class="upload-contenitore">
  <!-- Stato: inattivo - mostra il selettore file -->
  {#if fase === "inattivo" || fase === "errore"}
    <div class="upload-area">
      <label class="upload-etichetta" for="input-file-upload">
        {etichetta}
        {#if opzionale}
          <span class="upload-opzionale">(opzionale)</span>
        {/if}
      </label>

      <div class="upload-zona">
        <svg
          class="upload-icona"
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
          />
        </svg>

        <p class="upload-istruzioni">
          Clicca per selezionare un'immagine
        </p>
        <p class="upload-vincoli">
          JPEG, PNG, WebP o GIF - massimo {formattaDimensione(DIMENSIONE_MAX_INPUT_BYTE)}
        </p>

        <input
          id="input-file-upload"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          class="upload-input-nascosto"
          bind:this={inputFile}
          onchange={gestisciSelezioneFile}
          aria-describedby={messaggioErrore ? "upload-errore" : undefined}
        />
      </div>

      {#if fase === "errore" && messaggioErrore}
        <div class="upload-messaggio-errore" id="upload-errore" role="alert">
          <p>{messaggioErrore}</p>
          <button type="button" class="btn btn-spettro upload-btn-riprova" onclick={riprova}>
            Riprova
          </button>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Stato: elaborazione -->
  {#if fase === "elaborazione"}
    <div class="upload-stato-elaborazione" role="status" aria-live="polite">
      <div class="upload-spinner" aria-hidden="true"></div>
      <p class="upload-stato-testo">Elaborazione immagine in corso...</p>
      <p class="upload-stato-dettaglio">
        Ridimensionamento e conversione nel browser
      </p>
    </div>
  {/if}

  <!-- Stato: anteprima - mostra immagine elaborata e richiede conferma -->
  {#if fase === "anteprima" && urlAnteprima && dimensioniFinali}
    <div class="upload-anteprima">
      <p class="upload-anteprima-titolo">Anteprima immagine elaborata</p>

      {#if avvisoNonBloccante}
        <div class="upload-avviso" role="status">
          {avvisoNonBloccante}
        </div>
      {/if}

      <div class="upload-anteprima-immagine-contenitore">
        <img
          src={urlAnteprima}
          alt="Anteprima dell'immagine selezionata dopo l'elaborazione"
          class="upload-anteprima-immagine"
        />
      </div>

      <dl class="upload-metadati">
        <div class="upload-metadato">
          <dt>Dimensioni</dt>
          <dd>{dimensioniFinali.larghezza} x {dimensioniFinali.altezza} px</dd>
        </div>
        <div class="upload-metadato">
          <dt>Formato</dt>
          <dd>{tipoFinale === "image/webp" ? "WebP" : "JPEG"}</dd>
        </div>
        <div class="upload-metadato">
          <dt>Dimensione file</dt>
          <dd>{blobElaborato ? formattaDimensione(blobElaborato.size) : "-"}</dd>
        </div>
      </dl>

      <div class="upload-azioni-anteprima">
        <button
          type="button"
          class="btn btn-primario"
          onclick={inviaAlServer}
        >
          Conferma e carica
        </button>
        <button
          type="button"
          class="btn btn-spettro"
          onclick={annulla}
        >
          Annulla
        </button>
      </div>
    </div>
  {/if}

  <!-- Stato: caricamento -->
  {#if fase === "caricamento"}
    <div class="upload-stato-elaborazione" role="status" aria-live="polite">
      <div class="upload-spinner" aria-hidden="true"></div>
      <p class="upload-stato-testo">Caricamento in corso...</p>
      <p class="upload-stato-dettaglio">
        Invio al server - attendere
      </p>
    </div>
  {/if}

  <!-- Stato: completato -->
  {#if fase === "completato"}
    <div class="upload-completato" role="status">
      <div class="upload-completato-icona" aria-hidden="true">
        <svg
          width="32"
          height="32"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      </div>
      <p class="upload-completato-testo">Immagine caricata con successo</p>
      {#if urlAnteprima}
        <img
          src={urlAnteprima}
          alt="Immagine caricata"
          class="upload-anteprima-immagine upload-anteprima-immagine-piccola"
        />
      {/if}
      <button
        type="button"
        class="btn btn-spettro upload-btn-cambia"
        onclick={annulla}
      >
        Cambia immagine
      </button>
    </div>
  {/if}
</div>

<style>
  .upload-contenitore {
    width: 100%;
  }

  /* ---- Area di selezione ---- */
  .upload-etichetta {
    display: block;
    font-size: var(--font-dimensione-sm);
    font-weight: var(--font-peso-medio);
    color: var(--colore-testo-secondario);
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
    text-transform: uppercase;
    margin-bottom: var(--spazio-2);
  }

  .upload-opzionale {
    font-weight: var(--font-peso-normale);
    text-transform: none;
    letter-spacing: normal;
    color: var(--colore-testo-disabilitato);
    margin-left: var(--spazio-1);
  }

  .upload-zona {
    position: relative;
    border: 1px dashed var(--colore-bordo);
    border-radius: var(--raggio-lg);
    padding: var(--spazio-10) var(--spazio-6);
    text-align: center;
    background-color: var(--colore-superficie-elevata);
    transition: border-color var(--transizione-veloce), background-color var(--transizione-veloce);
    cursor: pointer;
  }

  .upload-zona:hover {
    border-color: var(--colore-accento-scuro);
    background-color: var(--colore-schiacciato);
  }

  .upload-zona:focus-within {
    border-color: var(--colore-accento);
    outline: 2px solid var(--colore-accento);
    outline-offset: 2px;
  }

  .upload-icona {
    color: var(--colore-testo-secondario);
    margin-inline: auto;
    margin-bottom: var(--spazio-4);
  }

  .upload-istruzioni {
    font-size: var(--font-dimensione-base);
    color: var(--colore-testo-primario);
    margin-bottom: var(--spazio-2);
  }

  .upload-vincoli {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-testo-disabilitato);
  }

  /* Input file invisibile ma coprono tutta la zona cliccabile */
  .upload-input-nascosto {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }

  /* ---- Messaggio errore ---- */
  .upload-messaggio-errore {
    margin-top: var(--spazio-4);
    padding: var(--spazio-4);
    background-color: rgba(224, 82, 82, 0.08);
    border: 1px solid rgba(224, 82, 82, 0.3);
    border-radius: var(--raggio-md);
    color: var(--colore-errore-testo);
    font-size: var(--font-dimensione-sm);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--spazio-4);
    flex-wrap: wrap;
  }

  .upload-btn-riprova {
    flex-shrink: 0;
    font-size: var(--font-dimensione-xs);
  }

  /* ---- Stato elaborazione e caricamento ---- */
  .upload-stato-elaborazione {
    padding: var(--spazio-10) var(--spazio-6);
    text-align: center;
    border: 1px solid var(--colore-bordo);
    border-radius: var(--raggio-lg);
    background-color: var(--colore-superficie-elevata);
  }

  .upload-spinner {
    width: 2.5rem;
    height: 2.5rem;
    border: 3px solid var(--colore-bordo);
    border-top-color: var(--colore-accento);
    border-radius: 50%;
    margin-inline: auto;
    margin-bottom: var(--spazio-4);
    animation: ruota 0.8s linear infinite;
  }

  @keyframes ruota {
    to { transform: rotate(360deg); }
  }

  .upload-stato-testo {
    font-size: var(--font-dimensione-base);
    font-weight: var(--font-peso-medio);
    color: var(--colore-testo-primario);
    margin-bottom: var(--spazio-2);
  }

  .upload-stato-dettaglio {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-testo-secondario);
  }

  /* ---- Anteprima ---- */
  .upload-anteprima {
    border: 1px solid var(--colore-bordo);
    border-radius: var(--raggio-lg);
    padding: var(--spazio-6);
    background-color: var(--colore-superficie-elevata);
  }

  .upload-anteprima-titolo {
    font-size: var(--font-dimensione-sm);
    font-weight: var(--font-peso-semibold);
    color: var(--colore-testo-secondario);
    text-transform: uppercase;
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
    margin-bottom: var(--spazio-4);
  }

  .upload-avviso {
    padding: var(--spazio-3) var(--spazio-4);
    background-color: rgba(212, 148, 58, 0.1);
    border: 1px solid rgba(212, 148, 58, 0.3);
    border-radius: var(--raggio-md);
    color: var(--colore-avviso);
    font-size: var(--font-dimensione-sm);
    margin-bottom: var(--spazio-4);
  }

  .upload-anteprima-immagine-contenitore {
    margin-bottom: var(--spazio-4);
    border-radius: var(--raggio-md);
    overflow: hidden;
    background-color: var(--colore-sfondo);
    max-height: 20rem;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .upload-anteprima-immagine {
    max-width: 100%;
    max-height: 20rem;
    object-fit: contain;
    display: block;
    border-radius: var(--raggio-md);
  }

  .upload-anteprima-immagine-piccola {
    max-height: 8rem;
    margin-inline: auto;
    margin-block: var(--spazio-4);
  }

  /* ---- Metadati immagine elaborata ---- */
  .upload-metadati {
    display: flex;
    gap: var(--spazio-6);
    flex-wrap: wrap;
    margin-bottom: var(--spazio-6);
    padding: var(--spazio-4);
    background-color: var(--colore-sfondo);
    border-radius: var(--raggio-md);
  }

  .upload-metadato {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-1);
  }

  .upload-metadato dt {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
    text-transform: uppercase;
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
  }

  .upload-metadato dd {
    font-size: var(--font-dimensione-sm);
    font-weight: var(--font-peso-medio);
    color: var(--colore-testo-primario);
    font-family: monospace;
  }

  /* ---- Azioni anteprima ---- */
  .upload-azioni-anteprima {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
  }

  /* ---- Completato ---- */
  .upload-completato {
    padding: var(--spazio-8) var(--spazio-6);
    text-align: center;
    border: 1px solid rgba(76, 175, 125, 0.3);
    border-radius: var(--raggio-lg);
    background-color: rgba(76, 175, 125, 0.06);
  }

  .upload-completato-icona {
    color: var(--colore-successo);
    margin-inline: auto;
    margin-bottom: var(--spazio-3);
  }

  .upload-completato-testo {
    font-size: var(--font-dimensione-base);
    font-weight: var(--font-peso-medio);
    color: var(--colore-successo);
    margin-bottom: var(--spazio-4);
  }

  .upload-btn-cambia {
    margin-top: var(--spazio-4);
    font-size: var(--font-dimensione-xs);
  }
</style>
