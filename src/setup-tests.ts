/*
  Setup globale per i test di AstroAbruzzo.
  Fornisce:
  - polyfill per import.meta.env.BASE_URL
  - polyfill per crypto.randomUUID (già presente in Node 20+, ma sicuro)
  - silent console.error in test (per non inquinare l'output)
*/

// Silent console.error in test environment (i test negativi li provocano)
const originalConsoleError = console.error;
console.error = (...args: unknown[]) => {
  // Permetti override per test specifici tramite console.error.restore()
  if (typeof (globalThis as any).__suppressConsoleError === "boolean"
      ? (globalThis as any).__suppressConsoleError
      : true) {
    return;
  }
  originalConsoleError(...args);
};
(console.error as any).restore = () => {
  (globalThis as any).__suppressConsoleError = false;
};
(console.error as any).suppress = () => {
  (globalThis as any).__suppressConsoleError = true;
};

// Polyfill: import.meta.env in vitest (lo fornisce già, ma assicuriamo BASE_URL)
if (!(import.meta as any).env) {
  (import.meta as any).env = {};
}
if (!(import.meta as any).env.BASE_URL) {
  (import.meta as any).env.BASE_URL = "/";
}

// Forza GITHUB_PAGES a "false" per default nei test in modo che l'ambiente CI
// (che potrebbe definire GITHUB_PAGES=true) non infici l'esecuzione dei test standard.
process.env.GITHUB_PAGES = "false";
(import.meta as any).env.GITHUB_PAGES = "false";
