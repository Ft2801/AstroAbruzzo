# SETUP

Guida all'installazione, configurazione e deploy del portale AstroAbruzzo. La procedura parte dai prerequisiti e arriva al deploy su Cloudflare Workers con il primo super_admin configurato.

## Prerequisiti

- Node.js 22 o superiore installato.
- Wrangler 4 installato come dipendenza dev (incluso in `npm install`) o globale.
- Un account Cloudflare con Workers, D1 e R2 abilitati.
- Un account Resend con un dominio verificato per l'invio delle email.
- Site key e secret key di Cloudflare Turnstile create sulla dashboard.
- Git per clonare il repository.

## Installazione

```bash
git clone https://github.com/Ft2801/AstroAbruzzo.git
cd AstroAbruzzo
npm install
```

Le dipendenze principali installate:

- `astro` 5.18.2 o superiore.
- `@astrojs/cloudflare`, `@astrojs/svelte`, `@astrojs/check`.
- `svelte` 5.
- `@node-rs/argon2` per l'hashing password.
- `gsap` e `lenis` per le animazioni client-side.
- Dev: `typescript` 5, `vitest` 3, `@vitest/coverage-v8`, `@vitest/ui`, `happy-dom`, `wrangler` 4, `@cloudflare/workers-types`.

## Font

Il progetto usa il font Montserrat, incluso localmente in `src/fonts/`:

- `Montserrat-VariableFont_wght.ttf`: variabile regolare.
- `Montserrat-Italic-VariableFont_wght.ttf`: variabile corsivo.

I font sono caricati dal design system in `src/styles/design-system.css` tramite `@font-face` con `font-display: swap`. Non è richiesta alcuna dipendenza esterna: i file sono committati nel repository.

## D1 e R2

### Database D1

Creare il database D1 con nome `astronomia-abruzzese-db`:

```bash
npx wrangler d1 create astronomia-abruzzese-db
```

Il comando restituisce l'ID del database. Aggiornare `wrangler.toml` con il binding (sostituire il valore placeholder `database_id` già presente):

```toml
[[d1_databases]]
binding = "DB"
database_name = "astronomia-abruzzese-db"
database_id = "<id restituito dal comando>"
```

Il `wrangler.toml` distribuito contiene un placeholder `database_id = "<inserire-id-da-wrangler-d1-create>"`: va sostituito con l'ID reale prima del deploy di produzione. Senza `database_id`, `wrangler deploy` non riesce a collegare il binding D1 al database reale.

### Bucket R2

Creare il bucket R2 con nome `astronomia-abruzzese-media`:

```bash
npx wrangler r2 bucket create astronomia-abruzzese-media
```

Il binding in `wrangler.toml` è già configurato:

```toml
[[r2_buckets]]
binding = "MEDIA"
bucket_name = "astronomia-abruzzese-media"
```

## File .dev.vars

Il file `.dev.vars` contiene le 8 variabili d'ambiente in chiaro per il solo sviluppo locale. Non va mai committato: è già escluso da `.gitignore`.

Creare il file `.dev.vars` nella radice del progetto con il seguente contenuto, sostituendo i valori segnaposto:

```
AMBIENTE=sviluppo
SUPER_ADMIN_EMAIL=tuo.email@dominio.it
RESEND_API_KEY=re_xxxxxxxxxxxxxxxxxxxx
EMAIL_MITTENTE=AstroAbruzzo <noreply@tuodominio.it>
TURNSTILE_SITE_KEY=0x4AAAAAAAA_xxxxxxxxxxxx
TURNSTILE_SECRET_KEY=0x4AAAAAA_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
CRON_SECRET=stringa-casuale-lunga-e-non-indovinabile
SITO_DOMINIO=https://astroabruzzo.it
```

Per la build di produzione, le variabili non sensibili come `AMBIENTE` e `SITO_DOMINIO` possono stare in `wrangler.toml` sotto `[vars]`. Le secret vanno impostate tramite `npx wrangler secret put NOME`:

```bash
npx wrangler secret put SUPER_ADMIN_EMAIL
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_MITTENTE
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put CRON_SECRET
```

Il site key di Turnstile può stare in `wrangler.toml` sotto `[vars]` perché è pubblica.

## Migrazioni SQL

Il progetto ha 14 migrazioni SQL numerate da 0000 a 0013 nella cartella `migrations/`:

