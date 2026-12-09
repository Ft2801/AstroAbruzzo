-- Migrazione 0006: tabella immagini_inline
-- Immagini incorporate nel corpo di un articolo.
-- CASCADE su id_articolo: quando un articolo viene rimosso fisicamente,
--   tutte le sue immagini inline vengono eliminate di conseguenza.
--   Nota: la chiave R2 deve essere eliminata separatamente a livello
--   applicativo prima o dopo la cancellazione dell'articolo.

CREATE TABLE immagini_inline (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  id_articolo INTEGER NOT NULL
              REFERENCES articoli (id) ON DELETE CASCADE ON UPDATE CASCADE,
  chiave_r2   TEXT    NOT NULL,
  didascalia  TEXT,
  creata_il   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_immagini_inline_id_articolo ON immagini_inline (id_articolo);
