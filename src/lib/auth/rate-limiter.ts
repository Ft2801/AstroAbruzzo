/*
  Rate limiter basato su Map in memoria.

  LIMITE ARCHITETTURALE DOCUMENTATO:
  Cloudflare Workers sul piano gratuito non offre storage condiviso tra
  istanze Worker senza usare KV (a pagamento) o Durable Objects (a pagamento).
  Questa implementazione usa una Map in memoria: è per-istanza e viene
  azzerata al riavvio o al rideploy del Worker.

  Conseguenze pratiche:
  - Un attaccante che colpisce istanze diverse del Worker non viene bloccato
    dalla Map dell'altra istanza.
  - È comunque un deterrente efficace per attacchi non distribuiti.
  - Per un rate limiting robusto e persistente serve KV o Durable Objects
    (servizi a pagamento Cloudflare).

  Parametri: massimo 5 tentativi falliti per IP in 15 minuti.
*/

interface RecordTentativo {
  conteggio: number;
  primoTentativo: number;
  bloccatoFino: number | null;
}

const TENTATIVI_MAX = 5;
const FINESTRA_MS = 15 * 60 * 1000; // 15 minuti
const BLOCCO_MS = 15 * 60 * 1000;   // blocco per 15 minuti

// Map globale per-istanza Worker
const tentativi = new Map<string, RecordTentativo>();

/*
  Verifica se un IP è bloccato.
  Restituisce il numero di secondi rimanenti se bloccato, 0 altrimenti.
*/
export function secondiRimanentiDiBlocco(ip: string): number {
  const record = tentativi.get(ip);
  if (!record || record.bloccatoFino === null) return 0;

  const rimanenti = record.bloccatoFino - Date.now();
  if (rimanenti <= 0) {
    // Il blocco è scaduto: pulizia
    tentativi.delete(ip);
    return 0;
  }

  return Math.ceil(rimanenti / 1000);
}

/*
  Registra un tentativo di login fallito per un IP.
  Se supera il limite, imposta il blocco.
*/
export function registraTentativoFallito(ip: string): void {
  const ora = Date.now();
  const record = tentativi.get(ip);

  if (!record) {
    tentativi.set(ip, {
      conteggio: 1,
      primoTentativo: ora,
      bloccatoFino: null,
    });
    return;
  }

  // Se la finestra temporale è scaduta, ricomincia il conteggio
  if (ora - record.primoTentativo > FINESTRA_MS) {
    tentativi.set(ip, {
      conteggio: 1,
      primoTentativo: ora,
      bloccatoFino: null,
    });
    return;
  }

  record.conteggio += 1;

  if (record.conteggio >= TENTATIVI_MAX) {
    record.bloccatoFino = ora + BLOCCO_MS;
  }

  tentativi.set(ip, record);
}

/*
  Azzera il contatore per un IP dopo un login riuscito.
*/
export function azzeraContatoreTentativi(ip: string): void {
  tentativi.delete(ip);
}

/*
  Pulizia periodica delle voci scadute nella Map.
  Da chiamare occasionalmente per evitare crescita illimitata della Map.
  In Workers viene chiamata all'inizio di ogni richiesta di login.
*/
export function pulisciVociScadute(): void {
  const ora = Date.now();
  for (const [ip, record] of tentativi.entries()) {
    const scaduto =
      record.bloccatoFino !== null
        ? record.bloccatoFino < ora
        : ora - record.primoTentativo > FINESTRA_MS;
    if (scaduto) {
      tentativi.delete(ip);
    }
  }
}