| File | Contenuto |
|---|---|
| `0000_test_connessione.sql` | Test di connessione al database. |
| `0001_gruppi.sql` | Tabella `gruppi` con stati e tipi. |
| `0002_account.sql` | Tabella `account` con ruoli e stati. |
| `0003_sessioni.sql` | Tabella `sessioni` con scadenza. |
| `0004_eventi.sql` | Tabella `eventi`. |
| `0005_articoli.sql` | Tabella `articoli`. |
| `0006_immagini_inline.sql` | Tabella `immagini_inline`. |
| `0007_fotografie.sql` | Tabella `fotografie`. |
| `0008_log_moderazione.sql` | Tabella `log_moderazione`. |
| `0009_seed_super_admin.sql` | Istruzioni per il primo super_admin (migrazione documentativa). |
| `0011_indici_e_vincoli.sql` | Indici e vincoli aggiuntivi. |
| `0012_media_uploads_e_password_cambiata.sql` | Tabella `media_uploads` e colonna `password_cambiata` su `account`. |
| `0013_unique_logo_gruppo.sql` | Vincolo di univocità sul `logo_chiave_r2` del gruppo. |
| `0014_seed_dati_demo.sql` | Dati demo e account demo id 999. Da applicare solo in sviluppo. |

Applicare le migrazioni in ordine sul database remoto:

```bash
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0000_test_connessione.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0001_gruppi.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0002_account.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0003_sessioni.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0004_eventi.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0005_articoli.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0006_immagini_inline.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0007_fotografie.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0008_log_moderazione.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0009_seed_super_admin.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0011_indici_e_vincoli.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0012_media_uploads_e_password_cambiata.sql
npx wrangler d1 execute astronomia-abruzzese-db --remote --file migrations/0013_unique_logo_gruppo.sql
```

La migrazione `0014_seed_dati_demo.sql` non va applicata al database di produzione: inserisce l'account demo id 999 con hash documentato nel repository. In sviluppo locale può essere applicata per popolare il database con dati di esempio:

```bash
npx wrangler d1 execute astronomia-abruzzese-db --local --file migrations/0014_seed_dati_demo.sql
```

La migrazione 0014 è idempotente (usa `INSERT OR IGNORE`) e inserisce le righe in `media_uploads` per le chiavi R2 referenziate dai gruppi, dalle fotografie e dalle immagini inline demo. Questo la rende compatibile con i trigger di ownership introdotti dalla migrazione 0012, venendo applicata dopo di essa. In caso di re-seeding completo, è sufficiente ripetere il comando sopra senza dover resettare il DB.

Le migrazioni non vanno mai modificate dopo l'applicazione in produzione: creare sempre una nuova migrazione con il prossimo numero disponibile.

## Build e deploy

### Build locale

```bash
npm run build
```

Lo script `scripts/build.mjs` produce la build di produzione in `dist/`. Include un recovery idempotente per interruzioni della build, con ripristino delle cartelle temporanee `.api-temp` e `.media-temp`.

### Build demo per GitHub Pages

Per produrre la build statica demo con dati mock:

```bash
GITHUB_PAGES=true npm run build
```

Il flag `GITHUB_PAGES=true` attiva la modalità statica di Astro, disabilita l'adapter Cloudflare e imposta il base path `/AstroAbruzzo`. Il middleware inietta D1 e R2 simulati e un account super_admin fittizio per la navigazione demo. La combinazione `GITHUB_PAGES=true` con `AMBIENTE=produzione` è bloccata dal middleware con errore 500.

### Deploy su Cloudflare

Prima del primo deploy di produzione, impostare `AMBIENTE=produzione` in `wrangler.toml` (sotto `[vars]`) oppure tramite `npx wrangler secret put AMBIENTE`. Il valore predefinito `sviluppo` in `wrangler.toml` va usato solo in locale: in produzione l'impostazione corretta è `produzione` perché attiva i controlli di sicurezza (blocco dell'account demo id=999, blocco della build GitHub Pages combinata con produzione, ecc.).

```bash
npm run build
npx wrangler deploy
```

In alternativa, collegare il repository a Cloudflare Pages per il deploy automatico a ogni push.

### Anteprima locale

```bash
npm run preview
```

## Turnstile

Cloudflare Turnstile protegge i form pubblici, in particolare l'upload anonimo del logo del gruppo in fase di iscrizione.

1. Creare un widget Turnstile sulla dashboard Cloudflare con modalità `Managed` o `Invisible`.
2. Annotare la site key (pubblica) e la secret key (privata).
3. Impostare `TURNSTILE_SITE_KEY` in `wrangler.toml` sotto `[vars]` o in `.dev.vars`.
4. Impostare `TURNSTILE_SECRET_KEY` come secret con `npx wrangler secret put TURNSTILE_SECRET_KEY`.
5. Il client include il widget tramite lo script `https://challenges.cloudflare.com/turnstile/v0/api.js` e il token `cf-turnstile-response` viene inviato al server.
6. La verifica server-side avviene in `src/lib/turnstile.ts` tramite POST a `https://challenges.cloudflare.com/turnstile/v0/siteverify`.

La Content-Security-Policy del middleware include `https://challenges.cloudflare.com` in `script-src` e `frame-src` per consentire il caricamento del widget.

## Resend

Resend invia le email transazionali: notifica di nuova iscrizione gruppo al super_admin, notifica di approvazione o rifiuto al referente, e analoghe per eventi, fotografie e articoli, più le credenziali dei nuovi account.

