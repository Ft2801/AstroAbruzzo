-- Migrazione 0012: Tabella media_uploads per tracciare ownership dei file R2
-- e colonna password_cambiata su account per il cambio password obbligatorio.
--
-- Tabella media_uploads: traccia chi ha caricato ogni oggetto R2 per permettere
-- la verifica di ownership quando un utente referenzia una chiave in
-- fotografie/articoli/gruppi. La colonna id_uploader è nullable per supportare
-- gli upload anonimi del logo gruppo durante l'iscrizione pubblica: in quel
-- caso id_uploader è NULL e il vincolo di chiave esterna non si applica.
--
-- Colonna password_cambiata: aggiunge il flag password_cambiata all'account.
-- Se 0, l'utente deve cambiare la password al primo accesso.

-- 1. Tabella media_uploads: traccia ownership degli oggetti R2
CREATE TABLE IF NOT EXISTS media_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chiave_r2 TEXT NOT NULL UNIQUE,
  id_uploader INTEGER,
  categoria TEXT NOT NULL CHECK (categoria IN ('logo_gruppo', 'fotografia', 'immagine_inline')),
  caricato_il TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (id_uploader) REFERENCES account (id)
);

CREATE INDEX IF NOT EXISTS idx_media_uploads_uploader ON media_uploads (id_uploader);

-- 2. Colonna password_cambiata su account (default 0 = deve cambiare)
-- SQLite non supporta ADD COLUMN con CHECK direttamente, usiamo ALTER TABLE.
-- Il default è 0 (false): i nuovi account devono cambiare la password.
-- Per gli account esistenti (già creati prima di questa migrazione),
-- impostiamo password_cambiata = 1 per non forzare il cambio retroattivo.
ALTER TABLE account ADD COLUMN password_cambiata INTEGER NOT NULL DEFAULT 0 CHECK (password_cambiata IN (0, 1));

-- Imposta password_cambiata = 1 per tutti gli account esistenti
-- (non forziamo il cambio password retroattivo su account già in uso),
-- tranne per l'account demo id=999 che deve cambiare la password al primo
-- accesso (vedi migrazione 0014_seed_dati_demo.sql).
UPDATE account SET password_cambiata = 1 WHERE password_cambiata = 0 AND id != 999;

-- 3. Trigger per verificare ownership delle chiavi R2 in fotografie
-- Verifica che la chiave_r2 esista in media_uploads con id_uploader = id_autore
-- della fotografia. Se non esiste, blocca l'inserimento.
CREATE TRIGGER IF NOT EXISTS trg_fotografie_chiave_r2_ownership
BEFORE INSERT ON fotografie
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM media_uploads
  WHERE chiave_r2 = NEW.chiave_r2
  AND id_uploader = NEW.id_autore
  AND categoria = 'fotografia'
)
BEGIN
  SELECT RAISE(ABORT, 'chiave_r2 non appartiene all''autore o categoria errata');
END;

-- 4. Trigger per verificare ownership delle chiavi R2 in gruppi (logo)
CREATE TRIGGER IF NOT EXISTS trg_gruppi_logo_chiave_r2_ownership
BEFORE INSERT ON gruppi
FOR EACH ROW
WHEN NEW.logo_chiave_r2 IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM media_uploads
    WHERE chiave_r2 = NEW.logo_chiave_r2
    AND categoria = 'logo_gruppo'
  )
BEGIN
  SELECT RAISE(ABORT, 'logo_chiave_r2 non trovato in media_uploads con categoria logo_gruppo');
END;

-- 5. Trigger per verificare ownership delle chiavi R2 in gruppi su UPDATE
CREATE TRIGGER IF NOT EXISTS trg_gruppi_logo_chiave_r2_ownership_update
BEFORE UPDATE OF logo_chiave_r2 ON gruppi
FOR EACH ROW
WHEN NEW.logo_chiave_r2 IS NOT NULL
  AND NEW.logo_chiave_r2 != OLD.logo_chiave_r2
  AND NOT EXISTS (
    SELECT 1 FROM media_uploads
    WHERE chiave_r2 = NEW.logo_chiave_r2
    AND categoria = 'logo_gruppo'
  )
BEGIN
  SELECT RAISE(ABORT, 'logo_chiave_r2 non trovato in media_uploads con categoria logo_gruppo');
END;

-- 6. Trigger per verificare ownership delle chiavi R2 in immagini_inline
-- Garantisce che ogni chiave_r2 referenziata in immagini_inline esista in
-- media_uploads con categoria 'immagine_inline'. Difesa in profondità che
-- integra la validazione applicativa in src/pages/api/articoli/index.ts.
CREATE TRIGGER IF NOT EXISTS trg_immagini_inline_chiave_r2_ownership
BEFORE INSERT ON immagini_inline
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM media_uploads
  WHERE chiave_r2 = NEW.chiave_r2
  AND categoria = 'immagine_inline'
)
BEGIN
  SELECT RAISE(ABORT, 'chiave_r2 non trovata in media_uploads con categoria immagine_inline');
END;
