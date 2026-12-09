import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Ottiene una connessione sincrona al database SQLite locale di Wrangler.
 * Utilizzato durante la build statica (GitHub Pages) in getStaticPaths.
 */
export function ottieniDbStatico(): DatabaseSync {
  // Percorso relativo alla root del progetto
  const rootDir = process.cwd();
  const percorsoD1 = path.join(rootDir, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject");

  if (!fs.existsSync(percorsoD1)) {
    throw new Error(`Directory del database locale D1 non trovata in: ${percorsoD1}`);
  }

  const file = fs.readdirSync(percorsoD1).find(
    (f) => f.endsWith(".sqlite") && f !== "metadata.sqlite"
  );

  if (!file) {
    throw new Error("File del database SQLite locale non trovato in " + percorsoD1);
  }

  const percorsoSqlite = path.join(percorsoD1, file);
  return new DatabaseSync(percorsoSqlite);
}
