-- Migrazione 0011: indici mancanti e vincoli CHECK raccomandati dall'audit.
--
-- Questa migrazione è completamente idempotente: ogni statement usa
-- IF NOT EXISTS, quindi può essere riapplicata senza errori.
--
-- Contenuto:
--   1. Indici su id_autore (articoli, fotografie) e id_creatore (eventi)
--      per accelerare le JOIN frequenti.
--   2. UNIQUE INDEX su chiave_r2 (immagini_inline, fotografie) per
--      prevenire duplicati R2. Se esistono già record duplicati la
--      CREATE UNIQUE INDEX fallirà e la migrazione verrà abortita:
--      in tal caso i duplicati vanno bonificati manualmente prima di
--      riapplicare la migrazione. La SELECT di pre-check elenca gli
--      eventuali duplicati già presenti.
--   3. Indici cronologici su log_moderazione (creato_il e coppia
--      id_moderatore + creato_il) per accelerare le query storiche.
--   4. Indice su sessioni.scade_il per il cron job di pulizia
--      (idempotente: è già presente dalla migrazione 0003, la
--      CREATE è no-op grazie a IF NOT EXISTS).
--   5. Trigger CHECK per vincoli di integrità che SQLite non permette
--      di aggiungere a tabelle esistenti con ALTER TABLE:
--        - eventi: data_fine > data_inizio (insert + update)
--        - account: hash_password in formato Argon2id (insert + update)
--        - sessioni: id di almeno 64 caratteri (insert)
--        - articoli: coerenza pubblicato_il / stato_moderazione (update)
--        - fotografie: coerenza pubblicata_il / stato_moderazione (update)
--        - gruppi: anno_fondazione tra 1800 e anno corrente (insert + update)
--        - gruppi: provincia in AQ/TE/PE/CH (insert + update)

-- ============================================================================
-- Sezione 1: indici su id_autore / id_creatore per JOIN frequenti
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_articoli_id_autore   ON articoli   (id_autore);
CREATE INDEX IF NOT EXISTS idx_fotografie_id_autore ON fotografie (id_autore);
CREATE INDEX IF NOT EXISTS idx_eventi_id_creatore   ON eventi     (id_creatore);

-- ============================================================================
-- Sezione 2: UNIQUE INDEX su chiave_r2 per evitare duplicati R2
-- ============================================================================
-- NOTA: se esistono già record duplicati su chiave_r2, la CREATE UNIQUE
-- INDEX fallirà e la migrazione verrà abortita. Le SELECT di pre-check
-- sotto elencano gli eventuali duplicati già presenti (output informativo,
-- non bloccante di per sé): bonificarli manualmente prima di riapplicare.

-- Pre-check duplicati immagini_inline:
SELECT chiave_r2, COUNT(*) AS occorrenze
  FROM immagini_inline
 GROUP BY chiave_r2
HAVING COUNT(*) > 1;

-- Pre-check duplicati fotografie:
SELECT chiave_r2, COUNT(*) AS occorrenze
  FROM fotografie
 GROUP BY chiave_r2
HAVING COUNT(*) > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_immagini_inline_chiave_r2 ON immagini_inline (chiave_r2);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fotografie_chiave_r2      ON fotografie      (chiave_r2);

-- ============================================================================
-- Sezione 3: indici cronologici su log_moderazione
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_log_moderazione_creato_il       ON log_moderazione (creato_il);
CREATE INDEX IF NOT EXISTS idx_log_moderazione_moderatore_data ON log_moderazione (id_moderatore, creato_il);

-- ============================================================================
-- Sezione 4: indice su sessioni.scade_il per cron pulizia sessioni
-- ============================================================================
-- (L'indice è già presente dalla migrazione 0003; IF NOT EXISTS rende
-- lo statement idempotente e no-op.)

CREATE INDEX IF NOT EXISTS idx_sessioni_scade_il ON sessioni (scade_il);

-- ============================================================================
-- Sezione 5: trigger CHECK eventi.data_fine > data_inizio
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trg_eventi_data_fine_valida
BEFORE INSERT ON eventi
FOR EACH ROW
WHEN NEW.data_fine IS NOT NULL AND NEW.data_fine <= NEW.data_inizio
BEGIN
    SELECT RAISE(ABORT, 'data_fine deve essere maggiore di data_inizio');
END;

CREATE TRIGGER IF NOT EXISTS trg_eventi_data_fine_valida_update
BEFORE UPDATE OF data_fine, data_inizio ON eventi
FOR EACH ROW
WHEN NEW.data_fine IS NOT NULL AND NEW.data_fine <= NEW.data_inizio
BEGIN
    SELECT RAISE(ABORT, 'data_fine deve essere maggiore di data_inizio');
