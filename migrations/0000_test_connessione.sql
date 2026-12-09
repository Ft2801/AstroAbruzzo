-- Migrazione 0000: tabella di test connessione
-- Usata solo in fase di sviluppo per verificare che D1 sia raggiungibile.
-- Viene interrogata dalla homepage quando AMBIENTE != "produzione".
-- Questa tabella non fa parte dello schema applicativo definitivo.

CREATE TABLE IF NOT EXISTS _test_connessione (
  id INTEGER PRIMARY KEY,
  valore TEXT NOT NULL,
  creato_il TEXT NOT NULL DEFAULT (datetime('now'))
);
