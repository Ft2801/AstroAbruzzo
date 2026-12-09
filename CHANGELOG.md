# CHANGELOG

Tutti i cambiamenti notevoli di questo progetto sono documentati in questo file.

Il formato è basato su [Keep a Changelog](https://keepachangelog.com/it/1.1.0/) e il progetto segue [Semantic Versioning](https://semver.org/lang/it/spec/v2.0.0.html).

## [1.0.0] - 2026-07-13

Prima release stabile del portale dei gruppi astronomici abruzzesi.

### Aggiunto

- Portale AstroAbruzzo con gestione gruppi, eventi, fotografie e articoli.
- Stack Astro 5 SSR con adapter Cloudflare, Svelte 5 e TypeScript 5 strict.
- Database Cloudflare D1 con 14 migrazioni SQL numerate da 0000 a 0013.
- Storage oggetti su Cloudflare R2 con validazione magic bytes e tracciamento ownership nella tabella `media_uploads`.
- Autenticazione con Argon2id via @node-rs/argon2, parametri conformi OWASP.
- Sessioni con token generato da crypto.getRandomValues, hash SHA-256 nel database, cookie HttpOnly Secure SameSite=Strict, durata 30 giorni.
- Tre ruoli account: super_admin, referente_principale, moderatore_gruppo.
- Cambio password obbligatorio al primo accesso con colonna `password_cambiata` su `account`.
- Pannello admin con code di moderation separate per gruppi, eventi, fotografie e articoli.
- Endpoint di esportazione admin in formato CSV.
- Ricerca full-text su gruppi, eventi, fotografie e articoli.
- Email transazionali tramite Resend con template per iscrizione gruppo, eventi, fotografie, articoli e account.
- Verifica anti-bot Cloudflare Turnstile sui form pubblici, in particolare sull'upload anonimo del logo gruppo.
- Rate limiting in-memory sul login: 5 tentativi falliti per IP in 15 minuti con blocco di 15 minuti.
- Rate limiting in-memory sugli upload anonimi: 5 upload per IP in 1 ora.
- Protezione CSRF su tutti i metodi state-changing tramite verifica Origin e Referer.
- Header di sicurezza: Content-Security-Policy senza `unsafe-inline` sugli script, HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy.
- Cron job quotidiano alle ore 03:00 UTC per la pulizia delle sessioni scadute e dei media orfani su R2.
- Cron endpoint protetti da `CRON_SECRET` con confronto a tempo costante per prevenire timing attack.
- Endpoint di health check su `/api/health`.
- Build statica per demo su GitHub Pages con dati mock e D1/R2 simulati.
- Font Montserrat variabile e corsivo inclusi in `src/fonts/`.
- Animazioni lente lato client con GSAP e scroll fluido con Lenis, con rispetto del`prefers-reduced-motion`.
- Design system con palette cromatica a contrasto verificato WCAG AA su ogni combinazione testo/sfondo.
- Suite di test con 1478 test distribuiti su 55 file, coverage 100%.
- Script di build `scripts/build.mjs` con recovery idempotente per interruzioni.
- Script di lint `lint:unicode`, `lint:vincoli` e `lint:stretto` per garantire coerenza tipografica e regole di sicurezza nel codice.
- Script `scripts/genera-hash.js` per generare l'hash Argon2id della password del primo super_admin.
- Validazione magic bytes lato client nel componente `UploadImmagine` come difesa in aggiunta al controllo MIME type del browser.
- Eventi custom `upload-immagine:success` e `upload-immagine:errore` emessi su `window` dal componente `UploadImmagine` per consentire l'integrazione con pagine Astro oltre che con componenti Svelte.
- Modulo condiviso `src/lib/auth/confronta-tempo-costante.ts` per il riuso del confronto a tempo costante tra endpoint cron senza accoppiamento diretto tra file di pagina.
- Tipo `MediaUpload` esposto da `src/types/media.ts` e `src/types/index.ts` per coerenza con le altre entità di dominio.
- Variabili di ambiente `GITHUB_PAGES` e `BASE_URL` dichiarate in `src/env.d.ts` per garantire type-safety negli accessi a `import.meta.env`.
- Limite difensivo di 50 immagini inline per articolo per prevenire escalation di query di verifica ownership.
- Log di moderazione per la revoca delle sessioni da parte del super_admin con azione `revoca_sessione`.
- Risposta 304 Not Modified sull'endpoint `/media/[...chiave]` quando il client invia un `If-None-Match` corrispondente all'ETag dell'oggetto R2.
- Timeout di 5 secondi sulla verifica server-side del token Turnstile per evitare richieste appese all'API Cloudflare.
- Validazione formato ISO 8601 sulle date di inizio e fine evento lato API per garantire coerenza con il trigger SQL di confronto stringa.
- Differenziazione degli errori di chiave esterna (404 `GRUPPO_NON_TROVATO`) rispetto ai vincoli UNIQUE (409) negli endpoint di creazione articolo, evento e fotografia.
- Normalizzazione del `BASE_URL` con rimozione dello slash finale in `require-auth.ts` per evitare doppi slash nei redirect quando è configurato un base path.

### Sicurezza

- Hashing password Argon2id con memoria 64 MB, 3 iterazioni, parallelism 1, output 32 byte.
- Token di sessione mai salvati in chiaro nel database, solo come SHA-256.
- Account demo id 999 disabilitato automaticamente in produzione dal middleware.
- Trigger SQL su `fotografie`, `gruppi` e `immagini_inline` per verificare l'ownership delle chiavi R2 referenziate.
- Vincolo di univocità sul `logo_chiave_r2` del gruppo, introdotto dalla migrazione 0013.
- Validazione server-side delle chiavi R2 con prefisso per categoria, lunghezza massima e regex sui caratteri ammessi.
- Sanificazione CRLF negli header email per prevenire injection SMTP.
- Escape HTML in tutti i template email per prevenire XSS.
- Guard di configurazione che blocca l'avvio del Worker se `GITHUB_PAGES=true` e `AMBIENTE=produzione` sono attivi insieme.
- Hash Argon2id fittizio valido utilizzato nel login per mantenere tempi di risposta uniformi tra account esistenti e inesistenti (mitigazione timing attack).
- Login con risposta uniforme su credenziali errate e account disattivato, per non rivelare lo stato dell'account al client.
- Protezione self-disable estesa: un super_admin non può disattivare o declassare sé stesso.
- Cache-Control `private, no-store` sui file privati serviti da `/media/[...chiave]`, `public, immutable` sui file pubblici.
- Cross-check tra estensione del filename e magic bytes con accettazione di entrambe le estensioni `.jpg` e `.jpeg` per i file JPEG.
- Paginazione difensiva con clamp di `perPagina` tra 1 e 200 e tiebreaker `id ASC` nell'ordinamento per evitare risultati non deterministici.
- Verifica CSRF basata su `context.url.host` (fonte autorevole del runtime) invece dell'header `Host` client-controllabile.
- Confronto a tempo costante implementato senza short-circuit sulla lunghezza: l'accumulatore combina XOR dei byte e differenza di lunghezza in un unico ciclo sulla dimensione massima, per non rivelare la lunghezza del secret tramite timing.
- Validazione server-side del destinatario email con regex e limite 254 caratteri, rifiuto di virgole e punti e virgola per prevenire recipient injection verso il provider SMTP.
- Sanificazione del mittente email con rimozione di CR, LF, TAB e null byte in aggiunta agli header soggetto e destinatario.
- Validazione stringa del `SITO_DOMINIO` con regex whitelist su schema, host e path per impedire injection di attributi HTML nei template email.
- Timeout di 5 secondi sulla fetch di verifica Turnstile per mitigare attacchi di amplificazione basati su risposte lente dell'API Cloudflare.
- Timeout di 5 secondi sulla fetch di invio email verso Resend per evitare richieste appese fino al timeout globale del Worker, con distinzione tra timeout e errori di rete nei log.
- Unificazione dei prefissi R2 per categoria in una singola mappa `PREFISSI_R2` esportata da `src/types/media.ts`, usata sia dalla generazione delle chiavi in `upload.ts` sia dalla validazione in `validazione-media.ts`, per garantire coerenza tra le due fasi ed eliminare la duplicazione della mappa.
- Rimozione del `<script is:inline>` dalla pagina di redirect `/dashboard` per garantire conformità alla CSP senza `unsafe-inline` sugli script.
- Comunicazione cross-boundary Astro->Svelte tramite eventi custom invece di callback serializzati per evitare perdita di riferimenti a funzione in fase di idratazione.
- Clamping difensivo dei parametri `limite` su tutte le query di tipo "ultimi N elementi" per evitare che `LIMIT -1` venga interpretato da SQLite come nessun limite.
- Cleanup automatico dei backup `.api-temp-bak*` e `.media-temp-bak*` in `scripts/build.mjs` per evitare accumulo di cartelle di recovery tra build successive.
- Gestione Ctrl+C e Ctrl+D in modalità raw di `scripts/genera-hash.js` per consentire interruzione pulita della lettura password.

### Accessibilità

- Ricerca globale con `role="dialog"`, `aria-modal="true"` e `aria-label` esplicito sull'input.
- Etichette `aria-label` su tutti i campi social del form di iscrizione gruppo.
- Etichette `<label>` esplicite sui campi nota dei form di moderazione admin.
- Supporto `prefers-reduced-motion` nel design system CSS e nell'inizializzazione di Lenis.
- Ruoli ARIA `status` e `alert` distinti per i messaggi di successo ed errore del form di cambio password.
- Disabilitazione del pulsante di submit dopo successo del cambio password per prevenire doppi invii durante la finestra di redirect.

### Documentazione

- `README.md` con panoramica, stack, struttura, variabili ambiente, sicurezza, setup e script npm.
- `SECURITY.md` con misure di sicurezza per area, tabella `media_uploads`, variabili ambiente, cron job, CVE Astro 5.x, responsabilità admin e segnalazioni.
- `SETUP.md` con prerequisiti, installazione, font, D1/R2, `.dev.vars`, 14 migrazioni, build e deploy, Turnstile, Resend, primo super_admin, lint, test e cron job.
- `CONTRIBUTING.md` con requisiti, setup, stile, testing, flusso PR, regole, struttura e supporto.

## Versioni precedenti

Nessuna release precedente. La 1.0.0 è la prima versione pubblica e stabile del progetto.

[1.0.0]: https://github.com/Ft2801/AstroAbruzzo/releases/tag/v1.0.0
