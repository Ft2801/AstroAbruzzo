# SECURITY

Documento di sicurezza del portale AstroAbruzzo. Descrive le misure attive per area, la tabella `media_uploads`, le variabili ambiente sensibili, i cron job, il monitoraggio dei CVE di Astro 5.x, le responsabilità dell'amministratore e le modalità di segnalazione.

## Misure di sicurezza per area

### Autenticazione e sessioni

- Hashing password con Argon2id via @node-rs/argon2, parametri: memoria 64 MB, 3 iterazioni, parallelism 1, output 32 byte. Conformi alle raccomandazioni OWASP.
- Token di sessione generati con crypto.getRandomValues su 32 byte, codificati in hex a 64 caratteri.
- Il token grezzo è memorizzato solo nel cookie del client. Nel database viene salvato esclusivamente SHA-256(token), mai il token in chiaro.
- Cookie di sessione con flag HttpOnly, Secure, SameSite=Strict, Path=/, durata 30 giorni.
- Eliminazione automatica della sessione alla scadenza, sia lato middleware che tramite cron job quotidiano.
- Cambio password obbligatorio al primo accesso per i nuovi account: la colonna `password_cambiata` su `account` parte da 0 e il middleware reindirizza a `/account/cambia-password` fino al completamento.
- Account demo id 999 disabilitato automaticamente in produzione: il middleware invalida la sessione se l'account risulta attivo con `AMBIENTE=produzione`.
- Login con risposta uniforme su credenziali errate, email non registrata e account disattivato: l'endpoint ritorna sempre `CREDENZIALI_NON_VALIDE` per non rivelare al client lo stato dell'account. La verifica Argon2id viene sempre eseguita, anche su email inesistenti, utilizzando un hash fittizio valido per mantenere tempi di risposta uniformi (mitigazione timing attack).
- Protezione self-disable: un super_admin non può disattivare o declassare il proprio account per evitare di lasciare il sistema senza amministratore operativo.

### Protezione CSRF

- Verifica degli header Origin e Referer su tutti i metodi state-changing: POST, PUT, PATCH, DELETE.
- L'host atteso per il confronto è `context.url.host`, derivato dal runtime Cloudflare, invece dell'header `Host` che è client-controllabile.
- Richieste senza entrambi gli header vengono rifiutate con 403.
- Header non validi come URL malformati vengono trattati come non attendibili con 403.
- Gli endpoint `/api/cron/*` sono esclusi dalla verifica CSRF perché invocati da scheduler esterni con solo header Authorization.
- Difesa in aggiunta al cookie SameSite=Strict, non in sostituzione.

### Header di sicurezza

- `Content-Security-Policy`: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' https://challenges.cloudflare.com.
- La CSP non include `unsafe-inline` per gli script: tutti gli script client-side sono bundle esterni.
- `Strict-Transport-Security`: max-age=63072000; includeSubDomains.
- `X-Content-Type-Options`: nosniff.
- `X-Frame-Options`: DENY.
- `Referrer-Policy`: strict-origin-when-cross-origin.
- `Permissions-Policy`: camera=(), microphone=(), geolocation=().

### Accessibilità WCAG

- Il design system in `src/styles/design-system.css` definisce una palette cromatica con contrasto verificato WCAG AA su ogni combinazione testo/sfondo.
- `--colore-testo-disabilitato` ha contrasto ~5.4:1 su sfondo scuro, conforme al limite WCAG AA di 4.5:1 per testo normale.
- Le variabili CSS usate nei componenti devono essere sempre definite in `:root` del design system: riferimenti a variabili inesistenti causano fallback silente ai valori iniziali CSS (sfondo trasparente, bordi 0, ecc.), rompendo il rendering visivo.
- Le pagine pubbliche includono `salta-al-contenuto` per accessibilità da tastiera, `aria-current="page"` sulla navigazione attiva, `role="alert"` per i messaggi di errore.
- I form di ricerca usano `role="dialog"` con `aria-modal="true"` e `aria-label` esplicito sull'input.
- Tutti i campi input nei form pubblici hanno `aria-label` o `<label for>` associato.
- Le animazioni e lo scroll fluido rispettano `prefers-reduced-motion: reduce` sia nel design system CSS sia nell'inizializzazione di Lenis.

