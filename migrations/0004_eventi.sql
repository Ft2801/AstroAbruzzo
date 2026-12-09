-- Migrazione 0004: tabella eventi
-- Evento astronomico o divulgativo.
-- id_gruppo_organizzatore: nullable perché un evento può essere
--   nazionale o non legato a un gruppo specifico.
-- RESTRICT su id_gruppo_organizzatore: impedisce di cancellare un gruppo
--   che ha eventi associati. L'evento va prima rimosso o scollegato.
-- RESTRICT su id_creatore: l'account non può essere rimosso se ha creato
--   eventi. L'applicazione non rimuove mai account (solo disattiva).

CREATE TABLE eventi (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  titolo                 TEXT    NOT NULL,
  descrizione            TEXT    NOT NULL,
  data_inizio            TEXT    NOT NULL,
  data_fine              TEXT,
  luogo                  TEXT    NOT NULL,
  categoria              TEXT    NOT NULL
                         CHECK (categoria IN ('osservazione', 'conferenza', 'corso', 'altro')),
  id_gruppo_organizzatore INTEGER
                         REFERENCES gruppi (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  id_creatore            INTEGER NOT NULL
                         REFERENCES account (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  stato_moderazione      TEXT    NOT NULL DEFAULT 'in_attesa'
                         CHECK (stato_moderazione IN ('in_attesa', 'approvato', 'rifiutato')),
  creato_il              TEXT    NOT NULL DEFAULT (datetime('now')),
  aggiornato_il          TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_eventi_data_inizio            ON eventi (data_inizio);
CREATE INDEX idx_eventi_categoria              ON eventi (categoria);
CREATE INDEX idx_eventi_stato_moderazione      ON eventi (stato_moderazione);
CREATE INDEX idx_eventi_id_gruppo_organizzatore ON eventi (id_gruppo_organizzatore);
