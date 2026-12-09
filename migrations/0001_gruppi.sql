-- Migrazione 0001: tabella gruppi
-- Rappresenta un gruppo di astronomia amatoriale abruzzese.
-- stato: in_attesa = appena iscritto, in attesa di revisione super_admin
--        approvato = visibile pubblicamente
--        sospeso   = temporaneamente nascosto
--        rifiutato = iscrizione rigettata

CREATE TABLE gruppi (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nome              TEXT    NOT NULL,
  tipo              TEXT    NOT NULL
                    CHECK (tipo IN ('associazione', 'osservatorio', 'gruppo_informale')),
  anno_fondazione   INTEGER,
  comune            TEXT    NOT NULL,
  provincia         TEXT    NOT NULL,
  indirizzo         TEXT,
  sito_web          TEXT,
  email             TEXT    NOT NULL,
  telefono          TEXT,
  social_json       TEXT,
  descrizione       TEXT,
  logo_chiave_r2    TEXT,
  stato             TEXT    NOT NULL DEFAULT 'in_attesa'
                    CHECK (stato IN ('in_attesa', 'approvato', 'sospeso', 'rifiutato')),
  data_iscrizione   TEXT    NOT NULL DEFAULT (datetime('now')),
  aggiornato_il     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_gruppi_provincia     ON gruppi (provincia);
CREATE INDEX idx_gruppi_tipo          ON gruppi (tipo);
CREATE INDEX idx_gruppi_stato         ON gruppi (stato);
