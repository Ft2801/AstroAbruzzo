/*
  Lint strettissimo per il progetto AstroAbruzzo.
  Verifica regole aggiuntive oltre a lint:unicode e lint:vincoli:

  1. Niente apostrofi dritti nei messaggi utente al posto degli accenti
     (esempi: la congiunzione copulativa va scritta è, perché, può, già, più, ecc.)
  2. Niente `as any` nel codice di produzione (src/lib, src/pages, src/middleware)
  3. Niente `console.log` in produzione (solo `console.error` per errori è ammesso)
  4. Niente `eval(` o `new Function(`
  5. Niente `Math.random()` per token/salt/id (deve essere crypto.getRandomValues)
  6. Niente `@ts-ignore` o `@ts-expect-error`
  7. Niente TODO/FIXME/HACK nei file di produzione
  8. Niente `debugger;`
  9. Niente secret hardcoded (pattern per API key, password, token)
  10. Niente `eslint-disable`
*/

import fs from 'fs';
import path from 'path';

const CARTELLE_DA_ESPLORARE = ['src'];
const ESTENSIONI_VALIDE = ['.ts', '.astro', '.svelte'];

// File da ignorare (test, mock, setup)
const FILE_DA_IGNORARE = [
  'src/setup-tests.ts',
  'src/__tests__',
  'src/lib/__tests__',
  'src/pages/api/__tests__',
  'src/types/__tests__',
  'src/lib/mock-db.ts',
];

let erroriTrovati = 0;

function deveEssereIgnorato(percorsoRelativo) {
  return FILE_DA_IGNORARE.some(pattern => percorsoRelativo.replace(/\\/g, '/').includes(pattern));
}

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
      if (ESTENSIONI_VALIDE.includes(estensione)) {
        const percorsoRelativo = path.relative(process.cwd(), fullPath);
        if (!deveEssereIgnorato(percorsoRelativo)) {
          verificaFile(fullPath, percorsoRelativo);
        }
      }
    }
  }
}

function verificaFile(percorso, percorsoRelativo) {
  let contenuto;
  try {
    contenuto = fs.readFileSync(percorso, 'utf-8');
  } catch {
    return;
  }
  const righe = contenuto.split('\n');

  for (let i = 0; i < righe.length; i++) {
    const riga = righe[i];
    const numRiga = i + 1;

    // 1. Apostrofi dritti nei messaggi utente al posto degli accenti.
    // Cerca le forme non accentate seguite da apostrofo: la congiunzione
    // copulativa, perché, può, già, più, sarà, verrà, però, né, sé, ecc.
    // Il carattere successivo all'apostrofo può essere: spazio, punteggiatura
    // (,.;:!?), fine stringa, o confine di parola. Niente flag g: la regex è
    // usata solo con .test(), il flag g causerebbe comportamento stateful su
    // lastIndex tra chiamate successive.
    const patternApostrofi = /\b(e|perche|puo|gia|piu|sara|verra|pero|ne|se|cosi|qui|li|giu|su|fra|tra|sta|sto|da|di|la|le|il|un|una|quest|quell|nost|vostr|lor|alcun|nessun|esaminera|contattera|inizi|entita|attivita|modalita|comunita|citta|universita|potra|avra|dovra|statistica)'(?=\s|[,.;:!?]|$)/i;
    if (patternApostrofi.test(riga)) {
      console.error(`[X] Apostrofo dritto in ${percorsoRelativo} riga ${numRiga}: usa vocale accentata`);
      erroriTrovati++;
    }

    // 1b. Apostrofi dritti escapati in stringhe JS con apici singoli.
    // Rileva le stesse forme della regex precedente quando l'apostrofo è
    // preceduto da backslash perché la stringa JS usa apici singoli come
    // delimitatore. Esteso ai casi maiuscoli più comuni per coerenza con la
    // regex precedente.
    const APOSTROFO_REGEX = /\b(e|perche|puo|gia|piu|sara|verra|pero|cosi|ne|se|E|Perche|Puo|Gia|Piu|Sara|Verra|Pero|Cosi|Ne|Se|Qui|Li|Giu|Su|Fra|Tra|Sta|Sto|Da|Di|La|Le|Il|Un|Una|Quest|Quell|Nost|Vostr|Lor|Alcun|Nessun)(\\?')/;
    if (APOSTROFO_REGEX.test(riga)) {
      console.error(`[X] Apostrofo dritto escaped in ${percorsoRelativo} riga ${numRiga}: usa vocale accentata`);
      erroriTrovati++;
    }

    // 2. Niente `as any`
    if (/\bas any\b/.test(riga)) {
      console.error(`[X] 'as any' trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 3. Niente `console.log` (console.error e console.warn sono ammessi)
    if (/\bconsole\.log\b/.test(riga)) {
      console.error(`[X] 'console.log' trovato in ${percorsoRelativo} riga ${numRiga}: usa console.error per errori`);
      erroriTrovati++;
    }

    // 4. Niente eval o new Function
    if (/\beval\s*\(/.test(riga) || /\bnew\s+Function\s*\(/.test(riga)) {
      console.error(`[X] eval/new Function trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 5. Niente Math.random per token/salt/id
    if (/\bMath\.random\b/.test(riga)) {
      console.error(`[X] Math.random trovato in ${percorsoRelativo} riga ${numRiga}: usa crypto.getRandomValues`);
      erroriTrovati++;
    }

    // 6. Niente @ts-ignore o @ts-expect-error
    if (/@ts-ignore/.test(riga) || /@ts-expect-error/.test(riga)) {
      console.error(`[X] @ts-ignore/@ts-expect-error trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 7. Niente TODO/FIXME/HACK
    if (/\b(TODO|FIXME|HACK)\b/.test(riga)) {
      console.error(`[X] TODO/FIXME/HACK trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 8. Niente debugger
    if (/\bdebugger\b/.test(riga)) {
      console.error(`[X] 'debugger' trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 9. Niente eslint-disable
    if (/eslint-disable/.test(riga)) {
      console.error(`[X] eslint-disable trovato in ${percorsoRelativo} riga ${numRiga}`);
      erroriTrovati++;
    }

    // 10. Pattern di secret hardcoded (es. chiavi API, password)
    // Cerca stringhe che sembrano chiavi API: re_xxx, sk_xxx, AKIAxxx, password=xxx
    if (/(?:password|passwd|secret|api_key|apikey|token)\s*[:=]\s*['"][^'"]{8,}['"]/i.test(riga)) {
      // Ignora se è una variabile d'ambiente (process.env, import.meta.env)
      if (!/process\.env/.test(riga) && !/import\.meta\.env/.test(riga) && !/env\./.test(riga)) {
        console.error(`[!] Possibile secret hardcoded in ${percorsoRelativo} riga ${numRiga}`);
        erroriTrovati++;
      }
    }
  }
}

console.log('Inizio lint strettissimo...');

for (const cartella of CARTELLE_DA_ESPLORARE) {
  const fullPath = path.join(process.cwd(), cartella);
  if (fs.existsSync(fullPath)) {
    esplora(fullPath);
  }
}

if (erroriTrovati === 0) {
  console.log("Nessun errore trovato. Il lint strettissimo è rispettato.");
  process.exit(0);
} else {
  console.error(`Trovati ${erroriTrovati} errori in totale. Correggere i file indicati.`);
  process.exit(1);
}
