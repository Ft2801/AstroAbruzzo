<script lang="ts">
  /*
    Editor per la composizione di articoli.

    Il corpo è testo semplice con segnaposto per immagini inline.
    Formato segnaposto: [[immagine:chiave_r2|didascalia]]

    L'inserimento di un'immagine inline:
    1. Apre il componente UploadImmagine
    2. Al completamento dell'upload, inserisce il segnaposto nel testo
       alla posizione corrente del cursore
    3. Registra la chiave R2 per la lista delle immagini inserite

    La registrazione nella tabella immagini_inline avviene server-side
    dopo la creazione dell'articolo (vedi endpoint POST /api/articoli).
  */

  import UploadImmagine from "./UploadImmagine.svelte";
  import { normalizzaBaseUrl } from "@/lib/base-url";

  interface GruppoOpzione {
    id: number;
    nome: string;
  }

  interface Props {
    gruppiDisponibili: GruppoOpzione[];
    idGruppoAccount: number | null;
    isSuperAdmin: boolean;
  }

  let {
    gruppiDisponibili,
    idGruppoAccount,
    isSuperAdmin,
  }: Props = $props();

  // ---- Stato form ----
  let titolo = $state("");
  let corpo = $state("");
  let idGruppo = $state<string>(
    idGruppoAccount ? String(idGruppoAccount) : ""
  );

  // ---- Stato UI ----
  let caricamento = $state(false);
  let inviato = $state(false);
  let erroreGlobale = $state("");
  let erroriCampi = $state<Record<string, string>>({});
  let mostraUploadInline = $state(false);
  let didascaliaPendente = $state("");

  // Riferimento all'area di testo per l'inserimento del segnaposto
  let areaTestoRef = $state<HTMLTextAreaElement | null>(null);

  // Posizione del cursore salvata prima dell'apertura dell'upload
  let posizioneCursore = $state<{ inizio: number; fine: number } | null>(null);

  function salvaPosizioneCursore(): void {
    if (!areaTestoRef) return;
    posizioneCursore = {
      inizio: areaTestoRef.selectionStart,
      fine: areaTestoRef.selectionEnd,
    };
  }

  function apriUploadInline(): void {
    salvaPosizioneCursore();
    mostraUploadInline = true;
    didascaliaPendente = "";
  }

  function chiudiUploadInline(): void {
    mostraUploadInline = false;
    didascaliaPendente = "";
    posizioneCursore = null;
  }

  function gestisciSuccessUploadInline(chiaveR2: string): void {
    // Costruisci il segnaposto
    const didascalia = didascaliaPendente.trim();
    const segnaposto = didascalia
      ? `[[immagine:${chiaveR2}|${didascalia}]]`
      : `[[immagine:${chiaveR2}]]`;

    // Inserisci il segnaposto alla posizione del cursore
    if (posizioneCursore !== null) {
      const prima = corpo.slice(0, posizioneCursore.inizio);
      const dopo = corpo.slice(posizioneCursore.fine);
      corpo = `${prima}\n${segnaposto}\n${dopo}`;
    } else {
      corpo = corpo + `\n${segnaposto}\n`;
    }

    mostraUploadInline = false;
    posizioneCursore = null;
    didascaliaPendente = "";

    // Ripristina il focus sull'area di testo
    setTimeout(() => {
      areaTestoRef?.focus();
    }, 100);
  }

  function gestisciErroreUploadInline(messaggio: string): void {
    erroriCampi = { ...erroriCampi, upload_inline: messaggio };
  }

  function validaForm(): boolean {
    const nuoviErrori: Record<string, string> = {};

    if (!titolo.trim()) nuoviErrori["titolo"] = "Il titolo è obbligatorio";
    if (!corpo.trim()) nuoviErrori["corpo"] = "Il corpo dell'articolo è obbligatorio";
    if (!idGruppo && gruppiDisponibili.length > 0) {
      nuoviErrori["id_gruppo"] = "Seleziona un gruppo";
    }

    erroriCampi = nuoviErrori;
    return Object.keys(nuoviErrori).length === 0;
  }

  async function gestisciSubmit(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (caricamento) return;

    erroreGlobale = "";

    if (!validaForm()) return;

    caricamento = true;

    const payload: Record<string, unknown> = {
      titolo: titolo.trim(),
      corpo: corpo.trim(),
    };

    if (idGruppo) payload["id_gruppo"] = parseInt(idGruppo, 10);

    try {
      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/articoli`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const dati = await risposta.json() as {
        errore?: string;
        errori_campi?: Record<string, string>;
      };

      if (risposta.ok) {
        inviato = true;
        return;
      }

      if (dati.errori_campi) erroriCampi = dati.errori_campi;
      erroreGlobale = dati.errore ?? "Errore durante l'invio. Riprova.";
    } catch {
      erroreGlobale = "Errore di rete. Verifica la connessione e riprova.";
    } finally {
      caricamento = false;
    }
  }

  // Conta i caratteri del corpo
  const conteggioCaratteri = $derived(corpo.length);

  // Conta le immagini inline nel corpo
  const conteggioImmagini = $derived(
    (corpo.match(/\[\[immagine:/g) ?? []).length
  );
</script>

{#if inviato}
  <div class="notifica notifica-successo" role="status">
    <p>
      Articolo inviato con successo. Sarà visibile dopo l'approvazione
      dell'amministratore.
    </p>
    <a
      href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/articoli`}
      class="btn btn-spettro"
      style="margin-top: var(--spazio-4);"
    >
      Torna agli articoli
    </a>
  </div>
{:else}
  <form class="editor-form" onsubmit={gestisciSubmit} novalidate>

    <!-- Titolo -->
    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="articolo-titolo">
        Titolo
      </label>
      <input
        id="articolo-titolo"
        type="text"
        class="input {erroriCampi['titolo'] ? 'input-errore' : ''}"
        bind:value={titolo}
        disabled={caricamento}
        placeholder="Titolo dell'articolo"
      />
      {#if erroriCampi['titolo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['titolo']}</p>
      {/if}
    </div>

    <!-- Gruppo -->
    {#if gruppiDisponibili.length > 0}
      <div class="campo-form">
        <label
          class="etichetta {gruppiDisponibili.length > 0 ? 'etichetta-richiesta' : ''}"
          for="articolo-gruppo"
        >
          Gruppo
        </label>
        <select
          id="articolo-gruppo"
          class="select {erroriCampi['id_gruppo'] ? 'select-errore' : ''}"
          bind:value={idGruppo}
          disabled={caricamento || (!isSuperAdmin && idGruppoAccount !== null)}
        >
          {#if isSuperAdmin}
            <option value="">Seleziona un gruppo...</option>
          {/if}
          {#each gruppiDisponibili as gruppo}
            <option value={String(gruppo.id)}>{gruppo.nome}</option>
          {/each}
        </select>
        {#if erroriCampi['id_gruppo']}
          <p class="messaggio-errore" role="alert">{erroriCampi['id_gruppo']}</p>
        {/if}
      </div>
    {/if}

    <!-- Area di testo corpo -->
    <div class="campo-form">
      <div class="editor-toolbar">
        <label class="etichetta etichetta-richiesta" for="articolo-corpo">
          Corpo dell'articolo
        </label>
        <div class="editor-toolbar-azioni">
          <button
            type="button"
            class="btn btn-spettro editor-btn-inline"
            onclick={apriUploadInline}
            disabled={caricamento}
            title="Inserisci immagine nel testo"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path stroke-linecap="round" stroke-linejoin="round"
                d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
            </svg>
            Inserisci immagine
          </button>
        </div>
      </div>

      <textarea
        id="articolo-corpo"
        class="textarea editor-area {erroriCampi['corpo'] ? 'textarea-errore' : ''}"
        bind:value={corpo}
        bind:this={areaTestoRef}
        disabled={caricamento}
        placeholder="Scrivi il testo dell'articolo...

Puoi usare due a-capo per separare i paragrafi.
Usa il pulsante 'Inserisci immagine' per aggiungere fotografie nel testo."
        rows={20}
        onclick={salvaPosizioneCursore}
        onkeyup={salvaPosizioneCursore}
      ></textarea>

      <div class="editor-contatori" aria-live="polite">
        <span class="editor-contatore">
          {conteggioCaratteri} caratteri
        </span>
        {#if conteggioImmagini > 0}
          <span class="editor-contatore">
            {conteggioImmagini} immagine{conteggioImmagini !== 1 ? "i" : ""} inline
          </span>
        {/if}
      </div>

      {#if erroriCampi['corpo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['corpo']}</p>
      {/if}
    </div>

    <!-- Panel upload immagine inline -->
    {#if mostraUploadInline}
      <div class="upload-inline-panel">
        <div class="upload-inline-panel-intestazione">
          <h3 class="upload-inline-panel-titolo">Inserisci immagine nel testo</h3>
          <button
            type="button"
            class="btn btn-spettro btn-piccolo"
            onclick={chiudiUploadInline}
          >
            Annulla
          </button>
        </div>

        <div class="campo-form">
          <label class="etichetta" for="didascalia-inline">
            Didascalia dell'immagine
          </label>
          <input
            id="didascalia-inline"
            type="text"
            class="input"
            bind:value={didascaliaPendente}
            placeholder="Descrizione breve dell'immagine (opzionale)"
          />
        </div>

        <UploadImmagine
          categoria="immagine_inline"
          etichetta="Carica immagine da inserire"
          opzionale={false}
          onSuccess={gestisciSuccessUploadInline}
          onError={gestisciErroreUploadInline}
        />

        {#if erroriCampi['upload_inline']}
          <p class="messaggio-errore" role="alert">{erroriCampi['upload_inline']}</p>
        {/if}
      </div>
    {/if}

    <!-- Guida al formato -->
    <div class="editor-guida">
      <h3 class="editor-guida-titolo">Formato del testo</h3>
      <ul class="editor-guida-lista">
        <li>Due a-capo = nuovo paragrafo</li>
        <li>Un a-capo = interruzione di riga</li>
        <li>Le immagini vengono inserite tramite il pulsante "Inserisci immagine"</li>
        <li>Il formato del segnaposto immagine è:
          <code>[[immagine:chiave_r2|didascalia]]</code>
        </li>
      </ul>
    </div>

    {#if erroreGlobale}
      <div class="notifica notifica-errore" role="alert" aria-live="assertive">
        {erroreGlobale}
      </div>
    {/if}

    <div class="form-azioni">
      <button
        type="submit"
        class="btn btn-primario"
        disabled={caricamento}
        aria-busy={caricamento}
      >
        {caricamento ? "Invio in corso..." : "Invia articolo"}
      </button>
      <a href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/articoli`} class="btn btn-spettro">Annulla</a>
    </div>

  </form>
{/if}

<style>
  .editor-form {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  /* Toolbar editor */
  .editor-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--spazio-4);
    margin-bottom: var(--spazio-2);
    flex-wrap: wrap;
  }

  .editor-toolbar-azioni {
    display: flex;
    gap: var(--spazio-2);
  }

  .editor-btn-inline {
    display: flex;
    align-items: center;
    gap: var(--spazio-2);
    font-size: var(--font-dimensione-sm);
    padding: var(--spazio-2) var(--spazio-4);
  }

  /* Area di testo editor */
  .editor-area {
    font-family: monospace;
    font-size: var(--font-dimensione-sm);
    line-height: var(--altezza-riga-larga);
    min-height: 24rem;
    resize: vertical;
  }

  /* Contatori */
  .editor-contatori {
    display: flex;
    gap: var(--spazio-6);
    margin-top: var(--spazio-2);
  }

  .editor-contatore {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
  }

  /* Panel upload inline */
  .upload-inline-panel {
    padding: var(--spazio-6);
    background-color: var(--colore-superficie-elevata);
    border: 1px solid var(--colore-accento-scuro);
    border-radius: var(--raggio-lg);
    display: flex;
    flex-direction: column;
    gap: var(--spazio-4);
  }

  .upload-inline-panel-intestazione {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--spazio-4);
  }

  .upload-inline-panel-titolo {
    font-size: var(--font-dimensione-base);
    font-weight: var(--font-peso-semibold);
    color: var(--colore-testo-primario);
  }

  .btn-piccolo {
    padding: var(--spazio-2) var(--spazio-4);
    font-size: var(--font-dimensione-xs);
  }

  /* Guida al formato */
  .editor-guida {
    padding: var(--spazio-4) var(--spazio-6);
    background-color: var(--colore-superficie-elevata);
    border-radius: var(--raggio-md);
    border: 1px solid var(--colore-bordo-sottile);
  }

  .editor-guida-titolo {
    font-size: var(--font-dimensione-sm);
    font-weight: var(--font-peso-semibold);
    color: var(--colore-testo-secondario);
    text-transform: uppercase;
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
    margin-bottom: var(--spazio-3);
  }

  .editor-guida-lista {
    list-style: disc;
    padding-left: var(--spazio-6);
    display: flex;
    flex-direction: column;
    gap: var(--spazio-2);
  }

  .editor-guida-lista li {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-testo-secondario);
    line-height: var(--altezza-riga-normale);
  }

  .editor-guida-lista code {
    font-family: monospace;
    font-size: var(--font-dimensione-xs);
    background-color: var(--colore-bordo);
    padding: 0.1em 0.4em;
    border-radius: var(--raggio-sm);
    color: var(--colore-accento);
  }

  .form-azioni {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }
</style>
