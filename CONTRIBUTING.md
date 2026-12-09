# CONTRIBUTING

Guida per contribuire al portale AstroAbruzzo. Il progetto accetta contributi che rispettano lo stile, i vincoli di sicurezza e la suite di test descritti in questo documento.

## Requisiti

- Node.js 22 o superiore.
- Wrangler 4 per i binding Cloudflare (anche solo locali in fase di sviluppo).
- TypeScript 5, Astro 5 e Svelte 5 con runes.
- Account Cloudflare per i binding D1 e R2, anche solo locali in fase di sviluppo.
- Familiarità con la semantica di Cloudflare Workers, D1 ed R2.
- Account Resend e chiavi Turnstile opzionali per testare i flussi email e anti-bot.

## Setup

Clonare il repository e installare le dipendenze:

```bash
git clone https://github.com/Ft2801/AstroAbruzzo.git
cd AstroAbruzzo
npm install
```

Creare il file `.dev.vars` con le 8 variabili d'ambiente. I dettagli sono in `SETUP.md`. Verificare che l'ambiente sia configurato correttamente:

```bash
npm run lint
npm run typecheck
npm test
```

I tre comandi devono completarsi senza errori prima di iniziare qualsiasi modifica.

## Stile

### Codice

- TypeScript in strict mode con `noUncheckedIndexedAccess` ed `exactOptionalPropertyTypes` attivi.
- Niente `any` esplicito e niente `as any`. Le eccezioni di cast sono ammesse solo nei test.
- Niente `console.log` nel codice di produzione: usare `console.error` per gli errori.
- Niente `eval` e niente `new Function`.
- Niente `Math.random` per token, salt o id: usare `crypto.getRandomValues` o `crypto.randomUUID`.
- Niente `@ts-ignore` e niente `@ts-expect-error`.
- Niente TODO, FIXME o HACK nei file di produzione.
- Niente `eslint-disable`.
- Niente secret hardcoded: il lint rileva i pattern di API key, password e token.

### Tipografia

- I messaggi utente, i commenti e la documentazione sono in italiano con accenti corretti: è, perché, può, già, più, sarà, verrà, né, ciò, così, perciò, attività, responsabilità, identità, vulnerabilità, modalità, e via dicendo.
- Niente apostrofi dritti al posto degli accenti: scrivere sempre è, perché, può, già, più, sarà, verrà, né, sé, sì, dà, dì, città, università, attività, modalità, entità e via dicendo.
- Niente emoji nei sorgenti, nelle migrazioni, negli script e nella documentazione.
- Niente em dash (U+2014) e niente en dash (U+2013): usare il trattino normale o la punteggiatura alternativa.
- Niente virgolette tipografiche: usare le virgolette dritte.

Queste regole sono verificate da `npm run lint:unicode`, `npm run lint:vincoli` e `npm run lint:stretto`.

### Formato

- Indentazione a 2 spazi.
- Righe a capo intorno ai 100 caratteri dove ha senso.
- Punto e virgola alla fine delle istruzioni TypeScript.
- Apici doppi per le stringhe, in linea con il codice esistente.
- Path alias `@/` per importare da `src/`.

## Testing

La suite di test è in Vitest con coverage v8. La configurazione è in `vitest.config.ts`.

Dimensioni attuali:

- 1478 test totali.
- 55 file di test.
- Coverage 100% sulle cartelle incluse: `src/lib/`, `src/pages/api/`, `src/pages/media/`, `src/middleware.ts` e `src/types/`.
- Soglie minime: 98% su statements, 98% su branches, 100% su functions, 98% su lines.

Comandi:

- `npm test`: esegue tutti i test in modalità run.
- `npm run test:watch`: esegue i test in watch mode.
- `npm run test:coverage`: esegue i test con coverage.
- `npm run test:ui`: interfaccia web di Vitest.

Posizione dei test:

- `src/__tests__/`: test del middleware, degli header di sicurezza, degli attack vector e degli helper.
- `src/lib/__tests__/`: test dei moduli di libreria, auth, db, email, turnstile, validazione media, rendering articoli.
- `src/pages/api/__tests__/`: test degli endpoint API, organizzati per dominio.
- `src/types/__tests__/`: test dei tipi.

Regole per i test:

- Ogni nuova funzione o endpoint deve avere test che coprano i rami felici e gli errori.
- I test di sicurezza devono verificare esplicitamente i rifiuti: 401, 403, 413, 415, 429, 500.
- I test non devono usare `Math.random` per generare dati: preferire valori fissi o `crypto.randomUUID`.
- Il file `src/setup-tests.ts` configura l'ambiente globale dei test.
- Il file `src/__tests__/helpers.ts` espone utility condivise.