END;

-- ============================================================================
-- Sezione 6: trigger CHECK formato hash_password (Argon2id)
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trg_account_hash_password_formato
BEFORE INSERT ON account
FOR EACH ROW
WHEN NEW.hash_password NOT LIKE '$argon2id$%'
BEGIN
    SELECT RAISE(ABORT, 'hash_password deve essere in formato Argon2id');
END;

CREATE TRIGGER IF NOT EXISTS trg_account_hash_password_formato_update
BEFORE UPDATE OF hash_password ON account
FOR EACH ROW
WHEN NEW.hash_password NOT LIKE '$argon2id$%'
BEGIN
    SELECT RAISE(ABORT, 'hash_password deve essere in formato Argon2id');
END;

-- ============================================================================
-- Sezione 7: trigger CHECK lunghezza sessioni.id (>= 64 caratteri)
-- ============================================================================
-- 32 byte in hex = 64 caratteri, coerente con la migrazione 0003.

CREATE TRIGGER IF NOT EXISTS trg_sessioni_id_lunghezza
BEFORE INSERT ON sessioni
FOR EACH ROW
WHEN length(NEW.id) < 64
BEGIN
    SELECT RAISE(ABORT, 'sessioni.id deve essere di almeno 64 caratteri');
END;

-- ============================================================================
-- Sezione 8: trigger CHECK coerenza articoli.pubblicato_il
-- ============================================================================
-- Articolo approvato deve avere pubblicato_il non NULL.

CREATE TRIGGER IF NOT EXISTS trg_articoli_pubblicato_il_coerenza
BEFORE UPDATE OF stato_moderazione ON articoli
FOR EACH ROW
WHEN NEW.stato_moderazione = 'approvato' AND NEW.pubblicato_il IS NULL
BEGIN
    SELECT RAISE(ABORT, 'Articolo approvato deve avere pubblicato_il non NULL');
END;

-- ============================================================================
-- Sezione 9: trigger CHECK coerenza fotografie.pubblicata_il
-- ============================================================================
-- Fotografia approvata deve avere pubblicata_il non NULL.

CREATE TRIGGER IF NOT EXISTS trg_fotografie_pubblicata_il_coerenza
BEFORE UPDATE OF stato_moderazione ON fotografie
FOR EACH ROW
WHEN NEW.stato_moderazione = 'approvato' AND NEW.pubblicata_il IS NULL
BEGIN
    SELECT RAISE(ABORT, 'Fotografia approvata deve avere pubblicata_il non NULL');
END;

-- ============================================================================
-- Sezione 10: trigger CHECK range gruppi.anno_fondazione
-- ============================================================================
-- Anno di fondazione deve essere tra 1800 e l'anno corrente.

CREATE TRIGGER IF NOT EXISTS trg_gruppi_anno_fondazione_range
BEFORE INSERT ON gruppi
FOR EACH ROW
WHEN NEW.anno_fondazione IS NOT NULL
  AND (NEW.anno_fondazione < 1800
       OR NEW.anno_fondazione > CAST(strftime('%Y','now') AS INTEGER))
BEGIN
    SELECT RAISE(ABORT, 'anno_fondazione deve essere tra 1800 e anno corrente');
END;

CREATE TRIGGER IF NOT EXISTS trg_gruppi_anno_fondazione_range_update
BEFORE UPDATE OF anno_fondazione ON gruppi
FOR EACH ROW
WHEN NEW.anno_fondazione IS NOT NULL
  AND (NEW.anno_fondazione < 1800
       OR NEW.anno_fondazione > CAST(strftime('%Y','now') AS INTEGER))
BEGIN
    SELECT RAISE(ABORT, 'anno_fondazione deve essere tra 1800 e anno corrente');
END;

-- ============================================================================
-- Sezione 11: trigger CHECK gruppi.provincia (Abruzzo: AQ/TE/PE/CH)
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trg_gruppi_provincia_abruzzo
BEFORE INSERT ON gruppi
FOR EACH ROW
WHEN NEW.provincia NOT IN ('AQ','TE','PE','CH')
BEGIN
    SELECT RAISE(ABORT, 'provincia deve essere una delle province abruzzesi: AQ, TE, PE, CH');
END;

CREATE TRIGGER IF NOT EXISTS trg_gruppi_provincia_abruzzo_update
BEFORE UPDATE OF provincia ON gruppi
FOR EACH ROW
WHEN NEW.provincia NOT IN ('AQ','TE','PE','CH')
BEGIN
    SELECT RAISE(ABORT, 'provincia deve essere una delle province abruzzesi: AQ, TE, PE, CH');
END;
