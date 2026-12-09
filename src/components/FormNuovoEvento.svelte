<script lang="ts">
  /*
    Form per la proposta di un nuovo evento.
    I dati vengono inviati all'endpoint POST /api/eventi.
    I gruppi disponibili vengono passati come props pre-caricati server-side.
  */

  import type { CategoriaEvento } from "@/types";
  import { normalizzaBaseUrl } from "@/lib/base-url";

  interface GruppoOpzione {
    id: number;
    nome: string;
  }

  interface Props {
    gruppiDisponibili: GruppoOpzione[];
    isSuperAdmin: boolean;
    idGruppoAccount: number | null;
  }

  let {
    gruppiDisponibili,
    isSuperAdmin,
    idGruppoAccount,
  }: Props = $props();

  // ---- Stato ----
  let titolo = $state("");
  let descrizione = $state("");
  let dataInizio = $state("");
  let oraInizio = $state("");
  let dataFine = $state("");
  let oraFine = $state("");
  let luogo = $state("");
  let categoria = $state<CategoriaEvento>("osservazione");
  let idGruppo = $state<string>(
    idGruppoAccount ? String(idGruppoAccount) : ""
  );

  let caricamento = $state(false);
  let inviato = $state(false);
  let erroreGlobale = $state("");
  let erroriCampi = $state<Record<string, string>>({});

  const CATEGORIE: { valore: CategoriaEvento; etichetta: string }[] = [
    { valore: "osservazione", etichetta: "Osservazione astronomica" },
    { valore: "conferenza", etichetta: "Conferenza" },
    { valore: "corso", etichetta: "Corso" },
    { valore: "altro", etichetta: "Altro" },
  ];

  function validaForm(): boolean {
    const nuoviErrori: Record<string, string> = {};

    if (!titolo.trim()) nuoviErrori["titolo"] = "Il titolo è obbligatorio";
    if (!descrizione.trim()) nuoviErrori["descrizione"] = "La descrizione è obbligatoria";
    if (!dataInizio) nuoviErrori["data_inizio"] = "La data di inizio è obbligatoria";
    if (!oraInizio) nuoviErrori["ora_inizio"] = "L'ora di inizio è obbligatoria";
    if (!luogo.trim()) nuoviErrori["luogo"] = "Il luogo è obbligatorio";

    // Validazione data fine: se specificata, deve essere > data inizio.
    // Costruiamo le Date a partire dai componenti locali (anno, mese, giorno,
    // ora) per confrontare correttamente i valori inseriti dall'utente senza
    // scostamenti di fuso orario. Se l'ora di fine non è impostata, si
    // interpreta come 23:59 dello stesso giorno per evitare falsi negativi
    // quando l'utente indica solo la data di fine.
    if (dataFine && dataInizio) {
      const [annoI, meseI, giornoI] = dataInizio.split("-").map(Number);
      const [oreI, minutiI] = (oraInizio || "00:00").split(":").map(Number);
      const dtInizio = new Date(annoI, (meseI ?? 1) - 1, giornoI ?? 1, oreI ?? 0, minutiI ?? 0);
      const [annoF, meseF, giornoF] = dataFine.split("-").map(Number);
      const oreF = oraFine ? Number(oraFine.split(":")[0]) : 23;
      const minutiF = oraFine ? Number(oraFine.split(":")[1]) : 59;
      const dtFine = new Date(annoF ?? 1, (meseF ?? 1) - 1, giornoF ?? 1, oreF, minutiF);
      if (dtFine <= dtInizio) {
        nuoviErrori["data_fine"] = "La data di fine deve essere successiva alla data di inizio";
      }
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

    // Costruzione dei timestamp in formato ISO 8601 con suffisso Z.
    // I componenti immessi (anno, mese, giorno, ora, minuto) rappresentano
    // l'ora locale percepita dall'utente: la Date costruita dai componenti
    // locali viene serializzata in formato ISO 8601 standard (con suffisso
    // Z che indica UTC). Il trigger SQL di confronto tra data_inizio e
    // data_fine opera sul confronto lessicografico delle stringhe, che
    // rimane corretto fintanto che entrambe le date sono nello stesso
    // formato ISO 8601 con Z.
    const [annoI, meseI, giornoI] = dataInizio.split("-").map(Number);
    const [oreI, minutiI] = oraInizio.split(":").map(Number);
    const dataInizioIso = new Date(
      annoI ?? 1970,
      (meseI ?? 1) - 1,
      giornoI ?? 1,
      oreI ?? 0,
      minutiI ?? 0
    ).toISOString();

    let dataFineIso: string | null = null;
    if (dataFine) {
      const [annoF, meseF, giornoF] = dataFine.split("-").map(Number);
      const oreF = oraFine ? Number(oraFine.split(":")[0]) : 23;
      const minutiF = oraFine ? Number(oraFine.split(":")[1]) : 59;
      dataFineIso = new Date(
        annoF ?? 1970,
        (meseF ?? 1) - 1,
        giornoF ?? 1,
        oreF,
        minutiF
      ).toISOString();
    }

    const payload: Record<string, unknown> = {
      titolo: titolo.trim(),
      descrizione: descrizione.trim(),
      data_inizio: dataInizioIso,
      luogo: luogo.trim(),
      categoria,
    };

    if (dataFineIso) payload["data_fine"] = dataFineIso;
    if (idGruppo) payload["id_gruppo_organizzatore"] = parseInt(idGruppo, 10);

    try {
      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/eventi`, {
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
      Evento proposto con successo. Riceverai una notifica quando verrà
      esaminato dall'amministratore.
    </p>
    <a
      href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/calendario`}
      class="btn btn-spettro"
      style="margin-top: var(--spazio-4);"
    >
      Torna al calendario
    </a>
  </div>
{:else}
  <form class="form-evento" onsubmit={gestisciSubmit} novalidate>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="evento-titolo">
        Titolo
      </label>
      <input
        id="evento-titolo"
        type="text"
        class="input {erroriCampi['titolo'] ? 'input-errore' : ''}"
        bind:value={titolo}
        disabled={caricamento}
        placeholder="es. Osservazione della Luna piena"
      />
      {#if erroriCampi['titolo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['titolo']}</p>
      {/if}
    </div>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="evento-categoria">
        Categoria
      </label>
      <select
        id="evento-categoria"
        class="select"
        bind:value={categoria}
        disabled={caricamento}
      >
        {#each CATEGORIE as cat}
          <option value={cat.valore}>{cat.etichetta}</option>
        {/each}
      </select>
    </div>

    <div class="form-riga-doppia">
      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="evento-data-inizio">
          Data inizio
        </label>
        <input
          id="evento-data-inizio"
          type="date"
          class="input {erroriCampi['data_inizio'] ? 'input-errore' : ''}"
          bind:value={dataInizio}
          disabled={caricamento}
        />
        {#if erroriCampi['data_inizio']}
          <p class="messaggio-errore" role="alert">{erroriCampi['data_inizio']}</p>
        {/if}
      </div>

      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="evento-ora-inizio">
          Ora inizio
        </label>
        <input
          id="evento-ora-inizio"
          type="time"
          class="input {erroriCampi['ora_inizio'] ? 'input-errore' : ''}"
          bind:value={oraInizio}
          disabled={caricamento}
        />
        {#if erroriCampi['ora_inizio']}
          <p class="messaggio-errore" role="alert">{erroriCampi['ora_inizio']}</p>
        {/if}
      </div>
    </div>

    <div class="form-riga-doppia">
      <div class="campo-form">
        <label class="etichetta" for="evento-data-fine">
          Data fine
        </label>
        <input
          id="evento-data-fine"
          type="date"
          class="input {erroriCampi['data_fine'] ? 'input-errore' : ''}"
          bind:value={dataFine}
          disabled={caricamento}
        />
        {#if erroriCampi['data_fine']}
          <p class="messaggio-errore" role="alert">{erroriCampi['data_fine']}</p>
        {/if}
      </div>

      <div class="campo-form">
        <label class="etichetta" for="evento-ora-fine">
          Ora fine
        </label>
        <input
          id="evento-ora-fine"
          type="time"
          class="input"
          bind:value={oraFine}
          disabled={caricamento}
        />
      </div>
    </div>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="evento-luogo">
        Luogo
      </label>
      <input
        id="evento-luogo"
        type="text"
        class="input {erroriCampi['luogo'] ? 'input-errore' : ''}"
        bind:value={luogo}
        disabled={caricamento}
        placeholder="es. Osservatorio di Campo Imperatore, L'Aquila"
      />
      {#if erroriCampi['luogo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['luogo']}</p>
      {/if}
    </div>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="evento-descrizione">
        Descrizione
      </label>
      <textarea
        id="evento-descrizione"
        class="textarea {erroriCampi['descrizione'] ? 'textarea-errore' : ''}"
        bind:value={descrizione}
        disabled={caricamento}
        placeholder="Descrivi l'evento, cosa è previsto, come partecipare..."
        rows={6}
      ></textarea>
      {#if erroriCampi['descrizione']}
        <p class="messaggio-errore" role="alert">{erroriCampi['descrizione']}</p>
      {/if}
    </div>

    <!-- Gruppo: il super_admin vede tutti, gli altri solo il proprio -->
    {#if gruppiDisponibili.length > 0}
      <div class="campo-form">
        <label
          class="etichetta"
          for="evento-gruppo"
        >
          Gruppo organizzatore
          {#if !isSuperAdmin}
            <span class="etichetta-nota">(preimpostato al tuo gruppo)</span>
          {/if}
        </label>
        <select
          id="evento-gruppo"
          class="select"
          bind:value={idGruppo}
          disabled={caricamento || (!isSuperAdmin && idGruppoAccount !== null)}
        >
          {#if isSuperAdmin}
            <option value="">Nessun gruppo (evento nazionale)</option>
          {/if}
          {#each gruppiDisponibili as gruppo}
            <option value={String(gruppo.id)}>{gruppo.nome}</option>
          {/each}
        </select>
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
        disabled={caricamento}
        aria-busy={caricamento}
      >
        {caricamento ? "Invio in corso..." : "Proponi evento"}
      </button>
      <a href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/calendario`} class="btn btn-spettro">Annulla</a>
    </div>

  </form>
{/if}

<style>
  .form-evento {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  .form-riga-doppia {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--spazio-4);
  }

  @media (max-width: 36rem) {
    .form-riga-doppia {
      grid-template-columns: 1fr;
    }
  }

  .etichetta-nota {
    font-weight: var(--font-peso-normale);
    text-transform: none;
    letter-spacing: normal;
    color: var(--colore-testo-disabilitato);
    font-size: var(--font-dimensione-xs);
    margin-left: var(--spazio-1);
  }

  .form-azioni {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }
</style>
