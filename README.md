# AstroAbruzzo

Portale dei gruppi astronomici abruzzesi. Pubblica eventi, fotografie e articoli dei gruppi di astronomia amatoriale dell'Abruzzo, con moderation centralizzata e ruoli differenziati.

Versione 1.0.0.

## Caratteristiche principali

- Gestione gruppi: associazioni, osservatori e gruppi informali abruzzesi con scheda, logo, contatti e provincia.
- Calendario eventi pubblici con workflow di approvazione e notifica email al referente.
- Galleria fotografie con caricamento su R2, validazione magic bytes e moderation.
- Articoli con editor testuale, immagini inline e rendering sicuro.
- Account con tre ruoli: super_admin, referente_principale, moderatore_gruppo.
- Sessioni con cookie HttpOnly, Secure, SameSite=Strict e token hashato SHA-256 nel database.
- Cambio password obbligatorio al primo accesso per gli account appena creati.
- Pannello admin con code di moderation separate per gruppi, eventi, fotografie e articoli.
- Ricerca full-text su gruppi, eventi, fotografie e articoli.
- Cron job quotidiano per pulizia sessioni scadute e media orfani su R2.
- Demo statica pubblicabile su GitHub Pages con dati mock.

## Stack tecnologico

- Astro 5 in modalità SSR con adapter Cloudflare.
- Svelte 5 per i componenti interattivi.
- TypeScript 5 in strict mode con noUncheckedIndexedAccess ed exactOptionalPropertyTypes.
- Cloudflare D1 come database SQLite e R2 per lo storage degli oggetti media.
- Argon2id via @node-rs/argon2 per l'hashing delle password, parametri conformi OWASP.
- Resend per le email transazionali tramite API REST diretta.
- Cloudflare Turnstile per la verifica anti-bot sui form pubblici.
- GSAP e Lenis per le animazioni e lo scroll fluido lato client.
- Vitest con coverage v8 per i test.

## Requisiti

- Node.js 22 o superiore.
- Wrangler 4 per la gestione dei binding Cloudflare.
- Un account Cloudflare con D1, R2 e Workers abilitati.
- Un account Resend con dominio verificato.
- Site key e secret key Cloudflare Turnstile.

## Struttura del progetto

```
AstroAbruzzo-main/
  astro.config.mjs        Configurazione Astro, adapter Cloudflare, alias @
  tsconfig.json           TypeScript strict, path alias, target ES2022
  wrangler.toml           Binding D1 e R2, cron trigger, variabili ambiente
  vitest.config.ts        Configurazione test e coverage
  migrations/             14 migrazioni SQL numerate da 0000 a 0013
  scripts/                Build, lint unicode, lint vincoli, lint stretto, genera hash
  src/
    middleware.ts         Autenticazione sessione, CSRF, header di sicurezza
    env.d.ts              Tipi runtime Cloudflare e variabili ambiente
    fonts/                Font Montserrat variabile e corsivo
    layouts/              Layout base delle pagine
    components/           Componenti Astro e Svelte condivisi
    pages/
      index.astro         Home page
      login.astro         Pagina di accesso
      dashboard.astro     Dashboard utente
      gruppi/             Elenco, scheda e iscrizione gruppi
      calendario/         Calendario eventi
      articoli/           Articoli
      galleria/           Galleria fotografie
      account/            Cambio password
      admin/              Pannello admin e code moderation
      media/              Endpoint di servenza oggetti R2
      api/                Endpoint API REST suddivisi per dominio
      api/__tests__/      Test degli endpoint API
    lib/
      auth/               Password, sessioni, rate limiter, require-auth
      db/                 Query D1 per ogni tabella
      articoli/           Rendering sicuro degli articoli
      turnstile.ts        Verifica server-side Turnstile
      email.ts            Invio email tramite Resend
      validazione-media.ts Validazione chiavi R2
      snippet.ts          Utility condivise
      mock-db.ts          Mock D1/R2 per build statica GitHub Pages
    types/                Tipi TypeScript per ogni entità
    styles/               Design system CSS
    __tests__/            Test di sicurezza e middleware
```

## Variabili d'ambiente

Il progetto usa 8 variabili d'ambiente, tutte tipizzate in `src/env.d.ts` e iniettate dal runtime Cloudflare:

1. `AMBIENTE`: valore tra `sviluppo` e `produzione`. In produzione blocca l'uso dell'account demo.
2. `SUPER_ADMIN_EMAIL`: indirizzo email del super_admin a cui arrivano le notifiche di nuova iscrizione gruppo.
3. `RESEND_API_KEY`: chiave API di Resend per l'invio delle email transazionali.
4. `EMAIL_MITTENTE`: indirizzo email mittente verificato su Resend.
5. `TURNSTILE_SITE_KEY`: site key pubblica di Cloudflare Turnstile.
6. `TURNSTILE_SECRET_KEY`: secret key di Cloudflare Turnstile per la verifica server-side.
7. `CRON_SECRET`: secret condiviso tra il cron trigger e gli endpoint `/api/cron/*`.
8. `SITO_DOMINIO`: URL pubblico del sito, usato per comporre i link nelle email.

Le variabili non secret come `AMBIENTE` e `SITO_DOMINIO` possono stare in `wrangler.toml` sotto `[vars]`. Le secret come `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY` e `CRON_SECRET` vanno impostate tramite `npx wrangler secret put NOME`.

