/*
  Script di verifica vincoli globali di progetto.
  Controlla che non siano presenti nei sorgenti:
  - Emoji (codepoint Unicode Emoji_Presentation / Extended_Pictographic)
  - Em dash / en dash (sostituirli con trattino normale o " - ")
  - Caratteri invisibili problematici (zero-width space, BOM, non-breaking space
    in contesti che rompono regex/parse)

  NON banna prefers-reduced-motion: è una feature WCAG standard per
  l'accessibilità, va implementata non evitata.
*/
import fs from 'fs';
import path from 'path';

const EMOJI_REGEX = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;
// Copertura completa di tutti i tipi di dash tipografici: U+2012 figure dash,
// U+2013 en dash, U+2014 em dash, U+2015 horizontal bar. Allineato con
// verifica-unicode.js per garantire coerenza tra i due script di lint.
const DASH_REGEX = /[\u2012\u2013\u2014\u2015]/;
const INVISIBLE_REGEX = /[\u200B\u200C\u200D\uFEFF]/;
const NBSP_REGEX = /\u00A0/;

const cartelleDaEsplorare = ['src', 'migrations', 'scripts'];
const estensioniValide = ['.ts', '.astro', '.svelte', '.css', '.sql', '.md', '.js', '.mjs'];

let erroriTrovati = 0;

function esplora(directory) {
  let files;
  try {
    files = fs.readdirSync(directory);
  } catch {
    return;
  }

  for (const file of files) {
    const fullPath = path.join(directory, file);
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      esplora(fullPath);
    } else {
      const estensione = path.extname(fullPath);
      if (estensioniValide.includes(estensione)) {
        verificaFile(fullPath);
      }
    }
  }
}

function verificaFile(percorso) {
  let contenuto;
  try {
    contenuto = fs.readFileSync(percorso, 'utf-8');
  } catch {
    return;
  }
  const righe = contenuto.split('\n');

  for (let i = 0; i < righe.length; i++) {
    const riga = righe[i];

    if (EMOJI_REGEX.test(riga)) {
      console.error(`[X] Emoji trovata in ${percorso} riga ${i + 1}`);
      erroriTrovati++;
    }

    if (DASH_REGEX.test(riga)) {
      console.error(`[X] Trattino lungo (em/en dash) trovato in ${percorso} riga ${i + 1}`);
      erroriTrovati++;
    }

    if (INVISIBLE_REGEX.test(riga)) {
      console.error(`[X] Carattere invisibile (zero-width/BOM) trovato in ${percorso} riga ${i + 1}`);
      erroriTrovati++;
    }

    if (NBSP_REGEX.test(riga)) {
      console.error(`[X] Non-breaking space (U+00A0) trovato in ${percorso} riga ${i + 1}: sostituire con spazio normale`);
      erroriTrovati++;
    }
  }
}

console.log('Inizio verifica vincoli globali...');

for (const cartella of cartelleDaEsplorare) {
  const fullPath = path.join(process.cwd(), cartella);
  if (fs.existsSync(fullPath)) {
    esplora(fullPath);
  }
}

if (erroriTrovati === 0) {
  console.log('Nessun errore trovato. I vincoli globali sono rispettati.');
  process.exit(0);
} else {
  console.error(`Trovati ${erroriTrovati} errori in totale. Correggere i file indicati.`);
  process.exit(1);
}
