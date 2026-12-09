<script lang="ts">
  /*
    Form di iscrizione per un nuovo gruppo.
    
    Flusso:
    1. L'utente compila il form
    2. Il logo (opzionale) viene caricato su R2 tramite UploadImmagine
       prima del submit - la chiave R2 viene salvata nello stato locale
    3. Il widget Turnstile viene completato dall'utente
    4. Al submit, i dati vengono inviati all'endpoint POST /api/gruppi/iscriviti
    5. In caso di successo, viene mostrato un messaggio di conferma
    
    Il form non usa FormData nativo perché il logo è già stato caricato
    su R2 separatamente: il submit invia JSON con la chiave R2 del logo.
  */

  import UploadImmagine from "./UploadImmagine.svelte";
  import type { TipoGruppo } from "@/types";
  import { normalizzaBaseUrl } from "@/lib/base-url";

  // ---- Props ----
  interface Props {
    turnstileSiteKey: string;
    isDemo: boolean;
  }

  let { turnstileSiteKey, isDemo }: Props = $props();

  // ---- Stato form ----
  let nome = $state("");
  let tipo = $state<TipoGruppo>("associazione");
  let annoFondazione = $state("");
  let comune = $state("");
  let provincia = $state("");
  let indirizzo = $state("");
  let sitoWeb = $state("");
  let email = $state("");
  let telefono = $state("");
  let descrizione = $state("");
  let logoChiaveR2 = $state<string | null>(null);

  // ---- Social (opzionali, costruiti come JSON lato client) ----
  let socialFacebook = $state("");
  let socialInstagram = $state("");
  let socialTwitter = $state("");
  let socialYoutube = $state("");

  // ---- Stato UI ----
  let caricamento = $state(false);
  let inviato = $state(false);
  let erroreGlobale = $state("");
  let erroriCampi = $state<Record<string, string>>({});

  // ---- Turnstile ----
  // Il token viene letto dal widget Turnstile al momento del submit
  let tokenTurnstile = $state("");

  // Riferimento al div che contiene il widget Turnstile
  let contenitoreTurnstile = $state<HTMLDivElement | null>(null);

  // ID del widget Turnstile renderizzato, per poterne fare il cleanup
  // quando il componente viene distrutto (es. navigazione).
  let widgetIdTurnstile: string | null = null;

  // Inizializza il widget Turnstile quando il div è montato.
  // Il $effect ritorna una funzione di cleanup che rimuove il widget e
  // cancella le callback globali, evitando memory leak su navigazione.
  $effect(() => {
    if (!contenitoreTurnstile) return;
    if (!turnstileSiteKey) return;

    // Il widget Turnstile viene reso dal JS di Cloudflare
    // caricato nella pagina. La callback aggiorna tokenTurnstile.
    const idCallbackGlobale = "__turnstile_callback_iscrizione__";
    const idExpiredCallbackGlobale = "__turnstile_expired_iscrizione__";

    (window as Record<string, unknown>)[idCallbackGlobale] = (token: string) => {
      tokenTurnstile = token;
    };

    (window as Record<string, unknown>)[idExpiredCallbackGlobale] = () => {
      tokenTurnstile = "";
    };

    const turnstileObj = (window as Record<string, unknown>)["turnstile"];
    if (typeof turnstileObj === "object" && turnstileObj !== null) {
      const turnstile = turnstileObj as {
        render: (el: HTMLElement, opts: Record<string, unknown>) => string;
        remove: (id: string) => void;
      };
      try {
        widgetIdTurnstile = turnstile.render(contenitoreTurnstile, {
          sitekey: turnstileSiteKey,
          callback: idCallbackGlobale,
          "expired-callback": idExpiredCallbackGlobale,
          theme: "dark",
        });
      } catch {
        widgetIdTurnstile = null;
      }
    }

    return () => {
      // Rimuovi il widget Turnstile per liberare risorse.
      if (widgetIdTurnstile) {
        try {
          const ts = (window as Record<string, unknown>)["turnstile"] as
            | { remove?: (id: string) => void }
            | undefined;
          ts?.remove?.(widgetIdTurnstile);
        } catch {
          /* best-effort */
        }
        widgetIdTurnstile = null;
      }
      // Rimuovi le callback globali per non inquinare il namespace window.
      delete (window as Record<string, unknown>)[idCallbackGlobale];
      delete (window as Record<string, unknown>)[idExpiredCallbackGlobale];
    };
  });

  // ---- Gestione logo ----
  function gestisciSuccessLogo(chiave: string): void {
    logoChiaveR2 = chiave;
  }

  // ---- Validazione client-side ----
  function validaForm(): boolean {
    const nuoviErrori: Record<string, string> = {};

    if (!nome.trim()) nuoviErrori["nome"] = "Il nome è obbligatorio";
    if (!comune.trim()) nuoviErrori["comune"] = "Il comune è obbligatorio";
    if (!provincia.trim()) nuoviErrori["provincia"] = "La provincia è obbligatoria";
    if (!email.trim()) {
      nuoviErrori["email"] = "L'email è obbligatoria";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nuoviErrori["email"] = "Formato email non valido";
    }

    if (annoFondazione.trim()) {
      const anno = parseInt(annoFondazione, 10);
      const annoCorrente = new Date().getFullYear();
      if (isNaN(anno) || anno < 1800 || anno > annoCorrente) {
        nuoviErrori["anno_fondazione"] = `Anno non valido (1800 - ${annoCorrente})`;
      }
    }

    if (sitoWeb.trim() && !/^https?:\/\/.+/.test(sitoWeb.trim())) {
      nuoviErrori["sito_web"] = "Il sito web deve iniziare con http:// o https://";
    }

    // In modalità GitHub Pages non blocchiamo per Turnstile visto che è una demo statica.
    // Il flag isDemo è calcolato server-side dalla pagina Astro e passato come prop,
    // perché process.env e import.meta.env non sono disponibili nel browser.
    if (!tokenTurnstile && !isDemo) {
      nuoviErrori["turnstile"] = "Completa la verifica anti-bot";
    }

    erroriCampi = nuoviErrori;
    return Object.keys(nuoviErrori).length === 0;
  }

  // ---- Submit ----
  async function gestisciSubmit(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    if (caricamento) return;

    erroreGlobale = "";

    if (!validaForm()) return;

    // Se stiamo compilando una demo statica su GitHub Pages, fingiamo il successo
    if (isDemo) {
      caricamento = true;
      setTimeout(() => {
        caricamento = false;
        inviato = true;
      }, 1000);
      return;
    }

    caricamento = true;

    const payload: Record<string, unknown> = {
      nome: nome.trim(),
      tipo,
      comune: comune.trim(),
      provincia: provincia.trim(),
      email: email.trim().toLowerCase(),
      token_turnstile: tokenTurnstile,
    };

    if (annoFondazione.trim()) {
      payload["anno_fondazione"] = parseInt(annoFondazione, 10);
    }
    if (indirizzo.trim()) payload["indirizzo"] = indirizzo.trim();
    if (sitoWeb.trim()) payload["sito_web"] = sitoWeb.trim();
    if (telefono.trim()) payload["telefono"] = telefono.trim();
    if (descrizione.trim()) payload["descrizione"] = descrizione.trim();
    if (logoChiaveR2) payload["logo_chiave_r2"] = logoChiaveR2;

    // Costruzione del JSON social: include solo i campi compilati con un
    // URL valido (http/https). L'endpoint /api/gruppi/iscriviti valida che
    // il risultato sia un oggetto JSON, quindi costruiamo un oggetto piatto
    // di stringhe URL.
    const social: Record<string, string> = {};
    const campiSocial: Array<[string, string]> = [
      ["facebook", socialFacebook.trim()],
      ["instagram", socialInstagram.trim()],
      ["twitter", socialTwitter.trim()],
      ["youtube", socialYoutube.trim()],
    ];
    for (const [chiave, valore] of campiSocial) {
      if (valore && /^https?:\/\/.+/.test(valore)) {
        social[chiave] = valore;
      }
    }
    if (Object.keys(social).length > 0) {
      payload["social_json"] = JSON.stringify(social);
    }

    try {
      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/gruppi/iscriviti`, {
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

      if (dati.errori_campi) {
        erroriCampi = dati.errori_campi;
      }
      erroreGlobale = dati.errore ?? "Errore durante l'invio. Riprova.";
    } catch {
      erroreGlobale = "Errore di rete. Verifica la connessione e riprova.";
    } finally {
      caricamento = false;
    }
  }

  const PROVINCE_ABRUZZO = ["AQ", "CH", "PE", "TE"];

  const TIPI_GRUPPO: { valore: TipoGruppo; etichetta: string }[] = [
    { valore: "associazione", etichetta: "Associazione" },
    { valore: "osservatorio", etichetta: "Osservatorio" },
    { valore: "gruppo_informale", etichetta: "Gruppo informale" },
  ];
</script>

{#if inviato}
  <div class="iscrizione-successo" role="status">
    <div class="iscrizione-successo-icona" aria-hidden="true">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path stroke-linecap="round" stroke-linejoin="round"
          d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    </div>
    <h2 class="iscrizione-successo-titolo">Richiesta inviata</h2>
    <p class="iscrizione-successo-testo">
      La richiesta di iscrizione del gruppo è stata ricevuta con successo.
      Il team di AstroAbruzzo la esaminerà e ti contatterà all'indirizzo
      email fornito con l'esito.
    </p>
  </div>
{:else}
  <form class="form-iscrizione" onsubmit={gestisciSubmit} novalidate>

    <!-- Nome gruppo -->
    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="gruppo-nome">
        Nome del gruppo
      </label>
      <input
        id="gruppo-nome"
        type="text"
        class="input {erroriCampi['nome'] ? 'input-errore' : ''}"
        bind:value={nome}
        disabled={caricamento}
        placeholder="es. Associazione Astronomica Pescarese"
      />
      {#if erroriCampi['nome']}
        <p class="messaggio-errore" role="alert">{erroriCampi['nome']}</p>
      {/if}
    </div>

    <!-- Tipo -->
    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="gruppo-tipo">
        Tipo di gruppo
      </label>
      <select
        id="gruppo-tipo"
        class="select"
        bind:value={tipo}
        disabled={caricamento}
      >
        {#each TIPI_GRUPPO as opzione}
          <option value={opzione.valore}>{opzione.etichetta}</option>
        {/each}
      </select>
    </div>

    <!-- Anno fondazione -->
    <div class="campo-form">
      <label class="etichetta" for="gruppo-anno">
        Anno di fondazione
      </label>
      <input
        id="gruppo-anno"
        type="number"
        class="input {erroriCampi['anno_fondazione'] ? 'input-errore' : ''}"
        bind:value={annoFondazione}
        disabled={caricamento}
        placeholder="es. 1995"
        min="1800"
        max={new Date().getFullYear()}
      />
      {#if erroriCampi['anno_fondazione']}
        <p class="messaggio-errore" role="alert">{erroriCampi['anno_fondazione']}</p>
      {/if}
    </div>

    <!-- Comune e Provincia -->
    <div class="form-riga-doppia">
      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="gruppo-comune">
          Comune
        </label>
        <input
          id="gruppo-comune"
          type="text"
          class="input {erroriCampi['comune'] ? 'input-errore' : ''}"
          bind:value={comune}
          disabled={caricamento}
          placeholder="es. Pescara"
        />
        {#if erroriCampi['comune']}
          <p class="messaggio-errore" role="alert">{erroriCampi['comune']}</p>
        {/if}
      </div>

      <div class="campo-form">
        <label class="etichetta etichetta-richiesta" for="gruppo-provincia">
          Provincia
        </label>
        <select
          id="gruppo-provincia"
          class="select {erroriCampi['provincia'] ? 'select-errore' : ''}"
          bind:value={provincia}
          disabled={caricamento}
        >
          <option value="">Seleziona...</option>
          {#each PROVINCE_ABRUZZO as prov}
            <option value={prov}>{prov}</option>
          {/each}
        </select>
        {#if erroriCampi['provincia']}
          <p class="messaggio-errore" role="alert">{erroriCampi['provincia']}</p>
        {/if}
      </div>
    </div>

    <!-- Indirizzo -->
    <div class="campo-form">
      <label class="etichetta" for="gruppo-indirizzo">
        Indirizzo sede
      </label>
      <input
        id="gruppo-indirizzo"
        type="text"
        class="input"
        bind:value={indirizzo}
        disabled={caricamento}
        placeholder="es. Via Roma 1"
      />
    </div>

    <!-- Email -->
    <div class="campo-form">
      <label class="etichetta etichetta-richiesta" for="gruppo-email">
        Email di contatto
      </label>
      <input
        id="gruppo-email"
        type="email"
        class="input {erroriCampi['email'] ? 'input-errore' : ''}"
        bind:value={email}
        disabled={caricamento}
        placeholder="info@tuogruppo.it"
        autocomplete="email"
      />
      {#if erroriCampi['email']}
        <p class="messaggio-errore" role="alert">{erroriCampi['email']}</p>
      {/if}
    </div>

    <!-- Sito web -->
    <div class="campo-form">
      <label class="etichetta" for="gruppo-sito">
        Sito web
      </label>
      <input
        id="gruppo-sito"
        type="url"
        class="input {erroriCampi['sito_web'] ? 'input-errore' : ''}"
        bind:value={sitoWeb}
        disabled={caricamento}
        placeholder="https://www.tuogruppo.it"
      />
      {#if erroriCampi['sito_web']}
        <p class="messaggio-errore" role="alert">{erroriCampi['sito_web']}</p>
      {/if}
    </div>

    <!-- Telefono -->
    <div class="campo-form">
      <label class="etichetta" for="gruppo-telefono">
        Telefono
      </label>
      <input
        id="gruppo-telefono"
        type="tel"
        class="input"
        bind:value={telefono}
        disabled={caricamento}
        placeholder="es. 085 1234567"
      />
    </div>

    <!-- Descrizione -->
    <div class="campo-form">
      <label class="etichetta" for="gruppo-descrizione">
        Descrizione
      </label>
      <textarea
        id="gruppo-descrizione"
        class="textarea"
        bind:value={descrizione}
        disabled={caricamento}
        placeholder="Descrivi brevemente il gruppo, le attività svolte e il territorio in cui opera..."
        rows={5}
      ></textarea>
    </div>

    <!-- Social (opzionali). Ogni input ha aria-label esplicito per gli
         screen reader: il solo placeholder non viene annunciato come nome
         accessibile del campo. -->
    <div class="campo-form">
      <p class="etichetta" id="etichetta-social">Profili social (opzionali)</p>
      <div class="form-riga-doppia">
        <input
          type="url"
          class="input"
          bind:value={socialFacebook}
          disabled={caricamento}
          placeholder="https://facebook.com/..."
          aria-label="URL pagina Facebook del gruppo"
        />
        <input
          type="url"
          class="input"
          bind:value={socialInstagram}
          disabled={caricamento}
          placeholder="https://instagram.com/..."
          aria-label="URL profilo Instagram del gruppo"
        />
      </div>
      <div class="form-riga-doppia">
        <input
          type="url"
          class="input"
          bind:value={socialTwitter}
          disabled={caricamento}
          placeholder="https://x.com/..."
          aria-label="URL profilo X (Twitter) del gruppo"
        />
        <input
          type="url"
          class="input"
          bind:value={socialYoutube}
          disabled={caricamento}
          placeholder="https://youtube.com/@..."
          aria-label="URL canale YouTube del gruppo"
        />
      </div>
    </div>

    <!-- Widget Turnstile -->
    {#if !isDemo}
      <div class="campo-form">
        <p class="etichetta etichetta-richiesta">Verifica anti-bot</p>
        <div bind:this={contenitoreTurnstile} class="turnstile-contenitore"></div>
        <p class="form-aiuto">
          Completa la verifica prima di caricare il logo e inviare la richiesta.
        </p>
        {#if erroriCampi['turnstile']}
          <p class="messaggio-errore" role="alert">{erroriCampi['turnstile']}</p>
        {/if}
      </div>
    {/if}

    <!-- Logo -->
    <div class="campo-form">
      <p class="etichetta">Logo del gruppo</p>
      <UploadImmagine
        categoria="logo_gruppo"
        etichetta="Carica logo"
        opzionale={true}
        onSuccess={gestisciSuccessLogo}
        tokenTurnstile={tokenTurnstile}
      />
      {#if erroriCampi['logo']}
        <p class="messaggio-errore" role="alert">{erroriCampi['logo']}</p>
      {/if}
      {#if logoChiaveR2}
        <p class="form-logo-ok">
          Logo caricato correttamente.
        </p>
      {/if}
    </div>

    <!-- Errore globale -->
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
        {caricamento ? "Invio in corso..." : "Invia richiesta di iscrizione"}
      </button>
    </div>

  </form>
{/if}

<style>
  .form-iscrizione {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  .form-riga-doppia {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: var(--spazio-4);
  }

  @media (max-width: 36rem) {
    .form-riga-doppia {
      grid-template-columns: 1fr;
    }
  }

  .form-logo-ok {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-successo);
    margin-top: var(--spazio-2);
  }

  .form-aiuto {
    font-size: var(--font-dimensione-xs);
    color: var(--colore-testo-secondario);
    margin-top: var(--spazio-2);
    line-height: var(--altezza-riga-normale);
  }

  .turnstile-contenitore {
    min-height: 4rem;
    display: flex;
    align-items: center;
  }

  .form-azioni {
    padding-top: var(--spazio-4);
    border-top: 1px solid var(--colore-bordo);
  }

  /* ---- Stato successo ---- */
  .iscrizione-successo {
    text-align: center;
    padding: var(--spazio-12) var(--spazio-8);
  }

  .iscrizione-successo-icona {
    color: var(--colore-successo);
    margin-inline: auto;
    margin-bottom: var(--spazio-6);
  }

  .iscrizione-successo-titolo {
    font-size: var(--font-dimensione-2xl);
    font-weight: var(--font-peso-bold);
    color: var(--colore-testo-primario);
    margin-bottom: var(--spazio-4);
  }

  .iscrizione-successo-testo {
    font-size: var(--font-dimensione-base);
    color: var(--colore-testo-secondario);
    line-height: var(--altezza-riga-larga);
    max-width: 36rem;
    margin-inline: auto;
  }
</style>
