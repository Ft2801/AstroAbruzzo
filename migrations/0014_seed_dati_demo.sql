-- Migrazione 0014: inserimento dati di test (demo) per lo sviluppo locale.
--
-- IMPORTANTE: questa migrazione è pensata per lo SVILUPPO LOCALE.
-- In produzione, applicare le migrazioni 0001-0009, 0011-0013 ma NON questa.
-- Il seed usa INSERT OR IGNORE per essere idempotente.
--
-- Per rigenerare l'hash della password admin con una password diversa:
--   node scripts/genera-hash.js "la-tua-password"
-- e sostituire il valore hash_password sotto.
--
-- NOTA sulle immagini demo: le chiavi R2 inserite (es. 'fotografie/2026/06/orione.webp',
-- 'loghi/2026/01/demo-gruppo-1.webp') NON corrispondono a oggetti reali nel bucket R2.
-- Per visualizzare le immagini nello sviluppo locale occorre:
--   1. Caricare i file reali nel bucket R2 locale con:
--        npx wrangler r2 object put astronomia-abruzzese-media/fotografie/2026/06/orione.webp --file=...
--   2. Oppure sostituire le chiavi R2 nel seed con URL relativi a /img/mock/fotoN.jpg
--      (file statici in public/img/mock/), come fatto per le foto demo del mock-db.
-- In assenza di file reali su R2, l'endpoint /media/[...chiave] restituisce 404
-- e le immagini risultano rotte nella UI. Il resto della pagina funziona comunque.

-- 0. Account Admin demo.
--    Password iniziale forte (26 caratteri, mista maiuscole/minuscole/cifre/speciali):
--      Astro$Abruzzo2026!DevAdmin
--    Hash Argon2id (m=65536, t=3, p=1, outputLen=32).
--
--    AVVISO DI SICUREZZA: cambiare la password immediatamente dopo l'installazione.
--    Il middleware forza il cambio password al primo accesso (password_cambiata = 0
--    impostato dalla migrazione 0012 dopo la creazione della colonna).
--    Inoltre il middleware e l'endpoint di login rifiutano qualsiasi
--    autenticazione di questo account quando AMBIENTE = 'produzione': se la
--    migrazione viene applicata per errore al database di produzione, l'account
--    resta inutilizzabile e l'amministratore legittimo deve crearne uno nuovo
--    tramite scripts/genera-hash.js + wrangler d1 execute.
--    Per rigenerare l'hash con una password diversa prima del deploy in produzione:
--      echo -n "la-tua-password-forte" | node scripts/genera-hash.js
--    e sostituire il valore hash_password sotto.
INSERT OR IGNORE INTO account (id, nome, cognome, email, hash_password, ruolo, id_gruppo, stato)
VALUES
(999, 'Admin', 'Demo', 'admin@astroabruzzo.it', '$argon2id$v=19$m=65536,t=3,p=1$m64obU6Pi1BrUAsUXwixKA$G8UWgkpwfY6ri3iWK8VDWGeQPj7scKcgBdeCTo6h7Qs', 'super_admin', NULL, 'attivo');

-- 1. Tracciamento ownership media per le chiavi R2 demo.
--    Va inserito PRIMA dei gruppi/fotografie/immagini_inline per soddisfare
--    i trigger di ownership introdotti dalla migrazione 0012.
--    Le chiavi qui registrate non corrispondono a oggetti reali nel bucket R2:
--    vedi la nota sulle immagini demo all'inizio del file.
INSERT OR IGNORE INTO media_uploads (chiave_r2, id_uploader, categoria)
VALUES
('loghi/2026/01/demo-gruppo-1.webp', NULL, 'logo_gruppo'),
('loghi/2026/01/demo-gruppo-2.webp', NULL, 'logo_gruppo'),
('fotografie/2026/06/orione.webp', 999, 'fotografia'),
('fotografie/2026/06/vialattea.webp', 999, 'fotografia'),
('inline/2026/06/congiunzione.webp', 999, 'immagine_inline'),
('inline/2026/06/vialattea-articolo.webp', 999, 'immagine_inline');

-- 2. Gruppi (id 1 e 2)
INSERT OR IGNORE INTO gruppi (id, nome, tipo, anno_fondazione, comune, provincia, indirizzo, sito_web, email, telefono, descrizione, stato, logo_chiave_r2)
VALUES
(1, 'Associazione Astrofili Aquilani', 'associazione', 1985, 'L''Aquila', 'AQ', 'Via Campo Imperatore 10', 'https://astroaquilani.example.it', 'gruppo1@example.it', '0862123456', 'Gruppo di astrofili attivo sul Gran Sasso d''Abruzzo dal 1985. Organizziamo serate osservative pubbliche e corsi di divulgazione astronomica.', 'approvato', 'loghi/2026/01/demo-gruppo-1.webp'),
(2, 'Osservatorio Astronomico d''Abruzzo', 'osservatorio', 2026, 'Teramo', 'TE', 'Contrada Collurania', 'https://oa-abruzzo.example.it', 'gruppo2@example.it', '0861210490', 'Osservatorio scientifico e centro di divulgazione.', 'approvato', 'loghi/2026/01/demo-gruppo-2.webp');