### Upload media su R2

- Endpoint `POST /api/media/upload` con autenticazione obbligatoria, tranne la categoria `logo_gruppo` accessibile agli anonimi per l'iscrizione pubblica.
- Per gli upload anonimi di `logo_gruppo` è obbligatorio il token Cloudflare Turnstile nel campo `token_turnstile` del `FormData`. Il componente `UploadImmagine.svelte` riceve il token come prop `tokenTurnstile` dal componente padre (es. `FormIscrizioneGruppo.svelte`) e lo inoltra al server.
- Limite dimensione 15 MB per gli utenti autenticati, 2 MB per gli upload anonimi.
- Pre-check su `Content-Length` per evitare memory exhaustion prima di leggere il corpo.
- Validazione magic bytes dei primi 12 byte del file: sono ammessi JPEG, PNG, WebP e GIF.
- Validazione magic bytes lato client nel componente `UploadImmagine.svelte` come difesa aggiuntiva al MIME type del browser, che è basato sull'estensione e non è affidabile.
- Verifica di coerenza tra estensione del filename e magic bytes rilevati. Sono accettate entrambe le estensioni `.jpg` e `.jpeg` per i file JPEG.
- Le chiavi R2 sono generate dal server con prefisso per categoria, anno, mese e UUID, con estensione canonica (.jpg per i JPEG): nessuna chiave è mai accettata dal client senza validazione.
- Validazione server-side delle chiavi R2 fornite dal client in `src/lib/validazione-media.ts`: prefisso per categoria, lunghezza massima 300 caratteri, regex sui caratteri ammessi.
- Rate limiting in-memory sugli upload anonimi: 5 upload per IP in 1 ora.
- Verifica Turnstile obbligatoria sugli upload anonimi del logo gruppo con timeout di 5 secondi per evitare richieste appese all'API Cloudflare.
- Tracciamento ownership nella tabella `media_uploads`: per gli upload anonimi `id_uploader` è NULL e il trigger di ownership su `gruppi` verifica solo la categoria, non l'uploader.
- Cleanup automatico dell'oggetto R2 in caso di fallimento della registrazione su `media_uploads`: l'endpoint restituisce 500 e rimuove l'oggetto appena caricato per evitare orfani non tracciati.

### Rate limiting

- Sul login: 5 tentativi falliti per IP in 15 minuti, blocco di 15 minuti al superamento.
- Sull'upload anonimo: 5 upload per IP in 1 ora.
- Implementazione in-memory tramite Map per-istanza Worker. Documentata come limite architetturale: il piano gratuito Cloudflare non offre storage condiviso tra istanze senza KV o Durable Objects a pagamento. Per rate limiting persistente e robusto serve KV o Durable Objects.

### Email

- Invio tramite API REST di Resend direttamente con fetch, senza SDK.
- Sanificazione CRLF e null byte negli header `from`, `to` e `subject` per prevenire injection SMTP.
- Validazione server-side del destinatario con regex e limite 254 caratteri (RFC 5321): rifiuto di virgole, punti e virgola e altri caratteri che potrebbero innescare recipient injection verso il provider SMTP.
- Escape HTML in tutti i template per prevenire XSS nei client email.
- Troncamento dell'oggetto a 200 caratteri per rispettare i limiti dei client email.
- Funzioni fire-and-forget: gli errori di invio sono loggati ma non bloccano le operazioni critiche.
- La variabile `SITO_DOMINIO` è validata con regex whitelist su schema, host e path: devono iniziare con `http://` o `https://` seguiti da un host con caratteri sicuri. In caso di mal configurazione ricade sul default sicuro `https://astroabruzzo.it`. Questa validazione stringa previene injection di attributi HTML nei template dei link.

