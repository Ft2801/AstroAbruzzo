-- Migrazione 0007: tabella fotografie
-- Fotografia astronomica pubblicata da un gruppo.
-- dati_acquisizione_json: JSON opzionale con strumentazione, data/ora
--   di ripresa, luogo, parametri tecnici. Validato a livello applicativo.
-- pubblicata_il: nullable, impostato quando stato_moderazione = 'approvato'.
-- RESTRICT su id_gruppo e id_autore: stessa logica degli articoli.

CREATE TABLE fotografie (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  titolo                 TEXT    NOT NULL,
  id_gruppo              INTEGER NOT NULL
                         REFERENCES gruppi (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  id_autore              INTEGER NOT NULL
                         REFERENCES account (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  chiave_r2              TEXT    NOT NULL,
  dati_acquisizione_json TEXT,
  didascalia             TEXT,
  stato_moderazione      TEXT    NOT NULL DEFAULT 'in_attesa'
                         CHECK (stato_moderazione IN ('in_attesa', 'approvato', 'rifiutato')),
  pubblicata_il          TEXT,
  creata_il              TEXT    NOT NULL DEFAULT (datetime('now')),
  aggiornato_il          TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_fotografie_id_gruppo         ON fotografie (id_gruppo);
CREATE INDEX idx_fotografie_stato_moderazione ON fotografie (stato_moderazione);
CREATE INDEX idx_fotografie_pubblicata_il     ON fotografie (pubblicata_il);