## Misure di sicurezza

- Password hashate con Argon2id, memoria 64 MB, 3 iterazioni, output 32 byte.
- Token di sessione generati con crypto.getRandomValues, salvati nel database solo come SHA-256.
- Cookie di sessione HttpOnly, Secure, SameSite=Strict, durata 30 giorni.
- Rate limiting sul login: 5 tentativi falliti per IP in 15 minuti.
- Rate limiting su iscrizione gruppo pubblica: 3 richieste per IP in 1 ora.
- Rate limiting su upload anonimi: 5 upload per IP in 1 ora.
- Rate limiting su ricerca: 20 richieste per IP in 60 secondi.
- Protezione CSRF su tutti i metodi state-changing tramite verifica Origin e Referer.
- Header di sicurezza: Content-Security-Policy, HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy.
- Content-Security-Policy senza `unsafe-inline` sugli script.
- Validazione magic bytes dei file caricati su R2, con coerenza tra estensione e tipo.
- Validazione magic bytes lato client nel componente UploadImmagine come difesa aggiuntiva al MIME type del browser.
- Ownership delle chiavi R2 tracciata nella tabella `media_uploads` e verificata da trigger SQL.
- Token Cloudflare Turnstile obbligatorio per upload anonimi di logo_gruppo e per l'iscrizione pubblica di un gruppo.
- Cambio password obbligatorio al primo accesso per i nuovi account.
- Account demo id 999 disabilitato automaticamente in produzione.
- Cron endpoint protetti da `CRON_SECRET` con confronto a tempo costante senza short-circuit sulla lunghezza.
- Validazione server-side del destinatario email con regex e limite 254 caratteri per prevenire recipient injection.
- Sanificazione CRLF e null byte in tutti gli header email (mittente, destinatario, oggetto).
- Validazione stringa del `SITO_DOMINIO` con regex whitelist su schema, host e path.
- Timeout di 5 secondi sulla verifica server-side del token Turnstile.
- Limite difensivo di 50 immagini inline per articolo per prevenire escalation di query.
- Paginazione difensiva con clamp di `perPagina` tra 1 e 200 e tiebreaker `id ASC/DESC` in tutte le query paginate.
- Differenziazione degli errori di chiave esterna (404) rispetto ai vincoli UNIQUE (409) negli endpoint di creazione.
- Design system con palette cromatica a contrasto verificato WCAG AA su ogni combinazione testo/sfondo.

I dettagli completi sono in `SECURITY.md`.

## Setup Cloudflare

1. Creare un database D1 con nome `astronomia-abruzzese-db`.
2. Sostituire in `wrangler.toml` il placeholder `database_id = "<inserire-id-da-wrangler-d1-create>"` con l'ID restituito da `wrangler d1 create`.
3. Creare un bucket R2 con nome `astronomia-abruzzese-media`.
4. I binding `DB` e `MEDIA` sono già configurati in `wrangler.toml`.
5. Applicare le migrazioni SQL in ordine da `migrations/0000_test_connessione.sql` fino a `migrations/0013_unique_logo_gruppo.sql`, **escludendo la `0014_seed_dati_demo.sql`** che è riservata allo sviluppo locale (inserisce l'account demo id=999 con hash documentato nel repository). La procedura dettagliata, inclusa la lista dei singoli comandi, è in `SETUP.md`.
6. Impostare le 8 variabili d'ambiente, le secret tramite `npx wrangler secret put`.
7. Creare il primo account super_admin come descritto in `SETUP.md`.
8. Pubblicare il Worker con `npm run build`.

La procedura passo per passo, inclusa la generazione dell'hash Argon2id della password iniziale, è in `SETUP.md`.

## Script npm

- `npm run dev`: avvia il server di sviluppo Astro.
- `npm run build`: esegue lo script `scripts/build.mjs` che produce la build di produzione.
- `npm run preview`: anteprima locale della build.
- `npm run check`: controllo tipi Astro.
- `npm run typecheck`: controllo tipi TypeScript con `tsc --noEmit`.
- `npm run lint:unicode`: verifica l'assenza di em dash, en dash, emoji e virgolette tipografiche.
- `npm run lint:vincoli`: verifica vincoli globali di progetto su caratteri non ammessi.
- `npm run lint:stretto`: lint strettissimo su apostrofi, `as any`, `console.log`, `eval`, `Math.random`, `@ts-ignore`, TODO e secret hardcoded.
- `npm run lint`: esegue in sequenza `lint:unicode`, `lint:vincoli` e `lint:stretto`.
- `npm test`: esegue i test con Vitest in modalità run.
- `npm run test:watch`: esegue i test in watch mode.
- `npm run test:coverage`: esegue i test con coverage.
- `npm run test:ui`: interfaccia web di Vitest.

## Sviluppo locale

```bash
npm install
cp .env.example .dev.vars   # crea .dev.vars con i valori di esempio
npm run dev
```

Il file `.dev.vars` contiene le 8 variabili d'ambiente in chiaro per il solo uso locale. Non va mai committato. In sviluppo locale il runtime Cloudflare è accessibile tramite `platformProxy` dell'adapter.

## Contatti

Autore e manutentore: Fabio Tempera.
Email: fabiot2801@gmail.com
