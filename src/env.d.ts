/*
  Dichiarazioni di tipo per i runtime Cloudflare e le variabili d'ambiente.
  Questi tipi rendono type-safe l'accesso a DB, MEDIA e alle env vars
  tramite Astro.locals.runtime.env e import.meta.env.
*/

/// <reference types="astro/client" />
/// <reference types="@cloudflare/workers-types" />

type AmbienteCloudflare = {
  // Binding D1 - database SQLite
  DB: D1Database;

  // Binding R2 - storage oggetti
  MEDIA: R2Bucket;

  // Variabili d'ambiente
  AMBIENTE: string;
  SUPER_ADMIN_EMAIL: string;
  RESEND_API_KEY: string;
  EMAIL_MITTENTE: string;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  CRON_SECRET: string;
  SITO_DOMINIO: string;
};

declare namespace App {
  interface Locals {
    runtime: {
      env: AmbienteCloudflare;
    };
    // Account autenticato corrente (null se non autenticato)
    account: import("@/types").AccountPubblico | null;
  }
}

interface ImportMetaEnv {
  readonly AMBIENTE: string;
  readonly SUPER_ADMIN_EMAIL: string;
  readonly RESEND_API_KEY: string;
  readonly EMAIL_MITTENTE: string;
  readonly TURNSTILE_SITE_KEY: string;
  readonly TURNSTILE_SECRET_KEY: string;
  readonly CRON_SECRET: string;
  readonly SITO_DOMINIO: string;
  // Flag di build: "true" quando si produce la build statica per GitHub Pages.
  // Letta in middleware.ts, require-auth.ts e in alcune pagine per attivare
  // la modalità demo con dati mock.
  readonly GITHUB_PAGES: string;
  // Base URL pubblica della build, definita da Astro (default "/"). Usata
  // per costruire link relativi corretti in presenza di base path.
  readonly BASE_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
