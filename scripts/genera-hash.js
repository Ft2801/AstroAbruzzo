/*
  Script per generare l'hash Argon2id di una password.
  Usato per creare il primo account super_admin manualmente.

  Uso (modalità interattiva, raccomandata):
    node scripts/genera-hash.js
    -> lo script chiede la password da terminale senza visualizzarla

  Uso (modalità stdin, per automazione sicura):
    echo -n "la-tua-password" | node scripts/genera-hash.js

  Uso (modalità argv, sconsigliata in ambienti condivisi):
    node scripts/genera-hash.js "la-tua-password"
    ATTENZIONE: la password sarà visibile nell'output di `ps aux` e
    nella cronologia della shell. Preferire la modalità stdin o interattiva.

  Richiede che le dipendenze siano installate: npm install

  L'hash generato deve essere inserito nel database tramite wrangler
  come documentato in migrations/0009_seed_super_admin.sql
*/

// Usa dynamic import perché @node-rs/argon2 è un modulo ESM
const { hash } = await import("@node-rs/argon2");

async function leggiPassword() {
  // Modalità argv: per compatibilità con versioni precedenti e CI.
  if (process.argv[2]) {
    console.warn(
      "Avviso: la password fornita come argomento CLI è visibile in `ps aux` e nella cronologia shell."
    );
    console.warn("Per maggiore sicurezza, usa la modalità stdin o interattiva (nessun argomento).");
    return process.argv[2];
  }

  // Modalità stdin: legge tutto l'input piped.
  if (!process.stdin.isTTY) {
    let dati = "";
    for await (const chunk of process.stdin) {
      dati += chunk;
    }
    return dati.replace(/\r?\n$/, "");
  }

  // Modalità interattiva: legge da terminale senza echo.
  process.stdout.write("Inserisci la password (l'input non sarà visualizzato): ");
  // Disabilita l'echo del terminale durante la lettura.
  process.stdin.setRawMode(true);
  try {
    let password = "";
    for await (const chunk of process.stdin) {
      const dati = chunk.toString();
      // Gestione Ctrl+C (\x03) e Ctrl+D (\x04) in modalità raw:
      // interrompe immediatamente restituendo una password vuota.
      if (dati.includes("\x03") || dati.includes("\x04")) {
        process.stdout.write("\n");
        return "";
      }
      password += dati;
      // Ferma alla prima riga (invio).
      const idx = password.indexOf("\n");
      if (idx >= 0) {
        password = password.slice(0, idx);
        break;
      }
      // Su Windows il ritorno a capo può essere \r\n.
      const idxCr = password.indexOf("\r");
      if (idxCr >= 0) {
        password = password.slice(0, idxCr);
        break;
      }
    }
    process.stdout.write("\n");
    return password;
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
  }
}

const password = await leggiPassword();

if (!password) {
  console.error("Errore: password mancante.");
  console.error("Uso: node scripts/genera-hash.js \"la-tua-password\"");
  console.error("     echo -n \"la-tua-password\" | node scripts/genera-hash.js");
  console.error("     node scripts/genera-hash.js  (modalità interattiva)");
  process.exit(1);
}

if (password.length < 8) {
  console.error("Errore: la password deve essere di almeno 8 caratteri.");
  process.exit(1);
}

if (password.length > 128) {
  console.error("Errore: la password non può superare 128 caratteri.");
  process.exit(1);
}

// Verifica la presence delle quattro classi di caratteri richieste dalla
// policy del cambio password (vedi src/pages/api/account/cambia-password.ts):
// maiuscola, minuscola, cifra, speciale. Evita di generare hash per password
// che poi l'utente non potrebbe usare come password attuale nel cambio.
const haMaiuscola = /[A-Z]/.test(password);
const haMinuscola = /[a-z]/.test(password);
const haCifra = /[0-9]/.test(password);
const haSpeciale = /[^A-Za-z0-9]/.test(password);
if (!(haMaiuscola && haMinuscola && haCifra && haSpeciale)) {
  const mancanti = [];
  if (!haMaiuscola) mancanti.push("una lettera maiuscola");
  if (!haMinuscola) mancanti.push("una lettera minuscola");
  if (!haCifra) mancanti.push("una cifra");
  if (!haSpeciale) mancanti.push("un carattere speciale");
  console.error(`Errore: la password deve contenere almeno ${mancanti.join(", ")}.`);
  process.exit(1);
}

const parametri = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
};

console.log("Generazione hash in corso (potrebbero volerci alcuni secondi)...");

const hashGenerato = await hash(password, parametri);

console.log("\nHash generato:");
console.log(hashGenerato);
console.log("\nCopia questo valore nel campo hash_password del database.");
