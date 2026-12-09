import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const isGithubPages = process.env.GITHUB_PAGES === "true";

const apiDir = path.join(rootDir, "src/pages/api");
const mediaDir = path.join(rootDir, "src/pages/media");
const apiTempDir = path.join(rootDir, "src/pages/.api-temp");
const mediaTempDir = path.join(rootDir, "src/pages/.media-temp");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/*
  Calcola un percorso di backup unico per la cartella indicata.
  Se <percorsoBase> esiste già, prova <percorsoBase>-2, <percorsoBase>-3, ecc.
  Restituisce il primo percorso libero.
*/
function calcolaPercorsoBackup(percorsoBase) {
  if (!fs.existsSync(percorsoBase)) return percorsoBase;
  let counter = 2;
  while (fs.existsSync(`${percorsoBase}-${counter}`)) {
    counter++;
  }
  return `${percorsoBase}-${counter}`;
}

async function renameWithRetry(src, dest, retries = 5, delay = 300) {
  for (let i = 0; i < retries; i++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err) {
      if ((err.code === "EPERM" || err.code === "EBUSY") && i < retries - 1) {
        console.log(`[Windows Lock] Directory occupata. Riprovo in ${delay}ms... (Tentativo ${i + 1}/${retries})`);
        await sleep(delay);
      } else {
        throw err;
      }
    }
  }
}

async function run() {
  // Recovery idempotente: se una build precedente è stata interrotta a metà
  // (crash, Ctrl+C, kill -9), le cartelle .api-temp/.media-temp potrebbero
  // esistere ancora con il contenuto delle rotte API/media. Ripristinale
  // prima di qualsiasi altra operazione per evitare uno stato inconsistente.

  // Pulizia preventiva dei backup .api-temp-bak* e .media-temp-bak* lasciati
  // da recovery precedenti. Queste cartelle non contengono stato utile per
  // la build corrente: la sorgente di verità è sempre src/pages/api e
  // src/pages/media, ripristinate da .api-temp/.media-temp. Lasciarle
  // accumulare causerebbe confusione e crescita dello spazio su disco.
  for (const prefix of [".api-temp-bak", ".media-temp-bak"]) {
    const pagesDir = path.join(rootDir, "src/pages");
    try {
      const entries = fs.existsSync(pagesDir) ? fs.readdirSync(pagesDir) : [];
      for (const entry of entries) {
        if (entry === prefix || entry.startsWith(`${prefix}-`)) {
          const fullPath = path.join(pagesDir, entry);
          fs.rmSync(fullPath, { recursive: true, force: true });
          console.log(`[Cleanup] Rimosso backup precedente: ${entry}`);
        }
      }
    } catch (err) {
      console.warn(`[Cleanup] Impossibile rimuovere ${prefix}*:`, err);
    }
  }

  if (fs.existsSync(apiTempDir)) {
    console.log("[Recovery] Trovata cartella .api-temp da build precedente interrotta. Ripristino...");
    try {
      // Se apiDir esiste già, è un caso anomalo: spostala in .api-temp-bak prima.
      // Se anche .api-temp-bak esiste, usa suffisso incrementale (.api-temp-bak-2, -3, ...).
      if (fs.existsSync(apiDir)) {
        const bakPath = calcolaPercorsoBackup(path.join(rootDir, "src/pages/.api-temp-bak"));
        fs.renameSync(apiDir, bakPath);
        console.log(`[Recovery] Cartella api/ esistente spostata in ${path.basename(bakPath)} per verifica manuale`);
      }
      await renameWithRetry(apiTempDir, apiDir);
      console.log("[Recovery] .api-temp ripristinata in api/");
    } catch (err) {
      console.error("[Recovery] Impossibile ripristinare .api-temp:", err);
      process.exit(2);
    }
  }
  if (fs.existsSync(mediaTempDir)) {
    console.log("[Recovery] Trovata cartella .media-temp da build precedente interrotta. Ripristino...");
    try {
      if (fs.existsSync(mediaDir)) {
        const bakPath = calcolaPercorsoBackup(path.join(rootDir, "src/pages/.media-temp-bak"));
        fs.renameSync(mediaDir, bakPath);
        console.log(`[Recovery] Cartella media/ esistente spostata in ${path.basename(bakPath)} per verifica manuale`);
      }
      await renameWithRetry(mediaTempDir, mediaDir);
      console.log("[Recovery] .media-temp ripristinata in media/");
    } catch (err) {
      console.error("[Recovery] Impossibile ripristinare .media-temp:", err);
      process.exit(2);
    }
  }

  const hasApi = fs.existsSync(apiDir);
  const hasMedia = fs.existsSync(mediaDir);

  if (isGithubPages) {
    console.log("Build per GitHub Pages rilevata. Spostamento temporaneo delle rotte SSR...");
    if (hasApi) {
      await renameWithRetry(apiDir, apiTempDir);
    }
    if (hasMedia) {
      await renameWithRetry(mediaDir, mediaTempDir);
    }
  }

  const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const astroProcess = spawn(cmd, ["astro", "build"], {
    cwd: rootDir,
    stdio: "inherit",
    shell: false,
  });

  astroProcess.on("close", async (code) => {
    if (isGithubPages) {
      console.log("Ripristino delle rotte SSR...");
      try {
        if (fs.existsSync(apiTempDir)) {
          await renameWithRetry(apiTempDir, apiDir);
        }
        if (fs.existsSync(mediaTempDir)) {
          await renameWithRetry(mediaTempDir, mediaDir);
        }
      } catch (err) {
        console.error("Errore durante il ripristino delle rotte SSR:", err);
        // Segnala fallimento cleanup anche se la build era ok
        process.exit(2);
      }
    }
    // Se code è null (killato da segnale), esci con 1 per non mascherare il fallimento
    process.exit(code === null ? 1 : code);
  });
}

run().catch((err) => {
  if (err.code === "EPERM" || err.code === "EBUSY") {
    console.error("\n==========================================================================");
    console.error("ERRORE: Impossibile rinominare la cartella delle rotte SSR (api/ o media/).");
    console.error("Questo accade solitamente su Windows se un altro processo tiene le cartelle bloccate.");
    console.error("SUGGERIMENTO: Assicurati di arrestare il server di sviluppo (npm run dev) o");
    console.error("qualsiasi terminale o editor che stia monitorando la cartella prima del build.");
    console.error("==========================================================================\n");
  } else {
    console.error("Errore nello script di build:", err);
  }
  process.exit(1);
});
