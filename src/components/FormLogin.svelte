<script lang="ts">
  import { normalizzaBaseUrl } from "@/lib/base-url";

  /*
    Form di login con gestione submit via fetch.
    Mostra errori dall'API e reindirizza alla dashboard in caso di successo.
    Nessun effetto magnetico, nessun cursore personalizzato.
  */

  // ---- Stato ----
  let email = $state("");
  let password = $state("");
  let caricamento = $state(false);
  let errore = $state("");
  let secondiAttesa = $state(0);

  let intervalloCountdown: ReturnType<typeof setInterval> | null = null;

  function avviaCountdown(secondi: number): void {
    secondiAttesa = secondi;
    if (intervalloCountdown) clearInterval(intervalloCountdown);
    intervalloCountdown = setInterval(() => {
      secondiAttesa -= 1;
      if (secondiAttesa <= 0) {
        if (intervalloCountdown) clearInterval(intervalloCountdown);
        intervalloCountdown = null;
        errore = "";
      }
    }, 1000);
  }

  // Cleanup del intervallo quando il componente viene distrutto (es.
  // navigazione verso un'altra pagina durante il countdown). Senza questo
  // cleanup il setInterval continuerebbe a eseguirsi su un componente
  // già smontato, causando memory leak e potenziali warning Svelte.
  $effect(() => {
    return () => {
      if (intervalloCountdown) {
        clearInterval(intervalloCountdown);
        intervalloCountdown = null;
      }
    };
  });

  async function gestisciSubmit(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();

    if (caricamento) return;
    if (secondiAttesa > 0) return;

    errore = "";
    caricamento = true;

    try {
      const base = normalizzaBaseUrl();
      const risposta = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const dati = await risposta.json() as {
        ruolo?: string;
        errore?: string;
        riprova_tra_secondi?: number;
      };

      if (risposta.ok) {
        // Login riuscito: reindirizza alla dashboard
        window.location.href = `${base}/dashboard`;
        return;
      }

      if (risposta.status === 429 && dati.riprova_tra_secondi) {
        avviaCountdown(dati.riprova_tra_secondi);
        errore = dati.errore ?? "Troppi tentativi. Attendi prima di riprovare.";
      } else {
        errore = dati.errore ?? "Errore durante il login. Riprova.";
      }
    } catch {
      errore = "Errore di rete. Verifica la connessione e riprova.";
    } finally {
      caricamento = false;
      // Svuota il campo password per sicurezza dopo ogni tentativo fallito
      password = "";
    }
  }
</script>

<form class="form-login" onsubmit={gestisciSubmit} novalidate>
  <div class="campo-form">
    <label class="etichetta etichetta-richiesta" for="login-email">
      Email
    </label>
    <input
      id="login-email"
      type="email"
      class="input"
      bind:value={email}
      autocomplete="email"
      required
      disabled={caricamento}
      placeholder="tua@email.it"
    />
  </div>

  <div class="campo-form">
    <label class="etichetta etichetta-richiesta" for="login-password">
      Password
    </label>
    <input
      id="login-password"
      type="password"
      class="input"
      bind:value={password}
      autocomplete="current-password"
      required
      disabled={caricamento}
    />
  </div>

  {#if errore}
    <div class="notifica notifica-errore" role="alert" aria-live="assertive">
      <p>{errore}</p>
      {#if secondiAttesa > 0}
        <p class="form-login-countdown">
          Riprova tra {secondiAttesa} secondi
        </p>
      {/if}
    </div>
  {/if}

  <button
    type="submit"
    class="btn btn-primario form-login-submit"
    disabled={caricamento || secondiAttesa > 0}
    aria-busy={caricamento}
  >
    {#if caricamento}
      Accesso in corso...
    {:else if secondiAttesa > 0}
      Attendi {secondiAttesa}s
    {:else}
      Accedi
    {/if}
  </button>
</form>

<style>
  .form-login {
    display: flex;
    flex-direction: column;
    gap: var(--spazio-6);
  }

  .form-login-submit {
    width: 100%;
    padding-block: var(--spazio-4);
  }

  .form-login-countdown {
    margin-top: var(--spazio-2);
    font-weight: var(--font-peso-semibold);
    font-variant-numeric: tabular-nums;
  }
</style>
