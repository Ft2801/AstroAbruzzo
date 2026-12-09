/*
  Generazione di password casuali sicuri per i nuovi account.

  La password iniziale è generata dal server con crypto.getRandomValues.
  Non viene mai memorizzata in chiaro: viene inviata via email una sola volta
  e immediatamente hashata prima del salvataggio su D1.

  Alfabeto: lettere maiuscole, minuscole e cifre (senza caratteri ambigui
  come 0, O, l, 1 per maggiore leggibilità) più un carattere speciale
  dalla stringa "!@#$%^&*" inserito in posizione casuale, per garantire
  le quattro classi di caratteri richieste dal cambio password.
*/

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const MAIUSCOLE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const MINUSCOLE = "abcdefghjkmnpqrstuvwxyz";
const CIFRE = "23456789";
const CARATTERI_SPECIALI = "!@#$%^&*";

/*
  Estrae un carattere casuale da un alfabeto usando crypto.getRandomValues
  con rifiuto del campione per garantire distribuzione uniforme.
*/
function generaCarCasuale(alfabeto: string): string {
  const bytes = new Uint8Array(1);
  crypto.getRandomValues(bytes);
  // Rifiuto del campione: accettiamo solo i primi N valori multipli
  // dell'alfabeto per garantire distribuzione uniforme.
  const maxAmmesso = alfabeto.length * Math.floor(256 / alfabeto.length);
  if (bytes[0]! < maxAmmesso) {
    return alfabeto[bytes[0]! % alfabeto.length]!;
  }
  // Ricorsione terminale solo nel caso raro di campione rifiutato.
  // Per ALFABETO (lunghezza 55) la probabilità di rigetto è circa 14%
  // ((256 - 220) / 256), ovvero 36 valori su 256 ricadono fuori dal range
  // ammissibile. La ricorsione terminale garantisce terminazione con
  // probabilità 1 e numero atteso di iterazioni vicino a 1.16.
  return generaCarCasuale(alfabeto);
}

/*
  Estrae un indice casuale uniforme in [0, modulo) usando crypto.getRandomValues
  con rifiuto del campione (rejection sampling) per garantire distribuzione
  uniforme. L'uso diretto di `byte % modulo` introduce un modulo bias quando
  modulo non è una potenza di 2: i valori bassi diventano leggermente più
  probabili. Il rejection sampling estrae byte finché il valore ricade nel
  range ammissibile (multiplo di modulo più vicino a 256).
*/
function estraiIndiceUniforme(modulo: number): number {
  const maxAmmesso = modulo * Math.floor(256 / modulo);
  // Loop di estrazione: la probabilità di rigetto è < (modulo / 256),
  // ovvero al massimo ~50% per modulo = 129. In media servono meno di 2
  // iterazioni anche nel caso peggiore.
  for (;;) {
    const bytes = new Uint8Array(1);
    crypto.getRandomValues(bytes);
    const valore = bytes[0]!;
    if (valore < maxAmmesso) {
      return valore % modulo;
    }
  }
}

/*
  Mescola un array sul posto usando l'algoritmo Fisher-Yates con
  crypto.getRandomValues e rejection sampling per la selezione degli
  indici. Garantisce distribuzione uniforme delle permutazioni.
*/
function mescolaArray<T>(array: T[]): T[] {
  const copia = [...array];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = estraiIndiceUniforme(i + 1);
    const tmp = copia[i]!;
    copia[i] = copia[j]!;
    copia[j] = tmp;
  }
  return copia;
}

/*
  Genera una password casuale di lunghezza specificata.
  Usa crypto.getRandomValues per entropia crittografica.
  La password contiene sempre almeno una maiuscola, una minuscola, una cifra
  e un carattere speciale da "!@#$%^&*" per soddisfare la policy di cambio
  password (vedi src/pages/api/account/cambia-password.ts).
  Lunghezza minima raccomandata: 16 caratteri.

  Per lunghezze piccole (4-8 caratteri) la base è costruita esplicitamente
  con le tre classi richieste (maiuscola, minuscola, cifra) nelle prime
  posizioni e poi mescolata, garantendo copertura deterministica delle
  classi di caratteri senza ricorrere a rigenerazione casuale.
*/
export function generaPasswordCasuale(lunghezza: number = 16): string {
  const lunghezzaEffettiva = Math.max(4, lunghezza);

  // Costruisce la base garantendo esplicitamente una maiuscola, una
  // minuscola e una cifra. Le prime tre posizioni sono dedicate alle
  // tre classi, il resto è casuale dall'alfabeto completo. L'array
  // viene poi mescolato per evitare pattern predicibile.
  const lunghezzaBase = lunghezzaEffettiva - 1; // un posto per il carattere speciale
  const parti: string[] = [
    generaCarCasuale(MAIUSCOLE),
    generaCarCasuale(MINUSCOLE),
    generaCarCasuale(CIFRE),
  ];
  for (let i = 3; i < lunghezzaBase; i++) {
    parti.push(generaCarCasuale(ALFABETO));
  }
  const base = mescolaArray(parti).join("");

  // Inserisci un carattere speciale in posizione casuale per garantire la
  // quarta classe richiesta dal cambio password. La selezione del carattere
  // e della posizione usa estraiIndiceUniforme per evitare modulo bias.
  const indiceSpeciale = estraiIndiceUniforme(CARATTERI_SPECIALI.length);
  const carattereSpeciale = CARATTERI_SPECIALI[indiceSpeciale]!;
  const posizione = estraiIndiceUniforme(base.length + 1);

  return base.slice(0, posizione) + carattereSpeciale + base.slice(posizione);
}
