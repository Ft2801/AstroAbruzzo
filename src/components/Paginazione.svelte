<script lang="ts">
  /*
    Componente di paginazione classica.
    Genera link con parametri query per la navigazione tra pagine.
    Riusato da galleria e articoli.
  */

  interface Props {
    paginaCorrente: number;
    totalePagine: number;
    costruisciUrl: (pagina: number) => string;
    etichettaAriaLabel?: string;
  }

  let {
    paginaCorrente,
    totalePagine,
    costruisciUrl,
    etichettaAriaLabel = "Navigazione pagine",
  }: Props = $props();

  /*
    Calcola le pagine da mostrare.
    Mostra sempre prima, ultima e le 2 pagine adiacenti alla corrente.
    Le pagine omesse sono rappresentate da un separatore.
  */
  type VocePaginazione =
    | { tipo: "pagina"; numero: number }
    | { tipo: "separatore"; chiave: string };

  const voci = $derived.by((): VocePaginazione[] => {
    if (totalePagine <= 7) {
      return Array.from({ length: totalePagine }, (_, i) => ({
        tipo: "pagina" as const,
        numero: i + 1,
      }));
    }

    const risultato: VocePaginazione[] = [];
    const pagineVisibili = new Set<number>();

    pagineVisibili.add(1);
    pagineVisibili.add(totalePagine);

    for (let i = Math.max(1, paginaCorrente - 2); i <= Math.min(totalePagine, paginaCorrente + 2); i++) {
      pagineVisibili.add(i);
    }

    const ordinato = Array.from(pagineVisibili).sort((a, b) => a - b);

    for (let i = 0; i < ordinato.length; i++) {
      const num = ordinato[i];
      const precedente = ordinato[i - 1];

      if (num === undefined) continue;

      if (i > 0 && precedente !== undefined && num - precedente > 1) {
        risultato.push({ tipo: "separatore", chiave: `sep-${num}` });
      }

      risultato.push({ tipo: "pagina", numero: num });
    }

    return risultato;
  });
</script>

{#if totalePagine > 1}
  <nav class="paginazione" aria-label={etichettaAriaLabel}>
    <!-- Precedente -->
    {#if paginaCorrente > 1}
      <a
        href={costruisciUrl(paginaCorrente - 1)}
        class="paginazione-btn"
        aria-label="Pagina precedente"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
      </a>
    {:else}
      <span class="paginazione-btn paginazione-btn-disabilitato" aria-disabled="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
      </span>
    {/if}

    <!-- Numeri di pagina -->
    {#each voci as voce (voce.tipo === "pagina" ? voce.numero : voce.chiave)}
      {#if voce.tipo === "separatore"}
        <span class="paginazione-separatore" aria-hidden="true">...</span>
      {:else}
        {#if voce.numero === paginaCorrente}
          <span
            class="paginazione-numero paginazione-numero-corrente"
            aria-current="page"
            aria-label={`Pagina ${voce.numero}, pagina corrente`}
          >
            {voce.numero}
          </span>
        {:else}
          <a
            href={costruisciUrl(voce.numero)}
            class="paginazione-numero"
            aria-label={`Pagina ${voce.numero}`}
          >
            {voce.numero}
          </a>
        {/if}
      {/if}
    {/each}

    <!-- Successiva -->
    {#if paginaCorrente < totalePagine}
      <a
        href={costruisciUrl(paginaCorrente + 1)}
        class="paginazione-btn"
        aria-label="Pagina successiva"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </a>
    {:else}
      <span class="paginazione-btn paginazione-btn-disabilitato" aria-disabled="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </span>
    {/if}
  </nav>
{/if}

<style>
  .paginazione {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--spazio-2);
    margin-top: var(--spazio-12);
    flex-wrap: wrap;
  }

  .paginazione-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--raggio-md);
    border: 1px solid var(--colore-bordo);
    color: var(--colore-testo-secondario);
    text-decoration: none;
    transition:
      color var(--transizione-veloce),
      border-color var(--transizione-veloce),
      background-color var(--transizione-veloce);
  }

  a.paginazione-btn:hover {
    color: var(--colore-testo-primario);
    border-color: var(--colore-accento-scuro);
    background-color: var(--colore-schiacciato);
  }

  .paginazione-btn-disabilitato {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .paginazione-numero {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 2.5rem;
    height: 2.5rem;
    padding-inline: var(--spazio-2);
    border-radius: var(--raggio-md);
    border: 1px solid var(--colore-bordo);
    font-size: var(--font-dimensione-sm);
    font-weight: var(--font-peso-medio);
    color: var(--colore-testo-secondario);
    text-decoration: none;
    transition:
      color var(--transizione-veloce),
      border-color var(--transizione-veloce),
      background-color var(--transizione-veloce);
  }

  a.paginazione-numero:hover {
    color: var(--colore-testo-primario);
    border-color: var(--colore-accento-scuro);
    background-color: var(--colore-schiacciato);
  }

  .paginazione-numero-corrente {
    background-color: var(--colore-accento);
    border-color: var(--colore-accento);
    color: var(--colore-sfondo);
    font-weight: var(--font-peso-semibold);
    cursor: default;
  }

  .paginazione-separatore {
    color: var(--colore-testo-disabilitato);
    font-size: var(--font-dimensione-sm);
    padding-inline: var(--spazio-1);
    user-select: none;
  }
</style>