### Servenza media da R2

- I file pubblici (loghi gruppo, fotografie approvate, immagini inline in articoli approvati) sono serviti con `Cache-Control: public, max-age=31536000, immutable` per massimizzare la cache condivisa tra proxy e CDN.
- I file privati (fotografie non approvate, immagini inline in articoli non approvati) sono serviti con `Cache-Control: private, max-age=0, no-store` per impedire che un proxy intermedio memorizzi contenuti visibili solo al proprietario o al moderatore.
- Validazione delle chiavi R2 con regex whitelist (caratteri ammessi + estensioni permesse) per prevenire path traversal e accesso a file arbitrari.
- I file SVG sono serviti con `Content-Disposition: attachment` e `Content-Security-Policy: default-src 'none'` per neutralizzare eventuali script embedded.
- Bypass di proprietà per `super_admin` e per `moderatore_gruppo`/`referente_principale` sul proprio gruppo, oltre all'accesso diretto del proprietario del file.

### Database D1

- Account mai cancellati fisicamente: la disattivazione avviene tramite `stato = 'disattivato'`, nome e cognome restano per la paternità dei contenuti.
- Vincolo `ON DELETE RESTRICT` tra account e gruppi: non è possibile cancellare un gruppo con account associati.
- Trigger SQL di ownership sulle chiavi R2 referenziate in `fotografie`, `gruppi` e `immagini_inline`.
- Indici su email account, ruolo, id_gruppo, scadenza sessioni e chiavi R2.
- Migrazioni numerate e applicate in ordine, da 0000 a 0013.

### Build demo GitHub Pages

- La build statica per GitHub Pages usa dati mock e D1/R2 simulati.
- Guard di configurazione nel middleware: se `GITHUB_PAGES=true` e `AMBIENTE=produzione` sono attivi insieme, il Worker rifiuta di avviarsi con errore 500 e codice `CONFIGURAZIONE_NON_VALIDA`. La combinazione assegnerebbe l'account super_admin fittizio a tutte le richieste.

## Tabella media_uploads

La tabella `media_uploads`, introdotta dalla migrazione 0012, traccia l'ownership di ogni oggetto caricato su R2. Lo scopo è consentire la verifica che una chiave R2 referenziata in `fotografie`, `gruppi` o `immagini_inline` appartenga effettivamente all'utente che la usa.

Schema:

| Colonna | Tipo | Descrizione |
|---|---|---|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | Identificativo del record. |
| `chiave_r2` | TEXT NOT NULL UNIQUE | Chiave dell'oggetto R2, univoca. |
| `id_uploader` | INTEGER (nullable) | Id dell'account che ha caricato l'oggetto. Vale NULL per gli upload anonimi del logo gruppo. Il vincolo di chiave esterna verso `account(id)` non si applica quando il valore è NULL. |
| `categoria` | TEXT NOT NULL | Una tra `logo_gruppo`, `fotografia`, `immagine_inline`. Vincolata da CHECK. |
| `caricato_il` | TEXT NOT NULL | Timestamp di caricamento, default `datetime('now')`. |

Indici:

- Indice univoco automatico su `chiave_r2` (dichiarazione `UNIQUE` in tabella).
- `idx_media_uploads_uploader` su `id_uploader`.

Vincolo di chiave esterna su `id_uploader` verso `account(id)`.

Trigger di ownership che fanno capo a `media_uploads`:

- `trg_fotografie_chiave_r2_ownership`: su INSERT di `fotografie`, verifica che la `chiave_r2` esista in `media_uploads` con `id_uploader` uguale all'autore della fotografia e categoria `fotografia`.
- `trg_gruppi_logo_chiave_r2_ownership`: su INSERT di `gruppi`, verifica che `logo_chiave_r2` esista in `media_uploads` con categoria `logo_gruppo`.
- `trg_gruppi_logo_chiave_r2_ownership_update`: su UPDATE di `logo_chiave_r2` su `gruppi`, stessa verifica.
- `trg_immagini_inline_chiave_r2_ownership`: su INSERT di `immagini_inline`, verifica che `chiave_r2` esista in `media_uploads` con categoria `immagine_inline`.

La tabella è anche usata dal cron job di pulizia dei media orfani.

## Variabili ambiente

Le 8 variabili ambiente sono tipizzate in `src/env.d.ts`. La classificazione di sensibilità:

| Variabile | Sensibilità | Note |
|---|---|---|
| `AMBIENTE` | Bassa | Valore tra `sviluppo` e `produzione`. Può stare in `wrangler.toml` sotto `[vars]`. |
| `SITO_DOMINIO` | Bassa | URL pubblico del sito. Può stare in `wrangler.toml` sotto `[vars]`. |
| `SUPER_ADMIN_EMAIL` | Media | Indirizzo del super_admin. Impostare come secret. |
| `EMAIL_MITTENTE` | Media | Mittente verificato su Resend. Impostare come secret. |
| `TURNSTILE_SITE_KEY` | Bassa | Chiave pubblica. Può stare in `wrangler.toml`. |
| `TURNSTILE_SECRET_KEY` | Alta | Secret di verifica. Impostare con `npx wrangler secret put`. |
| `RESEND_API_KEY` | Alta | Chiave API Resend. Impostare con `npx wrangler secret put`. |
| `CRON_SECRET` | Alta | Secret condiviso con i cron endpoint. Impostare con `npx wrangler secret put`. |

Regole:

- Le secret non vanno mai committate nel repository, né in `wrangler.toml` né in altri file.
- Il file `.dev.vars` per lo sviluppo locale non va mai committato: è già in `.gitignore`.
- Il `lint:stretto` rileva pattern di secret hardcoded nei sorgenti e fallisce la build se presenti.
- Il secret `CRON_SECRET` deve essere una stringa non vuota. Se non configurato, i cron endpoint rifiutano qualsiasi richiesta con 403.

## Cron job

Il file `wrangler.toml` configura un cron trigger quotidiano alle ore 03:00 UTC con la voce `crons = ["0 3 * * *"]`.

Endpoint cron:

- `POST /api/cron/pulizia-sessioni`: elimina da `sessioni` le righe con `scade_il <= datetime('now')`. Restituisce il numero di righe cancellate.
- `POST /api/cron/pulizia-media-orfani`: seleziona le chiavi R2 in `media_uploads` non referenziate in `fotografie`, `gruppi` e `immagini_inline` e caricate da più di 7 giorni. Per ogni chiave cancella l'oggetto R2 e il record `media_uploads` (solo se la cancellazione R2 è andata a buon fine o l'oggetto risultava già assente, per evitare orfani permanenti). Restituisce il conteggio degli oggetti cancellati.

Routing del cron trigger agli endpoint HTTP: il cron trigger di Cloudflare invoca l'evento `scheduled` del Worker. Per eseguire la pulizia automatica, occorre configurare un scheduler esterno (GitHub Actions schedulato, cron di sistema, o un Worker separato con handler `scheduled`) che esegua una `POST` verso entrambi gli endpoint con l'header `Authorization: Bearer <CRON_SECRET>`. In alternativa, gli endpoint possono essere invocati manualmente con `curl -X POST -H "Authorization: Bearer <CRON_SECRET>" https://<dominio>/api/cron/pulizia-sessioni`. La logica di pulizia è centralizzata negli endpoint HTTP perché siano testabili singolarmente e riusabili da qualsiasi scheduler.

Protezione dei cron endpoint:

- Accettano solo richieste POST. Il cron trigger deve invocare l'URL con metodo POST per evitare prefetch o cache intermedia.
- Richiedono l'header `Authorization: Bearer <CRON_SECRET>`.
- Il confronto del secret usa un algoritmo a tempo costante in `confrontaTempoCostante`, che previene timing attack byte-per-byte. L'implementazione accumula XOR dei byte e differenza di lunghezza in un unico ciclo sulla dimensione massima, senza short-circuit sulla lunghezza, per non rivelare la lunghezza del secret tramite timing.
- Se il secret non è configurato o la lunghezza dell'header non corrisponde, la richiesta è rifiutata con 403 e codice `ACCESSO_NEGATO`.
- I cron endpoint sono esclusi dalla verifica CSRF del middleware perché invocati da scheduler esterni senza header Origin o Referer.

## CVE Astro 5.x

Il progetto usa Astro 5.18.2 o superiore. Il monitoraggio dei CVE della serie 5.x avviene tramite:

- Sottoscrizione al feed di sicurezza di Astro e alla advisory database GitHub per il pacchetto `astro`.
- Controllo periodico di `npm audit` sulle dipendenze dirette e transitive.
- Aggiornamento tempestivo del pin di `astro` in `package.json` quando viene pubblicato un CVE che impatta il runtime SSR, l'adapter Cloudflare o il middleware.

In presenza di un CVE impattante, la procedura è:

1. Valutare l'impatto reale sul progetto, verificando se la vulnerabilità è raggiungibile dai flussi esposti.
2. Aggiornare Astro alla versione patchata.
3. Eseguire la suite di test con `npm test` e verificare che la coverage resti al 100%.
4. Eseguire `npm run lint` e `npx tsc --noEmit`.
5. Pubblicare una release patch incrementando la terza cifra di versione.
6. Documentare l'intervento in `CHANGELOG.md` sotto la sezione Sicurezza.

Non sono note vulnerabilità impattanti sulla versione 1.0.0.

## Responsabilità dell'amministratore

L'amministratore super_admin ha accesso totale al sistema. Le responsabilità di sicurezza sono:

- Gestire le credenziali del proprio account con password robusta e mai condivisa.
- Verificare l'identità dei referenti prima di approvare l'iscrizione di un nuovo gruppo.
- Moderare tempestivamente eventi, fotografie e articoli in coda per evitare la persistenza di contenuti non idonei.
- Creare gli account per i referenti e i moderatori dei gruppi e comunicare le password temporanee tramite canale separato dall'email.
- Disattivare gli account dei referenti che cessano il rapporto con il gruppo, mantenendo il record per la paternità dei contenuti.
- Non applicare mai la migrazione `0014_seed_dati_demo.sql` al database di produzione. La migrazione inserisce un account demo con hash documentato nel repository.
- Non impostare insieme `GITHUB_PAGES=true` e `AMBIENTE=produzione`: il middleware blocca la combinazione con errore 500.
- Conservare il `CRON_SECRET` in un gestore di password e condividerlo solo con il servizio che invoca i cron endpoint.
- Verificare periodicamente i log di Cloudflare per rilevare attività sospette sui cron endpoint e sugli endpoint di upload.
- Aggiornare tempestivamente le dipendenze quando viene pubblicato un CVE impattante.

## Segnalazione di vulnerabilità

Le vulnerabilità di sicurezza vanno segnalate via email a fabiot2801@gmail.com con oggetto `AstroAbruzzo - segnalazione sicurezza`.

Si chiede di:

- Non pubblicare la vulnerabilità prima che sia stata analizzata e risolta.
- Includere una descrizione del problema, i passaggi per riprodurlo e l'impatto stimato.
- Indicare eventuali mitigazioni proposte.

Riscontro: entro 72 ore dall'invio. L'intervento viene rilasciato come release patch e documentato in `CHANGELOG.md` sotto la sezione Sicurezza, con credito al segnalante se richiesto.