1. Creare un account su Resend.
2. Verificare un dominio mittente sulla dashboard Resend.
3. Generare una API key.
4. Impostare `RESEND_API_KEY` come secret con `npx wrangler secret put RESEND_API_KEY`.
5. Impostare `EMAIL_MITTENTE` come secret con `npx wrangler secret put EMAIL_MITTENTE`, nel formato `Nome <noreply@tuodominio.it>`.
6. Impostare `SUPER_ADMIN_EMAIL` come secret con `npx wrangler secret put SUPER_ADMIN_EMAIL`, indirizzo a cui arrivano le notifiche di nuova iscrizione.
7. Impostare `SITO_DOMINIO` con l'URL pubblico del sito, usato per comporre i link nelle email.

L'invio avviene in `src/lib/email.ts` tramite fetch diretta a `https://api.resend.com/emails`. Le funzioni sono fire-and-forget: gli errori vengono loggati ma non bloccano le operazioni. Il piano gratuito Resend permette 3000 email al mese con un dominio verificato.

## Primo super_admin

Il primo account super_admin va creato manualmente sul database di produzione.

1. Generare l'hash Argon2id della password iniziale con lo script interattivo:

```bash
node scripts/genera-hash.js
```

Lo script chiede la password da terminale senza visualizzarla. In alternativa, per automazione sicura:

```bash
echo -n "la-tua-password-sicura" | node scripts/genera-hash.js
```

Evitare la modalità con argomento CLI: la password sarebbe visibile in `ps aux` e nella cronologia della shell.

2. Inserire il record nel database remoto:

```bash
npx wrangler d1 execute astronomia-abruzzese-db --remote --command \
  "INSERT INTO account (nome, cognome, email, hash_password, ruolo, password_cambiata) \
   VALUES ('Nome', 'Cognome', 'email@dominio.it', 'HASH_QUI', 'super_admin', 1)"
```

Impostare `password_cambiata = 1` per il super_admin iniziale, così non viene forzato il cambio password al primo accesso. Per gli account creati successivamente dal pannello admin, `password_cambiata` parte da 0 e il middleware reindirizza a `/account/cambia-password` fino al completamento.

3. Verificare l'accesso al pannello admin su `/admin/account`.

## Lint e test

### Lint

```bash
npm run lint
```

Esegue in sequenza tre script:

- `lint:unicode`: verifica l'assenza di em dash, en dash, emoji, virgolette tipografiche e caratteri invisibili nei file dei sorgenti, migrazioni e script.
- `lint:vincoli`: verifica vincoli globali di progetto sui caratteri non ammessi.
- `lint:stretto`: lint strettissimo su apostrofi dritti, `as any`, `console.log`, `eval`, `Math.random` per token, `@ts-ignore`, TODO e secret hardcoded.

La build deve produrre zero violazioni.

### Typecheck

```bash
npm run typecheck
```

Esegue `tsc --noEmit` con la configurazione strict del progetto. La build deve produrre zero errori.

### Test

```bash
npm test
```

Esegue la suite di test con Vitest in modalità run. La suite contiene 1478 test distribuiti su 55 file, con coverage 100%. Le soglie minime configurate in `vitest.config.ts` sono: 98% su statements, 98% su branches, 100% su functions, 98% su lines.

Per la coverage completa:

```bash
npm run test:coverage
```

Per l'interfaccia web:

```bash
npm run test:ui
```

## Cron job

Il file `wrangler.toml` configura un cron trigger quotidiano alle ore 03:00 UTC:

```toml
[triggers]
crons = ["0 3 * * *"]
```

I due endpoint cron sono:

- `POST /api/cron/pulizia-sessioni`: elimina le sessioni scadute.
- `POST /api/cron/pulizia-media-orfani`: elimina gli oggetti R2 orfani più vecchi di 7 giorni.

Entrambi gli endpoint richiedono l'header `Authorization: Bearer <CRON_SECRET>`. Il secret `CRON_SECRET` va impostato con:

```bash
npx wrangler secret put CRON_SECRET
```

Il confronto del secret usa un algoritmo a tempo costante per prevenire timing attack. Se il secret non è configurato, gli endpoint rifiutano qualsiasi richiesta con 403.

Per testare manualmente i cron endpoint in locale:

```bash
curl -X POST http://localhost:4321/api/cron/pulizia-sessioni \
  -H "Authorization: Bearer <CRON_SECRET>"
```

## Verifica finale

Prima di considerare il setup completo:

1. `npm run lint` non deve produrre violazioni.
2. `npx tsc --noEmit` non deve produrre errori.
3. `npm test` deve passare con 1478 test e coverage 100%.
4. `npm run build` deve produrre la cartella `dist/` senza errori.
5. L'accesso al pannello admin con il super_admin deve funzionare.
6. La health check su `/api/health` deve rispondere 200.
