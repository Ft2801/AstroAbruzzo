/*
  Script di verifica dei vincoli Unicode globali.
  Controlla che nel codice non siano presenti:
  - Emoji (range Unicode U+1F300 e successivi)
  - Em dash (U+2014)
  - En dash (U+2013)
  - Trattini ornamentali (U+2012, U+2015)
  - Virgolette tipografiche (U+201C, U+201D, U+2018, U+2019)
  - Punteggiatura decorativa varia
  
  Uso: node scripts/verifica-unicode.js
*/

import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, extname } from "node:path";

const DIRECTORY_DA_ANALIZZARE = ["src", "migrations", "scripts", "public"];
const ESTENSIONI_DA_ANALIZZARE = new Set([
  ".ts", ".js", ".astro", ".svelte", ".css", ".md", ".sql", ".json", ".toml",
]);

// Caratteri non ammessi con descrizione
const PATTERN_VIETATI = [
  {
    nome: "em dash",
    regex: /\u2014/g,
    codice: "U+2014",
  },
  {
    nome: "en dash",
    regex: /\u2013/g,
    codice: "U+2013",
  },
  {
    nome: "trattino orizzontale",
    regex: /\u2015/g,
    codice: "U+2015",
  },
  {
    nome: "trattino figura",
    regex: /\u2012/g,
    codice: "U+2012",
  },
  {
    nome: "virgolette aperte doppie",
    regex: /\u201C/g,
    codice: "U+201C",
  },
  {
    nome: "virgolette chiuse doppie",
    regex: /\u201D/g,
    codice: "U+201D",
  },
  {
    nome: "virgolette aperte singole",
    regex: /\u2018/g,
    codice: "U+2018",
  },
  {
    nome: "virgolette chiuse singole",
    regex: /\u2019/g,
    codice: "U+2019",
  },
  {
    nome: "emoji (simboli vari)",
    // Range principali emoji Unicode
    regex: /[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{27BF}]|[\u{1F000}-\u{1F02F}]|[\u{1F0A0}-\u{1F0FF}]/gu,
    codice: "U+1F300+",
  },
];

async function raccogliFile(directory) {
  const risultati = [];

  async function esplora(percorso) {
    const info = await stat(percorso);
    if (info.isDirectory()) {
      if (percorso.includes("node_modules") || percorso.includes(".wrangler")) {
        return;
      }
      const voci = await readdir(percorso);
      for (const voce of voci) {
        await esplora(join(percorso, voce));
      }
    } else if (ESTENSIONI_DA_ANALIZZARE.has(extname(percorso))) {
      risultati.push(percorso);
    }
  }

  for (const dir of directory) {
    try {
      await esplora(dir);
    } catch {
      // Directory non esistente, salta silenziosamente
    }
  }

  return risultati;
}

async function verificaFile(percorso) {
  const contenuto = await readFile(percorso, "utf-8");
  const righe = contenuto.split("\n");
  const violazioni = [];

  for (const pattern of PATTERN_VIETATI) {
    for (let i = 0; i < righe.length; i++) {
      const riga = righe[i];
      let corrispondenza;
      pattern.regex.lastIndex = 0;
      while ((corrispondenza = pattern.regex.exec(riga)) !== null) {
        violazioni.push({
          riga: i + 1,
          colonna: corrispondenza.index + 1,
          tipo: pattern.nome,
          codice: pattern.codice,
          contesto: riga.trim().slice(0, 80),
        });
      }
    }
  }

  return violazioni;
}

async function main() {
  console.log("Verifica vincoli Unicode in corso...\n");

  const file = await raccogliFile(DIRECTORY_DA_ANALIZZARE);
  console.log(`File analizzati: ${file.length}\n`);

  let totaleViolazioni = 0;
  let fileConViolazioni = 0;

  for (const percorso of file) {
    const violazioni = await verificaFile(percorso);
    if (violazioni.length > 0) {
      fileConViolazioni++;
      totaleViolazioni += violazioni.length;
      const percorsoRelativo = relative(process.cwd(), percorso);
      console.log(`VIOLAZIONE: ${percorsoRelativo}`);
      for (const v of violazioni) {
        console.log(
          `  Riga ${v.riga}, col ${v.colonna}: ${v.tipo} (${v.codice})`
        );
        console.log(`  Contesto: "${v.contesto}"`);
      }
      console.log();
    }
  }

  if (totaleViolazioni === 0) {
    console.log("Nessuna violazione trovata. Tutti i vincoli Unicode rispettati.");
    process.exit(0);
  } else {
    console.log(
      `Totale: ${totaleViolazioni} violazione/i in ${fileConViolazioni} file.`
    );
    process.exit(1);
  }
}

main().catch((errore) => {
  console.error("Errore durante la verifica:", errore);
  process.exit(1);
});
