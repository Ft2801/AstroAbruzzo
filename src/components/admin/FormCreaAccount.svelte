<script lang="ts">
  /*
    Form per la creazione di un nuovo account.
    Usato nella pagina /admin/account/nuovo.
    I dati del form vengono inviati all'endpoint POST /api/admin/account.
  */

  import type { RuoloAccount } from "@/types";

  interface GruppoOpzione {
    id: number;
    nome: string;
  }

  interface Props {
    gruppiDisponibili: GruppoOpzione[];
  }

  let { gruppiDisponibili }: Props = $props();

  // ---- Stato ----
  let nome = $state("");
  let cognome = $state("");
  let email = $state("");
  let ruolo = $state<RuoloAccount>("referente_principale");
  let idGruppo = $state<string>("");

  let caricamento = $state(false);
  let successo = $state(false);
  let erroreGlobale = $state("");
  let erroriCampi = $state<Record<string, string>>({});

  // Il gruppo è richiesto per ruoli non super_admin.
  const richiedeGruppo = $derived(
    ruolo === "referente_principale" || ruolo === "moderatore_gruppo"
  );

  // Un super_admin non può avere un gruppo associato: la select gruppo
  // viene disabilitata quando il ruolo selezionato è super_admin.
  const gruppoDisabilitato = $derived(ruolo === "super_admin" || caricamento);

  const RUOLI: { valore: RuoloAccount; etichetta: string }[] = [
    { valore: "super_admin", etichetta: "Super amministratore" },
    { valore: "referente_principale", etichetta: "Referente principale" },
    { valore: "moderatore_gruppo", etichetta: "Moderatore gruppo" },
  ];

  function validaForm(): boolean {
    const nuoviErrori: Record<string, string> = {};

    if (!nome.trim()) nuoviErrori["nome"] = "Il nome è obbligatorio";
    if (!cognome.trim()) nuoviErrori["cognome"] = "Il cognome è obbligatorio";

    if (!email.trim()) {
      nuoviErrori["email"] = "L'email è obbligatoria";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nuoviErrori["email"] = "Formato email non valido";
    }

    if (richiedeGruppo && !idGruppo) {
      nuoviErrori["id_gruppo"] = "Seleziona un gruppo per questo ruolo";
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
      nome: nome.trim(),
      cognome: cognome.trim(),
      email: email.trim().toLowerCase(),
      ruolo,
    };

    // Per i super_admin, id_gruppo non viene mai inviato (il server
    // rifiuta la combinazione super_admin + id_gruppo con GRUPPO_NON_COMPATIBILE).
    if (ruolo !== "super_admin" && idGruppo) {
      payload["id_gruppo"] = parseInt(idGruppo, 10);
    }

    try {
      const base = import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL;
      const risposta = await fetch(`${base}/api/admin/account`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const dati = await risposta.json() as {
        errore?: string;
        errori_campi?: Record<string, string>;
      };

      if (risposta.ok) {
        successo = true;
        return;
      }

      if (dati.errori_campi) {
        erroriCampi = dati.errori_campi;
      }
      erroreGlobale = dati.errore ?? "Errore durante la creazione. Riprova.";
    } catch {
      erroreGlobale = "Errore di rete. Verifica la connessione e riprova.";
    } finally {
      caricamento = false;
    }
  }
</script>

{#if successo}
  <div class="notifica notifica-successo" role="status">
    <p>
      Account creato con successo. Le credenziali di accesso sono state
      inviate via email all'indirizzo fornito.
    </p>
    <button
      class="btn btn-spettro"
      onclick={() => {
        successo = false;
        nome = "";
        cognome = "";
        email = "";
        ruolo = "referente_principale";
        idGruppo = "";
        erroriCampi = {};
      }}
      style="margin-top: var(--spazio-4);"
    >
      Crea un altro account
    </button>
  </div>
{:else}
  <form class="form-account" onsubmit={gestisciSubmit} novalidate>

    <div class="form-riga-doppia">
      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="account-nome">
          Nome
        </label>
        <input
          id="account-nome"
          type="text"
          class="input {erroriCampi['nome'] ? 'input-errore' : ''}"
          bind:value={nome}
          disabled={caricamento}
          autocomplete="given-name"
        />
        {#if erroriCampi['nome']}
          <p class="messaggio-errore" role="alert">{erroriCampi['nome']}</p>
        {/if}
      </div>

      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="account-cognome">
          Cognome
        </label>
        <input
          id="account-cognome"
          type="text"
          class="input {erroriCampi['cognome'] ? 'input-errore' : ''}"
          bind:value={cognome}
          disabled={caricamento}
          autocomplete="family-name"
        />
        {#if erroriCampi['cognome']}
          <p class="messaggio-errore" role="alert">{erroriCampi['cognome']}</p>
        {/if}
      </div>
    </div>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="account-email">
        Email
      </label>
      <input
        id="account-email"
        type="email"
        class="input {erroriCampi['email'] ? 'input-errore' : ''}"
        bind:value={email}
        disabled={caricamento}
        autocomplete="email"
        placeholder="utente@esempio.it"
      />
      {#if erroriCampi['email']}
        <p class="messaggio-errore" role="alert">{erroriCampi['email']}</p>
      {/if}
    </div>

    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="account-ruolo">
        Ruolo
      </label>
      <select
        id="account-ruolo"
        class="select"
        bind:value={ruolo}
        disabled={caricamento}
      >
        {#each RUOLI as opzione}
          <option value={opzione.valore}>{opzione.etichetta}</option>
        {/each}
      </select>
    </div>

    <div class="campo-form">
      <label
        class="etichetta {richiedeGruppo ? 'etichetta-richiesta' : ''}"
        for="account-gruppo"
      >
        Gruppo di appartenenza
        {#if !richiedeGruppo}
          <span class="etichetta-nota">(opzionale per super amministratore)</span>
        {/if}
      </label>
      <select
        id="account-gruppo"
        class="select {erroriCampi['id_gruppo'] ? 'select-errore' : ''}"
        bind:value={idGruppo}
        disabled={gruppoDisabilitato}
      >
        <option value="">Nessun gruppo</option>
        {#each gruppiDisponibili as gruppo}
          <option value={String(gruppo.id)}>{gruppo.nome}</option>
        {/each}
      </select>
      {#if erroriCampi['id_gruppo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['id_gruppo']}</p>
      {/if}
      <p class="campo-nota">
        La password iniziale viene generata automaticamente e inviata
        via email all'utente.
      </p>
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
        {caricamento ? "Creazione in corso..." : "Crea account"}
      </button>
      <a href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/admin/account`} class="btn btn-spettro">Annulla</a>
    </div>

  </form>
{/if}

<style>
  .form-account {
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

  .campo-nota {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
    margin-top: var(--spazio-2);
  }

  .form-azioni {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }
</style>
