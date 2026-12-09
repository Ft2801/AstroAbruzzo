/*
  File indice del modulo di autenticazione.
*/

export { hashPassword, verificaPassword } from "./password";
export {
  generaTokenSessione,
  hashTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  costruisciCookieEliminazione,
  leggiTokenSessione,
  NOME_COOKIE,
} from "./sessioni";
export {
  secondiRimanentiDiBlocco,
  registraTentativoFallito,
  azzeraContatoreTentativi,
  pulisciVociScadute,
} from "./rate-limiter";
export {
  requireAuth,
  ottieniAccountDaLocals,
  haRuolo,
} from "./require-auth";
export { generaPasswordCasuale } from "./password-casuale";
export { HASH_DEMO_ADMIN_NOTO } from "./demo-account";
export { confrontaTempoCostante } from "./confronta-tempo-costante";
