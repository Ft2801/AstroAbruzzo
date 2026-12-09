/*
  Confronto a tempo costante tra due stringhe per prevenire timing attack.
  Implementazione con XOR su tutti i byte disponibili della stringa più
  lunga: la differenza di lunghezza viene accumulata nel risultato senza
  short-circuit, in modo che il tempo di esecuzione dipenda solo dalla
  lunghezza massima tra le due stringhe e non dal contenuto o dalla
  posizione del primo byte diverso. L'eventuale differenza di lunghezza
  viene riflessa nell'accumulatore tramite un termine costante per ogni
  byte extra della stringa più lunga.

  Usata dai cron endpoint per confrontare l'header Authorization con il
  CRON_SECRET. Esportata come modulo indipendente per consentire il riuso
  tra endpoint cron senza accoppiamento diretto tra file di pagina.
*/
export function confrontaTempoCostante(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const lunghezzaMax = Math.max(aBytes.length, bBytes.length);
  // Accumulatore: combina XOR dei byte (se entrambi presenti) e un termine
  // non nullo quando le lunghezze differiscono. Il ciclo gira sempre sulla
  // lunghezza massima per mantenere un tempo di esecuzione uniforme.
  let risultato = aBytes.length ^ bBytes.length;
  for (let i = 0; i < lunghezzaMax; i++) {
    const aByte = i < aBytes.length ? aBytes[i]! : 0;
    const bByte = i < bBytes.length ? bBytes[i]! : 0;
    risultato |= aByte ^ bByte;
  }
  return risultato === 0;
}
