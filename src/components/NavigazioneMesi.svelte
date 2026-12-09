<script lang="ts">
  import { normalizzaBaseUrl } from "@/lib/base-url";

  /*
    Componente di navigazione avanti/indietro tra i mesi del calendario.
    Aggiorna i parametri query URL senza ricaricare la pagina intera:
    usa window.location.href per navigare, che causa un ricaricamento
    server-side completo (pagina Astro SSR).

    Nessun fetch client-side: i dati degli eventi vengono sempre
    caricati server-side nel frontmatter di /calendario/index.astro.

    I pulsanti precedente/successivo vengono disabilitati quando si
    raggiungono i boundary del range valido (anno 2000-2100), coerenti
    con la validazione in /calendario/index.astro. In questo modo si
    evita la generazione di link a URL con parametri fuori range che
    la pagina server-side scarterebbe causando un salto inaspettato
    della navigazione.
  */

  const base = normalizzaBaseUrl();

  interface Props {
    anno: number;
    mese: number;
  }

  let { anno, mese }: Props = $props();

  // Limiti coerenti con la validazione in src/pages/calendario/index.astro.
  const ANNO_MIN = 2000;
  const ANNO_MAX = 2100;

  const NOMI_MESI = [
    "Gennaio", "Febbraio", "Marzo", "Aprile",
    "Maggio", "Giugno", "Luglio", "Agosto",
    "Settembre", "Ottobre", "Novembre", "Dicembre",
  ];

  const nomeMeseCorrente = $derived(NOMI_MESI[mese - 1] ?? "");

  function mesePrecedente(): { anno: number; mese: number } {
    if (mese === 1) return { anno: anno - 1, mese: 12 };
    return { anno, mese: mese - 1 };
  }

  function meseSuccessivo(): { anno: number; mese: number } {
    if (mese === 12) return { anno: anno + 1, mese: 1 };
    return { anno, mese: mese + 1 };
  }

  function costruisciUrl(a: number, m: number): string {
    return `${base}/calendario?anno=${a}&mese=${m}`;
  }

  const precedente = $derived(mesePrecedente());
  const successivo = $derived(meseSuccessivo());

  // Disabilita i pulsanti quando il mese target cade fuori dal range valido.
  // Per il precedente: disabilitato se mese=1 e anno-1 < ANNO_MIN.
  // Per il successivo: disabilitato se mese=12 e anno+1 > ANNO_MAX.
  const precedenteDisabilitato = $derived(
    mese === 1 && anno - 1 < ANNO_MIN
  );
  const successivoDisabilitato = $derived(
    mese === 12 && anno + 1 > ANNO_MAX
  );
</script>

<div class="nav-mesi">
  {#if precedenteDisabilitato}
    <span
      class="nav-mesi-btn nav-mesi-btn-disabilitato"
      aria-disabled="true"
      aria-label="Mese precedente non disponibile (limite di calendario raggiunto)"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </span>
  {:else}
    <a
      href={costruisciUrl(precedente.anno, precedente.mese)}
      class="nav-mesi-btn"
      aria-label={`Mese precedente: ${NOMI_MESI[precedente.mese - 1]} ${precedente.anno}`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </a>
  {/if}

  <div class="nav-mesi-corrente">
    <span class="nav-mesi-nome">{nomeMeseCorrente}</span>
    <span class="nav-mesi-anno">{anno}</span>
  </div>

  {#if successivoDisabilitato}
    <span
      class="nav-mesi-btn nav-mesi-btn-disabilitato"
      aria-disabled="true"
      aria-label="Mese successivo non disponibile (limite di calendario raggiunto)"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </span>
  {:else}
    <a
      href={costruisciUrl(successivo.anno, successivo.mese)}
      class="nav-mesi-btn"
      aria-label={`Mese successivo: ${NOMI_MESI[successivo.mese - 1]} ${successivo.anno}`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </a>
  {/if}
</div>

<style>
  .nav-mesi {
    display: flex;
    align-items: center;
    gap: var(--spazio-4);
  }

  .nav-mesi-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--raggio-md);
    color: var(--colore-testo-secondario);
    border: 1px solid var(--colore-bordo);
    transition:
      color var(--transizione-veloce),
      border-color var(--transizione-veloce),
      background-color var(--transizione-veloce);
    text-decoration: none;
  }

  a.nav-mesi-btn:hover {
    color: var(--colore-testo-primario);
    border-color: var(--colore-accento-scuro);
    background-color: var(--colore-schiacciato);
  }

  .nav-mesi-btn-disabilitato {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .nav-mesi-corrente {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 10rem;
    text-align: center;
  }

  .nav-mesi-nome {
    font-size: var(--font-dimensione-lg);
    font-weight: var(--font-peso-semibold);
    color: var(--colore-testo-primario);
    line-height: 1;
  }

  .nav-mesi-anno {
    font-size: var(--font-dimensione-sm);
    color: var(--colore-testo-secondario);
    margin-top: var(--spazio-1);
  }
</style>