-- 3. Eventi
INSERT OR IGNORE INTO eventi (id, titolo, descrizione, data_inizio, data_fine, luogo, categoria, id_gruppo_organizzatore, id_creatore, stato_moderazione)
VALUES
(1, 'Serata osservativa Campo Imperatore', 'Osservazione del cielo stellato estivo con telescopi dell''associazione.', '2026-07-15 21:00:00', '2026-07-16 01:00:00', 'Campo Imperatore (AQ)', 'osservazione', 1, 999, 'approvato'),
(2, 'Conferenza: Il cielo dell''Abruzzo', 'Presentazione scientifica sulle caratteristiche del cielo buio della nostra regione.', '2026-08-20 18:00:00', NULL, 'Aula Magna Osservatorio Teramo', 'conferenza', 2, 999, 'approvato');

-- 4. Articoli. I segnaposto immagine inline usano chiavi con prefisso 'inline/'
--    coerenti con la categoria immagine_inline definita in src/types/media.ts.
--    Le date sono in formato SQLite 'YYYY-MM-DD HH:MM:SS' per coerenza con
--    datetime('now') usato dai DEFAULT delle migrazioni e dai confronti
--    lessicografici delle query SQL.
INSERT OR IGNORE INTO articoli (id, titolo, corpo, id_gruppo, id_autore, stato_moderazione, pubblicato_il)
VALUES
(1, 'La Grande Congiunzione Planetaria del 2026', 'Nel cielo estivo del 2026, assisteremo a una congiunzione eccezionale. L''evento sarà visibile ad occhio nudo da tutta la regione Abruzzo, in particolare dalle alture di Campo Imperatore. [[immagine:inline/2026/06/congiunzione.webp|La congiunzione planetaria del 2026]] Si consiglia l''uso di un piccolo binocolo per distinguere i dettagli dei dischi planetari.', 1, 999, 'approvato', '2026-06-15 21:00:00'),
(2, 'Guida Fotografica al Cielo del Gran Sasso', 'Il Gran Sasso offre uno dei cieli più bui d''Italia. In questa guida vedremo come fotografare la Via Lattea nel 2026 con attrezzatura base. [[immagine:inline/2026/06/vialattea-articolo.webp|La Via Lattea sopra il Gran Sasso]] Preparate il vostro treppiede e impostate tempi di esposizione intorno ai 15 secondi.', 1, 999, 'approvato', '2026-05-20 22:00:00');

-- 4b. Immagini inline collegate agli articoli demo (richieste dal trigger di
--     ownership e dalla query di visibilità pubblica in /media/[...chiave]).
INSERT OR IGNORE INTO immagini_inline (id_articolo, chiave_r2, didascalia)
VALUES
(1, 'inline/2026/06/congiunzione.webp', 'La congiunzione planetaria del 2026'),
(2, 'inline/2026/06/vialattea-articolo.webp', 'La Via Lattea sopra il Gran Sasso');

-- 5. Fotografie (chiavi R2 demo allineate con il prefisso categoria)
INSERT OR IGNORE INTO fotografie (id, titolo, id_gruppo, id_autore, chiave_r2, dati_acquisizione_json, didascalia, stato_moderazione, pubblicata_il)
VALUES
(1, 'Nebulosa di Orione (M42)', 1, 999, 'fotografie/2026/06/orione.webp', '{"strumento":"Telescopio Rifrattore 80mm","data_ripresa":"2026-01-15","luogo_ripresa":"Campo Imperatore","focale":"480mm","tempo_esposizione":"30x120s","iso":"800","numero_scatti":30,"sensore":"CMOS Dedicato","filtri":"L-Pro","elaborazione":"PixInsight"}', 'Uno scatto della splendida nebulosa di Orione effettuato a Gennaio 2026.', 'approvato', '2026-01-20 23:00:00'),
(2, 'Via Lattea sul Gran Sasso', 1, 999, 'fotografie/2026/06/vialattea.webp', '{"strumento":"Reflex Full Frame","data_ripresa":"2026-05-12","luogo_ripresa":"Rifugio Duca degli Abruzzi","focale":"14mm","tempo_esposizione":"15s","iso":"3200","numero_scatti":1,"sensore":"Sensore Reflex","filtri":"Nessuno","elaborazione":"Lightroom"}', 'La Via Lattea si innalza sopra il massiccio del Gran Sasso in una notte limpida.', 'approvato', '2026-05-15 22:00:00');
