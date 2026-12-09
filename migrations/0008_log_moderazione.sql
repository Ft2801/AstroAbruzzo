-- Migrazione 0008: tabella log_moderazione
-- Registro immutabile di ogni decisione di moderazione.
-- Non viene mai cancellato: nessun DELETE è permesso a livello applicativo.
--
-- tipo_entita: stringa che identifica la tabella dell'entità moderata.
--   Valori attesi: 'gruppo', 'account', 'evento', 'articolo', 'fotografia'.
--   SQLite non supporta foreign key polimorfe: la validazione del riferimento
--   tipo_entita/id_entita avviene a livello applicativo.
--
-- RESTRICT su id_moderatore: un account non può essere rimosso se ha
--   eseguito azioni di moderazione nel log. L'applicazione non rimuove
--   mai account (solo disattiva), quindi questo vincolo è una salvaguardia.
--
-- Nota nomenclatura: il documento specifica 'tipo_entita'' con apostrofo
--   finale, interpretato come refuso tipografico. Il campo si chiama
--   'tipo_entita' (senza apostrofo) in tutti i file del progetto.

CREATE TABLE log_moderazione (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  id_moderatore INTEGER NOT NULL
                REFERENCES account (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  tipo_entita   TEXT    NOT NULL
                CHECK (tipo_entita IN ('gruppo', 'account', 'evento', 'articolo', 'fotografia')),
  id_entita     INTEGER NOT NULL,
  azione        TEXT    NOT NULL,
  nota          TEXT,
  creato_il     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_log_moderazione_id_moderatore  ON log_moderazione (id_moderatore);
CREATE INDEX idx_log_moderazione_entita         ON log_moderazione (tipo_entita, id_entita);
