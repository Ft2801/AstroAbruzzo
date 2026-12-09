<script lang="ts">
  /*
    Form per la modifica di un account esistente.
    Usato nella pagina /admin/account/[id].
    Permette di modificare: ruolo, id_gruppo, stato.
    Non permette di modificare email o password.
  */

  import type { RuoloAccount, StatoAccount, AccountPubblico } from "@/types";

  interface GruppoOpzione {
    id: number;
    nome: string;
  }

  interface Props {
    account: AccountPubblico;
    gruppiDisponibili: GruppoOpzione[];
  }

  let { account, gruppiDisponibili }: Props = $props();

  // Stato inizializzato dai dati dell'account
  let ruolo = $state<RuoloAccount>(account.ruolo);
  let idGruppo = $state<string>(account.id_gruppo ? String(account.id_gruppo) : "");
  let stato = $state<StatoAccount>(account.stato);

  let caricamento = $state(false);
  let messaggioSuccesso = $state("");
  let erroreGlobale = $state("");

  // Un super_admin non può avere un gruppo associato: la select gruppo
  // viene disabilitata quando il ruolo selezionato è super_admin.
  const gruppoDisabilitato = $derived(ruolo === "super_admin" || caricamento);

  const RUOLI: { valore: RuoloAccount; etichetta: string }[] = [
    { valore: "super_admin", etichetta: "Super amministratore" },
    { valore: "referente_principale", etichetta: "Referente principale" },
    { valore: "moderatore_gruppo", etichetta: "Moderatore gruppo" },
  ];

  const STATI: { valore: StatoAccount; etichetta: string }[] = [
    { valore: "attivo", etichetta: "Attivo" },
    { valore: "disattivato", etichetta: "Disattivato" },
  ];

  async function gestisciSubmit(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (caricamento) return;

    erroreGlobale = "";
    messaggioSuccesso = "";

    // Conferma per la disattivazione
    if (stato === "disattivato" && account.stato === "attivo") {
      const confermato = window.confirm(
        "Stai per disattivare questo account. L'utente non potrà più accedere. Continuare?"
      );
      if (!confermato) return;
    }

    // Costruisce il payload includendo SOLO i campi effettivamente cambiati
    // rispetto allo stato iniziale dell'account. Questo evita:
    //   - UPDATE inutili che aggiornano solo `aggiornato_il` senza cambiare valori
    //   - inserimento di log di moderazione errati (es. "account riattivato"
    //     quando lo stato non è cambiato)
    //   - email fuorvianti all'utente per modifiche inesistenti
    // Il server tratta l'assenza di un campo come "non modificato".
    const payload: Record<string, unknown> = {};

    if (ruolo !== account.ruolo) {
      payload["ruolo"] = ruolo;
    }

    if (stato !== account.stato) {
      payload["stato"] = stato;
    }

    // Per id_gruppo occorre cautela: il server distingue tra "campo assente"
    // (non modificare) e "campo null" (rimuovi il gruppo). Costruiamo il
    // valore atteso dal ruolo corrente (super_admin -> null) e lo confrontiamo
    // con il valore originale dell'account.
    const idGruppoIniziale = account.id_gruppo;
    const idGruppoAttuale = ruolo === "super_admin"
      ? null
      : (idGruppo ? parseInt(idGruppo, 10) : null);

    // Se il ruolo è cambiato verso super_admin, forziamo id_gruppo = null
    // perché il server lo richiede (GRUPPO_NON_COMPATIBILE altrimenti).
    // In questo caso includiamo sempre il campo anche se coincide con
    // l'iniziale perché la transizione di ruolo va completata.
    if (ruolo === "super_admin" && account.ruolo !== "super_admin") {
      payload["id_gruppo"] = null;
    } else if (idGruppoAttuale !== idGruppoIniziale) {
      payload["id_gruppo"] = idGruppoAttuale;
    }

    // Se nessun campo è cambiato, mostra un messaggio e non inviare la
    // richiesta: evita UPDATE inutili e mail all'utente.
    if (Object.keys(payload).length === 0) {
      messaggioSuccesso = "Nessuna modifica da salvare.";
      return;
    }

    caricamento = true;

    try {
      const base = import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL;
      const risposta = await fetch(`${base}/api/admin/account/${account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const dati = await risposta.json() as { errore?: string };

      if (risposta.ok) {
        messaggioSuccesso = "Account aggiornato con successo.";
      } else {
        erroreGlobale = dati.errore ?? "Errore durante l'aggiornamento. Riprova.";
      }
    } catch {
      erroreGlobale = "Errore di rete. Verifica la connessione e riprova.";
    } finally {
      caricamento = false;
    }
  }
</script>

<form class="form-modifica" onsubmit={gestisciSubmit} novalidate>

  <!-- Info account (sola lettura) -->
  <div class="account-info-readonly">
    <dl class="account-dati">
      <div class="account-dato">
        <dt>Nome</dt>
        <dd>{account.nome} {account.cognome}</dd>
      </div>
      <div class="account-dato">
        <dt>Email</dt>
        <dd>{account.email}</dd>
      </div>
      <div class="account-dato">
        <dt>Membro dal</dt>
        <dd>{new Date(account.creato_il).toLocaleDateString("it-IT")}</dd>
      </div>
    </dl>
    <p class="campo-nota">
      Email e password non sono modificabili da questa pagina.
    </p>
  </div>

  <div class="campo-form">
    <label class="etichetta etichetta-richiesta" for="modifica-ruolo">
      Ruolo
    </label>
    <select
      id="modifica-ruolo"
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
    <label class="etichetta" for="modifica-gruppo">
      Gruppo di appartenenza
      {#if ruolo === "super_admin"}
        <span class="campo-nota-inline">(non richiesto per super amministratore)</span>
      {/if}
    </label>
    <select
      id="modifica-gruppo"
      class="select"
      bind:value={idGruppo}
      disabled={gruppoDisabilitato}
    >
      <option value="">Nessun gruppo</option>
      {#each gruppiDisponibili as gruppo}
        <option value={String(gruppo.id)}>{gruppo.nome}</option>
      {/each}
    </select>
  </div>

  <div class="campo-form">
    <label class="etichetta etichetta-richiesta" for="modifica-stato">
      Stato account
    </label>
    <select
      id="modifica-stato"
      class="select"
      bind:value={stato}
      disabled={caricamento}
    >
      {#each STATI as opzione}
        <option value={opzione.valore}>{opzione.etichetta}</option>
      {/each}
    </select>
    {#if stato === "disattivato"}
      <p class="campo-avviso">
        Un account disattivato non può effettuare il login.
        Le sessioni attive vengono terminate immediatamente.
      </p>
    {/if}
  </div>

  {#if messaggioSuccesso}
    <div class="notifica notifica-successo" role="status" aria-live="polite">
      {messaggioSuccesso}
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
      {caricamento ? "Salvataggio..." : "Salva modifiche"}
    </button>
    <a href={`${import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL}/admin/account`} class="btn btn-spettro">Torna alla lista</a>
  </div>

</form>

<style>
  .form-modifica {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  .account-info-readonly {
    padding: var(--spazio-6);
    background-color: var(--colore-superficie-elevata);
    border-radius: var(--raggio-md);
    border: 1px solid var(--colore-bordo);
  }

  .account-dati {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: var(--spazio-4);
    margin-bottom: var(--spazio-4);
  }

  .account-dato {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-1);
  }

  .account-dato dt {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
    text-transform: uppercase;
    letter-spacing: var(--spaziatura-lettere-maiuscolo);
  }

  .account-dato dd {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-testo-primario);
    font-weight: var(--font-peso-medio);
  }

  .campo-nota {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
  }

  .campo-nota-inline {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-disabilitato);
    font-weight: var(--font-peso-normale);
    margin-left: var(--spazio-2);
  }

  .campo-avviso {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-avviso);
    margin-top: var(--spazio-2);
    padding: var(--spazio-3) var(--spazio-4);
    background-color: rgba(212, 148, 58, 0.08);
    border: 1px solid rgba(212, 148, 58, 0.3);
    border-radius: var(--raggio-md);
  }

  .form-azioni {
    display: flex;
    gap: var(--spazio-3);
    flex-wrap: wrap;
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }
</style>