La coverage deve restare al 100% sulle cartelle incluse. Una PR che abbassa la coverage non viene accettata.

## Flusso PR

1. Creare un branch partendo da `main` con nome descrittivo in italiano o inglese, in formato `tipo-descrizione`, ad esempio `feat-ricerca-gruppi` o `chore-aggiornamento-dipendenze`.
2. Sviluppare la modifica con test e documentazione aggiornata.
3. Eseguire in locale: `npm run lint`, `npm run typecheck`, `npm test`. Tutti devono passare.
4. Eseguire `npm run build` e verificare che non ci siano errori.
5. Aggiornare `CHANGELOG.md` sotto una sezione `[Unreleased]` con una voce nella sezione appropriata: Aggiunto, Cambiato, Deprecato, Rimosso, Sicurezza, Documentazione.
6. Aprire la pull request verso `main` con titolo descrittivo e descrizione che spieghi cosa cambia, perché e come testarlo.
7. La PR viene esaminata. Possono essere richiesti cambiamenti.
8. Al merge, la voce `[Unreleased]` del CHANGELOG viene spostata sotto una nuova versione numerata dal manutentore.

## Regole

- Non committare mai secret, password, API key o token. Il file `.dev.vars` è escluso da `.gitignore`.
- Non applicare mai la migrazione `0014_seed_dati_demo.sql` al database di produzione.
- Non combinare mai `GITHUB_PAGES=true` con `AMBIENTE=produzione`: il middleware blocca la configurazione con errore 500.
- Non modificare le migrazioni già applicate in produzione: creare sempre una nuova migrazione numerata.
- Non usare `eval`, `new Function`, `Math.random` per la generazione di valori di sicurezza.
- Non introdurre `unsafe-inline` per gli script nella Content-Security-Policy.
- Non rimuovere test esistenti senza giustificazione: la coverage deve restare al 100%.
- Non aggiungere dipendenze senza motivazione: il progetto tiene le dipendenze al minimo.
- Tutte le nuove rotte API che modificano stato devono avere la protezione CSRF verificata dal middleware.
- Tutti i nuovi endpoint che accettano input utente devono validare e sanificare l'input.
- I super_admin non devono mai avere `id_gruppo` non null: l'invariante `super_admin.id_gruppo === null` è validata in `/api/admin/account` e applicata nel mock demo in `middleware.ts` e `require-auth.ts`. Codice che assume questo invariante non deve mai essere indebolito.
- Le variabili CSS usate nei componenti devono essere sempre definite in `:root` di `src/styles/design-system.css`. Riferimenti a variabili inesistenti causano fallback silente ai valori iniziali CSS, rompendo il rendering.
- I colori per testo informativo devono avere contrasto >= 4.5:1 rispetto allo sfondo (WCAG AA). Il design system definisce `--colore-testo-primario`, `--colore-testo-secondario`, `--colore-testo-disabilitato` con contrasto verificato: usare queste variabili invece di colori hardcoded.
- I form che modificano un'entità devono includere nel payload SOLO i campi effettivamente cambiati rispetto allo stato iniziale. Includere campi invariati causa UPDATE inutili, log di moderazione errati ed email fuorvianti all'utente.
- La validazione di campi condivisi (telefono, email, URL) deve essere coerente tra endpoint di creazione e modifica. Estrarre le funzioni di validazione in un modulo condiviso quando necessario.
- Le query SQL che espongono paginazione devono sempre applicare clamp su `perPagina` tra 1 e 200, validare `pagina >= 1` e includere un tiebreaker deterministico (es. `, id ASC`) nell'ORDER BY per evitare risultati non deterministici tra pagine.
- Le funzioni `limite` per query di tipo "ultimi N elementi" devono sempre applicare clamp in [1, 200] per evitare che `LIMIT -1` venga interpretato da SQLite come nessun limite.
- Le comunicazioni tra pagine Astro e componenti Svelte idratati con `client:load` devono usare eventi custom (`window.dispatchEvent` con `CustomEvent`) invece di callback passati come prop: i riferimenti a funzione non sopravvivono al confine di idratazione Astro->Svelte.
- I confronti di segreti (token, password, hash) devono usare `confrontaTempoCostante` da `@/lib/auth/confronta-tempo-costante` e mai `===` o `!==` direttamente, per prevenire timing attack.
- Le fetch verso API esterne (Turnstile, Resend) devono sempre impostare un `signal: AbortSignal.timeout(ms)` per evitare richieste appese fino al timeout globale del Worker.
- Le validazioni lato client (es. magic bytes nei file) sono difesa aggiuntiva, non sostitutiva: ogni controllo lato client deve avere un corrispondente controllo lato server.

