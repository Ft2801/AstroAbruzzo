/*
  Utility per estrazione di snippet testuali.
  Usata dall'endpoint di ricerca per generare anteprime dei risultati.
*/

/*
  Regex per i segnaposto immagine, identica a quella usata in
  src/lib/articoli/rendering.ts: gestisce correttamente le didascalie
  che contengono parentesi quadre singole ] (non seguite da un'altra ]).
*/
const REGEX_SEGNAPOSTO = /\[\[immagine:[^\]|]+(?:\|(?:[^\]]|\](?!\]))*)?\]\]/g;

/*
  Tronca una stringa alla lunghezza specificata senza spezzare parole.
  Rimuove i segnaposto immagine [[immagine:...]] dal testo.
*/
export function estraiSnippet(testo: string, lunghezzaMax: number = 150): string {
  if (typeof testo !== "string") return "";
  const testoSemplificato = testo.replace(REGEX_SEGNAPOSTO, "").trim();
  if (testoSemplificato.length <= lunghezzaMax) return testoSemplificato;
  const troncato = testoSemplificato.slice(0, lunghezzaMax);
  const ultimoSpazio = troncato.lastIndexOf(" ");
  return (ultimoSpazio > lunghezzaMax * 0.8 ? troncato.slice(0, ultimoSpazio) : troncato) + "...";
}
