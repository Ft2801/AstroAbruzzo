-- Migrazione 0005: tabella articoli
-- Articolo testuale pubblicato da un gruppo.
-- pubblicato_il: nullable, viene impostato quando stato_moderazione = 'approvato'.
-- RESTRICT su id_gruppo e id_autore: impedisce la rimozione di
--   gruppo/account se hanno articoli associati.

CREATE TABLE articoli (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  titolo            TEXT    NOT NULL,
  corpo             TEXT    NOT NULL,
  id_gruppo         INTEGER NOT NULL
                    REFERENCES gruppi (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  id_autore         INTEGER NOT NULL
                    REFERENCES account (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  stato_moderazione TEXT    NOT NULL DEFAULT 'in_attesa'
                    CHECK (stato_moderazione IN ('in_attesa', 'approvato', 'rifiutato')),
  pubblicato_il     TEXT,
  creato_il         TEXT    NOT NULL DEFAULT (datetime('now')),
  aggiornato_il     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_articoli_id_gruppo         ON articoli (id_gruppo);
CREATE INDEX idx_articoli_stato_moderazione ON articoli (stato_moderazione);
CREATE INDEX idx_articoli_pubblicato_il     ON articoli (pubblicato_il);
