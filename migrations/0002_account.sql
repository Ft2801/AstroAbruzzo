-- Migrazione 0002: tabella account
-- Utenti del sistema. Non vengono mai cancellati fisicamente:
-- la disattivazione avviene tramite il campo stato = 'disattivato'.
-- Nome e cognome restano sul record per garantire la paternità
-- dei contenuti anche dopo la disattivazione.
--
-- ruolo super_admin: accesso totale al sistema
-- ruolo referente_principale: gestisce il proprio gruppo e i suoi contenuti
-- ruolo moderatore_gruppo: modera i contenuti del proprio gruppo
--
-- id_gruppo: nullable perché il super_admin non appartiene a nessun gruppo.
-- Il RESTRICT impedisce di cancellare un gruppo che ha account associati.

CREATE TABLE account (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nome          TEXT    NOT NULL,
  cognome       TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  hash_password TEXT    NOT NULL,
  ruolo         TEXT    NOT NULL
                CHECK (ruolo IN ('super_admin', 'referente_principale', 'moderatore_gruppo')),
  id_gruppo     INTEGER
                REFERENCES gruppi (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  stato         TEXT    NOT NULL DEFAULT 'attivo'
                CHECK (stato IN ('attivo', 'disattivato')),
  creato_il     TEXT    NOT NULL DEFAULT (datetime('now')),
  aggiornato_il TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX idx_account_email     ON account (email);
CREATE        INDEX idx_account_ruolo     ON account (ruolo);
CREATE        INDEX idx_account_id_gruppo ON account (id_gruppo);
