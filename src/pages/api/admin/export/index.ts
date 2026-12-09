/*
  Endpoint GET /api/admin/export?tipo=articoli|eventi|fotografie|gruppi
  Esporta i dati in formato CSV per analisi esterne (funzionalità Enterprise).
  Richiede ruolo super_admin.

  Il CSV è generato con escaping corretto (virgolette raddoppiate) per
  prevenire CSV injection: le celle che iniziano con =, +, -, @ o tab
  (caratteri riconosciuti come possibili vettori di formula in alcuni
  client legacy come Excel/LibreOffice) vengono prefissate con apostrofo.
  Il trattino iniziale è incluso nella sanificazione perché alcune versioni
  vecchie di Excel interpretano una cella che inizia con "-" come formula
  negativa.

  Risposte:
  - 200: text/csv
  - 400: tipo non valido
  - 401/403: auth
  - 503: runtime
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";

const TIPI_VALIDI = ["articoli", "eventi", "fotografie", "gruppi"] as const;
type TipoExport = (typeof TIPI_VALIDI)[number];

/*
  Definizione esplicita colonna -> intestazione per ogni tipo di export.
  L'ordine dell'array determina l'ordine delle colonne nel CSV.
  Le chiavi corrispondono ai nomi delle colonne restituiti dalla SELECT.
*/
type DefinizioneColonna = { header: string; key: string };

const COLONNE: Record<TipoExport, DefinizioneColonna[]> = {
  articoli: [
    { header: "id", key: "id" },
    { header: "titolo", key: "titolo" },
    { header: "id_gruppo", key: "id_gruppo" },
    { header: "id_autore", key: "id_autore" },
    { header: "stato_moderazione", key: "stato_moderazione" },
    { header: "pubblicato_il", key: "pubblicato_il" },
    { header: "creato_il", key: "creato_il" },
  ],
  eventi: [
    { header: "id", key: "id" },
    { header: "titolo", key: "titolo" },
    { header: "data_inizio", key: "data_inizio" },
    { header: "data_fine", key: "data_fine" },
    { header: "luogo", key: "luogo" },
    { header: "categoria", key: "categoria" },
    { header: "id_gruppo_organizzatore", key: "id_gruppo_organizzatore" },
    { header: "stato_moderazione", key: "stato_moderazione" },
    { header: "creato_il", key: "creato_il" },
  ],
  fotografie: [
    { header: "id", key: "id" },
    { header: "titolo", key: "titolo" },
    { header: "id_gruppo", key: "id_gruppo" },
    { header: "id_autore", key: "id_autore" },
    { header: "chiave_r2", key: "chiave_r2" },
    { header: "didascalia", key: "didascalia" },
    { header: "stato_moderazione", key: "stato_moderazione" },
    { header: "pubblicata_il", key: "pubblicata_il" },
    { header: "creata_il", key: "creata_il" },
  ],
  gruppi: [
    { header: "id", key: "id" },
    { header: "nome", key: "nome" },
    { header: "tipo", key: "tipo" },
    { header: "comune", key: "comune" },
    { header: "provincia", key: "provincia" },
    { header: "email", key: "email" },
    { header: "stato", key: "stato" },
    { header: "data_iscrizione", key: "data_iscrizione" },
  ],
};

const LIMITE_RIGHE_CSV = 10000;

const QUERY_PER_TIPO: Record<TipoExport, string> = {
  articoli: `SELECT id, titolo, id_gruppo, id_autore, stato_moderazione, pubblicato_il, creato_il FROM articoli ORDER BY creato_il DESC LIMIT ${LIMITE_RIGHE_CSV}`,
  eventi: `SELECT id, titolo, data_inizio, data_fine, luogo, categoria, id_gruppo_organizzatore, stato_moderazione, creato_il FROM eventi ORDER BY creato_il DESC LIMIT ${LIMITE_RIGHE_CSV}`,
  fotografie: `SELECT id, titolo, id_gruppo, id_autore, chiave_r2, didascalia, stato_moderazione, pubblicata_il, creata_il FROM fotografie ORDER BY creata_il DESC LIMIT ${LIMITE_RIGHE_CSV}`,
  gruppi: `SELECT id, nome, tipo, comune, provincia, email, stato, data_iscrizione FROM gruppi ORDER BY data_iscrizione DESC LIMIT ${LIMITE_RIGHE_CSV}`,
};

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

/*
  Escapa una cella CSV: racchiude tra virgolette e raddoppia le virgolette interne.
  Previene CSV injection prefissando con apostrofo le cellule che iniziano con
  =, +, -, @ (formule potenzialmente pericolose in Excel/LibreOffice) e tab
  (U+0009), riconosciuti come possibili vettori di formula in alcune versioni
  legacy di Excel e LibreOffice. Il carriage return è già normalizzato a LF
  dalla sostituzione precedente, quindi non necessita di ulteriore match.
*/
function escapaCellaCsv(valore: unknown): string {
  if (valore === null || valore === undefined) return '""';
  let testo = String(valore);
  // Normalizza i fine linea: converte CRLF e CR singoli in LF per evitare
  // interpretazioni anomale da parte di parser CSV legacy.
  testo = testo.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Prevenzione CSV injection: prefissa celle pericolose con apostrofo.
  if (/^[=+@\-\t]/.test(testo)) {
    testo = `'${testo}`;
  }
  // Raddoppia virgolette e racchiudi
  testo = testo.replace(/"/g, '""');
  return `"${testo}"`;
}

function rigaCsv(valori: unknown[]): string {
  return valori.map(escapaCellaCsv).join(",");
}

export const GET: APIRoute = async ({ request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }
  if (!haRuolo(account, "super_admin")) {
    return rispostaErrore(403, "Permessi insufficienti", "PERMESSI_INSUFFICIENTI");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const url = new URL(request.url);
  const tipo = url.searchParams.get("tipo") as TipoExport | null;

  if (!tipo || !TIPI_VALIDI.includes(tipo)) {
    return rispostaErrore(400, `Tipo non valido. Valori ammessi: ${TIPI_VALIDI.join(", ")}`, "TIPO_NON_VALIDO");
  }

  const db = env.DB as D1Database;
  const colonne = COLONNE[tipo];
  const query = QUERY_PER_TIPO[tipo];
  const header = rigaCsv(colonne.map((c) => c.header));

  try {
    const risultato = await db.prepare(query).all();
    const righe = [header];
    for (const riga of risultato.results) {
      const rigaRecord = riga as Record<string, unknown>;
      const valori = colonne.map((c) => rigaRecord[c.key]);
      righe.push(rigaCsv(valori));
    }
    const csv = righe.join("\r\n");

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${tipo}_${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (errore) {
    console.error("Errore export CSV:", errore);
    return rispostaErrore(500, "Errore durante l'export", "ERRORE_INTERNO");
  }
};
