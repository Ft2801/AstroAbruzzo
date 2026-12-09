/*
  Funzioni di accesso D1 per l'entità account.
  Gli account non vengono mai cancellati fisicamente.
*/

import type {
  Account,
  AccountPubblico,
  NuovoAccount,
  AggiornamentoAccount,
  RuoloAccount,
} from "@/types";

/*
  Inserisce un nuovo account.
  Restituisce l'ID generato.
*/
export async function inserisciAccount(
  db: D1Database,
  dati: NuovoAccount
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO account (nome, cognome, email, hash_password, ruolo, id_gruppo)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      dati.nome,
      dati.cognome,
      dati.email,
      dati.hash_password,
      dati.ruolo,
      dati.id_gruppo ?? null
    )
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento account fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

/*
  Recupera un account per ID, incluso l'hash_password.
  Usato internamente per la verifica delle credenziali.
  Non esporre questo risultato al client.
*/
export async function trovaAccountPerId(
  db: D1Database,
  id: number
): Promise<Account | null> {
  return db
    .prepare(`SELECT * FROM account WHERE id = ?`)
    .bind(id)
    .first<Account>();
}

/*
  Recupera un account per email, incluso l'hash_password.
  Usato per il login: verifica le credenziali.
  Non esporre questo risultato al client.
*/
export async function trovaAccountPerEmail(
  db: D1Database,
  email: string
): Promise<Account | null> {
  return db
    .prepare(`SELECT * FROM account WHERE email = ?`)
    .bind(email)
    .first<Account>();
}

/*
  Recupera un account senza l'hash_password.
  Usato per passare i dati dell'utente alle pagine.
*/
export async function trovaAccountPubblicoPerId(
  db: D1Database,
  id: number
): Promise<AccountPubblico | null> {
  return db
    .prepare(
      `SELECT id, nome, cognome, email, ruolo, id_gruppo, stato, password_cambiata, creato_il, aggiornato_il
       FROM account WHERE id = ?`
    )
    .bind(id)
    .first<AccountPubblico>();
}

/*
  Recupera tutti gli account (senza hash_password).
  Usato dalla pagina di amministrazione.
  Supporta paginazione e ricerca opzionale per email o nome/cognome
  per evitare di caricare l'intera tabella in memoria quando il numero
  di account cresce. Ritorna i risultati e il numero totale di record
  che matchano il filtro (per la paginazione lato UI).
*/
export async function trovaTuttiGliAccount(
  db: D1Database,
  opzioni: {
    pagina?: number;
    perPagina?: number;
    ricerca?: string;
  } = {}
): Promise<{ account: AccountPubblico[]; totale: number }> {
  // Clamp difensivo sui parametri di paginazione: perPagina viene limitato
  // tra 1 e 200 per evitare query con LIMIT spropositati che potrebbero
  // stressare D1, e pagina viene normalizzato a un intero >= 1.
  const perPaginaRaw = opzioni.perPagina ?? 50;
  const perPagina = Math.min(Math.max(perPaginaRaw > 0 ? perPaginaRaw : 50, 1), 200);
  const pagina = opzioni.pagina && opzioni.pagina > 0 ? opzioni.pagina : 1;
  const offset = (pagina - 1) * perPagina;

  // Tronca il termine di ricerca a 200 caratteri per prevenire DoS su LIKE
  // query con pattern lunghissimi. 200 caratteri sono ampiamente sufficienti
  // per qualsiasi ricerca reale su nome/cognome/email.
  const ricercaRaw = (opzioni.ricerca?.trim().toLowerCase() ?? "").slice(0, 200);
  const ricerca = ricercaRaw.replace(/[%_\\]/g, "\\$&");
  const clausolaRicerca = ricerca
    ? `WHERE LOWER(email) LIKE ? ESCAPE '\\' OR LOWER(nome) LIKE ? ESCAPE '\\' OR LOWER(cognome) LIKE ? ESCAPE '\\'`
    : "";
  const parametriRicerca: string[] = ricerca
    ? [`%${ricerca}%`, `%${ricerca}%`, `%${ricerca}%`]
    : [];

  const rigaTotale = await db
    .prepare(
      `SELECT COUNT(*) as totale FROM account ${clausolaRicerca}`
    )
    .bind(...parametriRicerca)
    .first<{ totale: number }>();

  const totale = rigaTotale?.totale ?? 0;

  const risultato = await db
    .prepare(
      `SELECT id, nome, cognome, email, ruolo, id_gruppo, stato, password_cambiata, creato_il, aggiornato_il
       FROM account ${clausolaRicerca}
       ORDER BY cognome ASC, nome ASC, id ASC
       LIMIT ? OFFSET ?`
    )
    .bind(...parametriRicerca, perPagina, offset)
    .all<AccountPubblico>();

  return { account: risultato.results, totale };
}

/*
  Aggiorna ruolo, id_gruppo e/o stato di un account.
  Non permette di aggiornare email o password.
*/
export async function aggiornaAccount(
  db: D1Database,
  id: number,
  dati: AggiornamentoAccount
): Promise<void> {
  const campi: string[] = [];
  const valori: (string | number | null)[] = [];

  if (dati.ruolo !== undefined) {
    campi.push("ruolo = ?");
    valori.push(dati.ruolo);
  }
  if (dati.id_gruppo !== undefined) {
    campi.push("id_gruppo = ?");
    valori.push(dati.id_gruppo ?? null);
  }
  if (dati.stato !== undefined) {
    campi.push("stato = ?");
    valori.push(dati.stato);
  }

  if (campi.length === 0) return;

  campi.push("aggiornato_il = datetime('now')");
  valori.push(id);

  await db
    .prepare(`UPDATE account SET ${campi.join(", ")} WHERE id = ?`)
    .bind(...valori)
    .run();
}

/*
  Aggiorna l'hash della password e imposta password_cambiata = 1.
  Usato dall'endpoint /api/account/cambia-password.
  Il flag password_cambiata = 1 sblocca l'accesso alle altre pagine
  (cambio password obbligatorio al primo accesso).
*/
export async function aggiornaPassword(
  db: D1Database,
  id: number,
  nuovoHash: string
): Promise<void> {
  await db
    .prepare(
      `UPDATE account SET hash_password = ?, password_cambiata = 1, aggiornato_il = datetime('now')
       WHERE id = ?`
    )
    .bind(nuovoHash, id)
    .run();
}

/*
  Conta gli account per ruolo.
  Usato nella homepage per la verifica dello schema.
*/
export async function contaAccountPerRuolo(
  db: D1Database
): Promise<Record<RuoloAccount, number>> {
  const risultato = await db
    .prepare(
      `SELECT ruolo, COUNT(*) as conteggio FROM account GROUP BY ruolo`
    )
    .all<{ ruolo: RuoloAccount; conteggio: number }>();

  const conteggi: Record<RuoloAccount, number> = {
    super_admin: 0,
    referente_principale: 0,
    moderatore_gruppo: 0,
  };

  for (const riga of risultato.results) {
    conteggi[riga.ruolo] = riga.conteggio;
  }

  return conteggi;
}
