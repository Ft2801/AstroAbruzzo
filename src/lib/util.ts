/*
  Utility condivise tra i moduli di libreria e gli endpoint API.
  Racchiude funzioni di uso comune per evitare duplicazione e garantire
  coerenza tra i vari call site.
*/

/*
  Restituisce il timestamp corrente nel formato SQLite "YYYY-MM-DD HH:MM:SS"
  (orario UTC), coerente con datetime('now') usato dai DEFAULT delle
  migrazioni e con i confronti lessicografici usati dalle query SQL.
  Da preferire a new Date().toISOString() quando il valore va scritto in
  una colonna TEXT che sarà confrontata con datetime('now') o ordinata
  per ordinamento lessicografico: il formato ISO 8601 (con 'T' e 'Z')
  avrebbe ordine lessicografico diverso dal formato SQLite e romperebbe
  i filtri temporali.
*/
export function oraSqlite(): string {
  return new Date().toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
}