## Struttura

```
AstroAbruzzo-main/
|
|-- astro.config.mjs           Configurazione Astro, adapter Cloudflare, alias @
|-- tsconfig.json              TypeScript strict, path alias
|-- wrangler.toml              Binding D1, R2, cron, variabili ambiente
|-- vitest.config.ts           Configurazione test e coverage
|-- package.json               Script e dipendenze
|
|-- migrations/                14 migrazioni SQL numerate 0000-0013
|-- scripts/                   Build, lint, genera-hash
|-- public/                    Asset statici, favicon, immagini mock
|
|-- src/
    |-- middleware.ts          Autenticazione, CSRF, header di sicurezza
    |-- env.d.ts               Tipi runtime Cloudflare e variabili ambiente
    |-- setup-tests.ts         Setup globale Vitest
    |
    |-- fonts/                 Montserrat variabile e corsivo
    |-- styles/                Design system CSS
    |-- layouts/               Layout base delle pagine
    |-- components/            Componenti Astro e Svelte
    |
    |-- pages/
    |   |-- *.astro            Pagine pubbliche e admin
    |   |-- api/               Endpoint API REST
    |   |   |-- auth/          Login, logout
    |   |   |-- account/       Cambio password
    |   |   |-- gruppi/        Iscrizione e modifica gruppi
    |   |   |-- eventi/        Eventi
    |   |   |-- articoli/      Articoli
    |   |   |-- fotografie/    Fotografie
    |   |   |-- media/         Upload
    |   |   |-- ricerca/       Ricerca full-text
    |   |   |-- admin/         Endpoint admin
    |   |   |-- cron/          Endpoint cron protetti
    |   |   |-- health/        Health check
    |   |   |-- __tests__/     Test endpoint
    |   |-- media/             Servenza oggetti R2
    |
    |-- lib/
    |   |-- auth/              Password, sessioni, rate-limiter, require-auth
    |   |-- db/                Query D1 per tabella
    |   |-- articoli/          Rendering sicuro articoli
    |   |-- turnstile.ts       Verifica Turnstile
    |   |-- email.ts           Invio email Resend
    |   |-- validazione-media.ts  Validazione chiavi R2
    |   |-- snippet.ts         Utility condivise
    |   |-- mock-db.ts         Mock D1/R2 per GitHub Pages
    |   |-- __tests__/         Test libreria
    |
    |-- types/                 Tipi TypeScript per entità
    |   |-- __tests__/         Test tipi
    |
    |-- __tests__/             Test middleware, sicurezza, helper
```

Convenzioni per cartelle:

- **Moduli di libreria** (`src/lib/`): funzioni pure e accessori al database, raggruppate per dominio (`auth/`, `db/`, `articoli/`) e moduli singoli (`email.ts`, `turnstile.ts`, `validazione-media.ts`, `snippet.ts`). Il modulo `auth/confronta-tempo-costante.ts` espone utility di sicurezza riusabili tra endpoint cron.
- **Pagine** (`src/pages/`): pagine Astro con frontmatter e template, e componenti Svelte per parti interattive.
- **Endpoint API** (`src/pages/api/`): rotte `GET`, `POST`, `PATCH` che usano `ottieniAccountDaLocals` e `haRuolo` per verificare autenticazione e ruolo.
- **Tipi** (`src/types/`): definizioni `interface` e `type` per ogni entità del dominio, inclusa `MediaUpload` per la tabella `media_uploads`.

I binding D1 (`DB`) e R2 (`MEDIA`) sono accessibili tramite `locals.runtime.env` all'interno degli endpoint API e del middleware.

## Supporto

Per domande sul codice, sulla configurazione o sull'architettura:

- Aprire una issue sul repository GitHub con etichetta `domanda`.
- Descrivere il contesto, il risultato atteso e il risultato ottenuto.

Per segnalazioni di sicurezza, seguire la procedura in `SECURITY.md`: inviare una email a fabiot2801@gmail.com con oggetto `AstroAbruzzo - segnalazione sicurezza`. Non aprire issue pubbliche per le vulnerabilità.

Per contatti diretti con il manutentore: Fabio Tempera, fabiot2801@gmail.com.
