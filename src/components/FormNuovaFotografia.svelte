<script lang="ts">
  /*
    Form per la pubblicazione di una nuova fotografia.
    Il componente UploadImmagine carica l'immagine su R2 prima del submit.
    I dati di acquisizione vengono serializzati in JSON.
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

  // ---- Stato form base ----
  let titolo = $state("");
  let didascalia = $state("");
  let idGruppo = $state<string>(
    idGruppoAccount ? String(idGruppoAccount) : ""
  );
  let chiaveR2 = $state<string | null>(null);

  // ---- Stato dati acquisizione ----
  let strumento = $state("");
  let dataRipresa = $state("");
  let luogoRipresa = $state("");
  let focale = $state("");
  let tempoEsposizione = $state("");
  let iso = $state("");
  let numeroScatti = $state("");
  let sensore = $state("");
  let filtri = $state("");
  let elaborazione = $state("");

  // ---- Stato UI ----
  let caricamento = $state(false);
  let inviato = $state(false);
  let erroreGlobale = $state("");
  let erroriCampi = $state<Record<string, string>>({});
  let mostraDatiAcquisizione = $state(false);

  function gestisciSuccessUpload(chiave: string): void {
    chiaveR2 = chiave;
    erroriCampi = { ...erroriCampi, foto: "" };
  }

  function gestisciErroreUpload(messaggio: string): void {
    erroriCampi = { ...erroriCampi, foto: messaggio };
  }

  function validaForm(): boolean {
    const nuoviErrori: Record<string, string> = {};

    if (!titolo.trim()) nuoviErrori["titolo"] = "Il titolo è obbligatorio";
    if (!chiaveR2) nuoviErrori["foto"] = "La fotografia è obbligatoria";
    if (!idGruppo && gruppiDisponibili.length > 0) {
      nuoviErrori["id_gruppo"] = "Seleziona un gruppo";
    }

    erroriCampi = nuoviErrori;
    return Object.keys(nuoviErrori).length === 0;
  }

  function costruisciDatiAcquisizione(): string | null {
    const dati: Record<string, unknown> = {};

    if (strumento.trim()) dati["strumento"] = strumento.trim();
    if (dataRipresa) dati["data_ripresa"] = dataRipresa;
    if (luogoRipresa.trim()) dati["luogo_ripresa"] = luogoRipresa.trim();
    if (focale.trim()) dati["focale"] = focale.trim();
    if (tempoEsposizione.trim()) dati["tempo_esposizione"] = tempoEsposizione.trim();
    if (iso.trim()) dati["iso"] = iso.trim();
    if (sensore.trim()) dati["sensore"] = sensore.trim();
    if (filtri.trim()) dati["filtri"] = filtri.trim();
    if (elaborazione.trim()) dati["elaborazione"] = elaborazione.trim();

    if (numeroScatti.trim()) {
      const n = parseInt(numeroScatti, 10);
      if (!isNaN(n) && n > 0) dati["numero_scatti"] = n;
    }

    return Object.keys(dati).length > 0 ? JSON.stringify(dati) : null;
  }

  async function gestisciSubmit(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (caricamento) return;

    erroreGlobale = "";

    if (!validaForm()) return;

    caricamento = true;

    const datiAcquisizione = costruisciDatiAcquisizione();

    const payload: Record<string, unknown> = {
      titolo: titolo.trim(),
      chiave_r2: chiaveR2,
    };

    if (didascalia.trim()) payload["didascalia"] = didascalia.trim();
    if (idGruppo) payload["id_gruppo"] = parseInt(idGruppo, 10);
    if (datiAcquisizione) payload["dati_acquisizione_json"] = datiAcquisizione;

    try {
      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/fotografie`, {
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
</script>

{#if inviato}
  <div class="notifica notifica-successo" role="status">
    <p>
      Fotografia pubblicata con successo. Sarà visibile in galleria
      dopo l'approvazione.
    </p>
    <a
      href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/galleria`}
      class="btn btn-spettro"
      style="margin-top: var(--spazio-4);"
    >
      Torna alla galleria
    </a>
  </div>
{:else}
  <form class="form-fotografia" onsubmit={gestisciSubmit} novalidate>

    <!-- Upload immagine -->
    <div class="campo-form">
      <p class="etichetta etichetta-richiesta">Fotografia</p>
      <UploadImmagine
        categoria="fotografia"
        etichetta="Carica fotografia astronomica"
        opzionale={false}
        onSuccess={gestisciSuccessUpload}
        onError={gestisciErroreUpload}
      />
      {#if erroriCampi['foto']}
        <p class="messaggio-errore" role="alert">{erroriCampi['foto']}</p>
      {/if}
    </div>

    <!-- Titolo -->
    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="foto-titolo">
        Titolo
      </label>
      <input
        id="foto-titolo"
        type="text"
        class="input {erroriCampi['titolo'] ? 'input-errore' : ''}"
        bind:value={titolo}
        disabled={caricamento}
        placeholder="es. Nebulosa del Granchio, luglio 2026"
      />
      {#if erroriCampi['titolo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['titolo']}</p>
      {/if}
    </div>

    <!-- Didascalia -->
    <div class="campo-form">
      <label class="etichetta" for="foto-didascalia">
        Didascalia
      </label>
      <textarea
        id="foto-didascalia"
        class="textarea"
        bind:value={didascalia}
        disabled={caricamento}
        placeholder="Breve descrizione della fotografia..."
        rows={3}
      ></textarea>
    </div>

    <!-- Gruppo -->
    {#if gruppiDisponibili.length > 0}
      <div class="campo-form">
        <label
          class="etichetta {gruppiDisponibili.length > 0 ? 'etichetta-richiesta' : ''}"
          for="foto-gruppo"
        >
          Gruppo
        </label>
        <select
          id="foto-gruppo"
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

    <!-- Toggle dati acquisizione -->
    <div class="dati-acquisizione-toggle">
      <button
        type="button"
        class="btn btn-spettro"
        onclick={() => { mostraDatiAcquisizione = !mostraDatiAcquisizione; }}
      >
        {mostraDatiAcquisizione ? "Nascondi" : "Aggiungi"} dati di acquisizione
      </button>
      <p class="campo-nota">
        Strumentazione, parametri tecnici e luogo di ripresa (tutti opzionali).
      </p>
    </div>

    {#if mostraDatiAcquisizione}
      <div class="dati-acquisizione-sezione">
        <h3 class="dati-acquisizione-titolo">Dati di acquisizione</h3>

        <div class="campo-form">
          <label class="etichetta" for="foto-strumento">
            Strumento
          </label>
          <input
            id="foto-strumento"
            type="text"
            class="input"
            bind:value={strumento}
            disabled={caricamento}
            placeholder="es. Rifrattore 80mm f/6, Celestron C8"
          />
        </div>

        <div class="form-riga-doppia">
          <div class="campo-form">
            <label class="etichetta" for="foto-data-ripresa">
              Data di ripresa
            </label>
            <input
              id="foto-data-ripresa"
              type="date"
              class="input"
              bind:value={dataRipresa}
              disabled={caricamento}
            />
          </div>

          <div class="campo-form">
            <label class="etichetta" for="foto-luogo-ripresa">
              Luogo di ripresa
            </label>
            <input
              id="foto-luogo-ripresa"
              type="text"
              class="input"
              bind:value={luogoRipresa}
              disabled={caricamento}
              placeholder="es. Campo Imperatore, AQ"
            />
          </div>
        </div>

        <div class="form-riga-tripla">
          <div class="campo-form">
            <label class="etichetta" for="foto-focale">
              Focale
            </label>
            <input
              id="foto-focale"
              type="text"
              class="input"
              bind:value={focale}
              disabled={caricamento}
              placeholder="es. 480mm"
            />
          </div>

          <div class="campo-form">
            <label class="etichetta" for="foto-esposizione">
              Esposizione
            </label>
            <input
              id="foto-esposizione"
              type="text"
              class="input"
              bind:value={tempoEsposizione}
              disabled={caricamento}
              placeholder="es. 300s x 30"
            />
          </div>

          <div class="campo-form">
            <label class="etichetta" for="foto-iso">
              ISO
            </label>
            <input
              id="foto-iso"
              type="text"
              class="input"
              bind:value={iso}
              disabled={caricamento}
              placeholder="es. 3200"
            />
          </div>
        </div>

        <div class="campo-form">
          <label class="etichetta" for="foto-scatti">
            Numero di scatti
          </label>
          <input
            id="foto-scatti"
            type="number"
            class="input"
            bind:value={numeroScatti}
            disabled={caricamento}
            min="1"
            placeholder="es. 30"
          />
        </div>

        <div class="form-riga-doppia">
          <div class="campo-form">
            <label class="etichetta" for="foto-sensore">
              Sensore
            </label>
            <input
              id="foto-sensore"
              type="text"
              class="input"
              bind:value={sensore}
              disabled={caricamento}
              placeholder="es. CMOS dedicato, Reflex full frame"
            />
          </div>

          <div class="campo-form">
            <label class="etichetta" for="foto-filtri">
              Filtri
            </label>
            <input
              id="foto-filtri"
              type="text"
              class="input"
              bind:value={filtri}
              disabled={caricamento}
              placeholder="es. L-Pro, Nessuno"
            />
          </div>
        </div>

        <div class="campo-form">
          <label class="etichetta" for="foto-elaborazione">
            Elaborazione
          </label>
          <input
            id="foto-elaborazione"
            type="text"
            class="input"
            bind:value={elaborazione}
            disabled={caricamento}
            placeholder="es. PixInsight, Lightroom, DSS"
          />
        </div>
      </div>
    {/if}

    {#if erroreGlobale}
      <div class="notifica notifica-errore" role="alert" aria-live="assertive">
        {erroreGlobale}
      </div>
    {/if}

    <div class="form-azioni">
      <button
        type="submit"
        class="btn btn-primario"
        disabled={caricamento || !chiaveR2}
        aria-busy={caricamento}
      >
        {caricamento ? "Pubblicazione in corso..." : "Pubblica fotografia"}
      </button>
      <a href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/galleria`} class="btn btn-spettro">Annulla</a>
    </div>

  </form>
{/if}

<style>
  .form-fotografia {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  .form-riga-doppia {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--spazio-4);
  }

  .form-riga-tripla {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: var(--spazio-4);
  }

  @media (max-width: 48rem) {
    .form-riga-doppia,
    .form-riga-tripla {
      grid-template-columns: 1fr;
    }
  }

  .dati-acquisizione-toggle {
    display: flex;
    align-items: center;
    gap: var(--spazio-4);
    flex-wrap: wrap;
  }

  .campo-nota {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
  }

  .dati-acquisizione-sezione {
    padding: var(--spazio-6);
    background-color: var(--colore-superficie-elevata);
    border: 1px solid var(--colore-bordo);
    border-radius: var(--raggio-lg);
    display: flex;
    flex-direction: column;
    gap: var(--spazio-4);
  }

  .dati-acquisizione-titolo {
    font-size: var(--font-dimensione-base);
    font-weight: var(--font-peso-semibold);
    color: var(--colore-testo-secondario);
    text-transform: uppercase;
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
    margin-bottom: var(--spazio-2);
  }

  .form-azioni {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }
</style>
