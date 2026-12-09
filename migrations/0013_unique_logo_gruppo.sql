-- Migrazione 0013: vincolo di univocità sul logo del gruppo.
--
-- La migrazione 0011 ha aggiunto UNIQUE INDEX su immagini_inline.chiave_r2
-- e fotografie.chiave_r2, ma NON su gruppi.logo_chiave_r2. Questo permetteva
-- a due richieste concorrenti di assegnare lo stesso logo a più gruppi
-- (race condition TOCTOU): il check applicativo in /api/gruppi/iscriviti
-- non era atomico con l'INSERT, e l'endpoint /api/gruppi/[id]/modifica
-- non aveva alcun check esplicito anti-riuso del logo.
--
-- Con il vincolo UNIQUE a livello DB, l'atomicità è garantita: il secondo
-- INSERT/UPDATE che tenta di assegnare un logo già in uso fallisce con
-- SQLITE_CONSTRAINT_UNIQUE (codice 2067) e l'applicazione restituisce
-- 409 LOGO_GIA_IN_USO.
--
-- NOTA: la clausola WHERE logo_chiave_r2 IS NOT NULL permette a più gruppi
-- di avere logo_chiave_r2 = NULL (gruppi senza logo). Senza questa
-- clausola, il vincolo UNIQUE su una colonna nullable impedirebbe più
-- record con NULL in SQLite (che tratta NULL come valori distinti tra loro
-- in UNIQUE INDEX standard, ma è comunque opportuno essere espliciti).
--
-- Pre-check: se esistono già gruppi con lo stesso logo_chiave_r2, la
-- CREATE UNIQUE INDEX fallirà. La SELECT di pre-check elenca gli
-- eventuali duplicati già presenti (output informativo, non bloccante).
SELECT logo_chiave_r2, COUNT(*) AS occorrenze
  FROM gruppi
 WHERE logo_chiave_r2 IS NOT NULL
 GROUP BY logo_chiave_r2
HAVING COUNT(*) > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_gruppi_logo_chiave_r2
  ON gruppi (logo_chiave_r2)
  WHERE logo_chiave_r2 IS NOT NULL;
