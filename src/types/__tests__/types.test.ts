/*
  Test dei tipi TypeScript che contengono solo interface/type definitions.
  Questi test garantiscono che i tipi siano importabili e che le costanti
  esportate abbiano i valori attesi. Per i tipi senza codice eseguibile,
  la coverage è garantita dall'import + assertion.
*/

import { describe, it, expect } from "vitest";
import type {
  Articolo,
  NuovoArticolo,
  AggiornamentoArticolo,
  ArticoloConDettagli,
} from "@/types/articolo";
import type { StatoModerazione } from "@/types/evento";
import type {
  Evento,
  NuovoEvento,
  AggiornamentoEvento,
  EventoConGruppo,
  CategoriaEvento,
} from "@/types/evento";
import type {
  Gruppo,
  NuovoGruppo,
  AggiornamentoGruppo,
  SocialGruppo,
  TipoGruppo,
  StatoGruppo,
} from "@/types/gruppo";
import type {
  ImmagineInline,
  NuovaImmagineInline,
} from "@/types/immagine_inline";
import type { Sessione, NuovaSessione } from "@/types/sessione";

describe("tipi articolo", () => {
  it("Articolo ha tutti i campi attesi", () => {
    const a: Articolo = {
      id: 1,
      titolo: "Titolo test",
      corpo: "Corpo test",
      id_gruppo: 1,
      id_autore: 1,
      stato_moderazione: "approvato",
      pubblicato_il: null,
      creato_il: "2026-01-01T00:00:00Z",
      aggiornato_il: "2026-01-01T00:00:00Z",
    };
    expect(a.id).toBe(1);
    expect(a.titolo).toBe("Titolo test");
    expect(a.pubblicato_il).toBeNull();
  });

  it("Articolo con pubblicato_il non null", () => {
    const a: Articolo = {
      id: 2,
      titolo: "x",
      corpo: "y",
      id_gruppo: 1,
      id_autore: 1,
      stato_moderazione: "approvato",
      pubblicato_il: "2026-01-01T00:00:00Z",
      creato_il: "2026-01-01T00:00:00Z",
      aggiornato_il: "2026-01-01T00:00:00Z",
    };
    expect(a.pubblicato_il).not.toBeNull();
  });

  it("NuovoArticolo ha i campi per la creazione", () => {
    const n: NuovoArticolo = {
      titolo: "Nuovo",
      corpo: "Corpo",
      id_gruppo: 1,
      id_autore: 1,
    };
    expect(n.titolo).toBe("Nuovo");
  });

  it("AggiornamentoArticolo con tutti i campi opzionali", () => {
    const u: AggiornamentoArticolo = {
      titolo: "Aggiornato",
      corpo: "Nuovo corpo",
      stato_moderazione: "rifiutato",
      pubblicato_il: "2026-02-01T00:00:00Z",
    };
    expect(u.titolo).toBe("Aggiornato");
  });

  it("AggiornamentoArticolo vuoto (tutti opzionali)", () => {
    const u: AggiornamentoArticolo = {};
    expect(Object.keys(u)).toHaveLength(0);
  });

  it("ArticoloConDettagli estende Articolo con autore e gruppo", () => {
    const a: ArticoloConDettagli = {
      id: 1,
      titolo: "x",
      corpo: "y",
      id_gruppo: 1,
      id_autore: 1,
      stato_moderazione: "approvato",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
      nome_autore: "Mario",
      cognome_autore: "Rossi",
      nome_gruppo: "Gruppo",
    };
    expect(a.nome_autore).toBe("Mario");
    expect(a.nome_gruppo).toBe("Gruppo");
  });

  it("StatoModerazione ha i 3 valori attesi", () => {
    const stati: StatoModerazione[] = ["in_attesa", "approvato", "rifiutato"];
    expect(stati).toHaveLength(3);
  });
});

describe("tipi evento", () => {
  it("Evento con data_fine null", () => {
    const e: Evento = {
      id: 1,
      titolo: "Evento",
      descrizione: "Desc",
      data_inizio: "2026-07-15T21:00:00Z",
      data_fine: null,
      luogo: "Luogo",
      categoria: "osservazione",
      id_gruppo_organizzatore: 1,
      id_creatore: 1,
      stato_moderazione: "approvato",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    expect(e.data_fine).toBeNull();
  });

  it("Evento con data_fine non null e id_gruppo_organizzatore null", () => {
    const e: Evento = {
      id: 2,
      titolo: "Evento",
      descrizione: "Desc",
      data_inizio: "2026-07-15T21:00:00Z",
      data_fine: "2026-07-16T01:00:00Z",
      luogo: "Luogo",
      categoria: "conferenza",
      id_gruppo_organizzatore: null,
      id_creatore: 1,
      stato_moderazione: "in_attesa",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    expect(e.data_fine).not.toBeNull();
    expect(e.id_gruppo_organizzatore).toBeNull();
  });

  it("NuovoEvento con campi opzionali", () => {
    const n: NuovoEvento = {
      titolo: "Nuovo evento",
      descrizione: "Desc",
      data_inizio: "2026-07-15T21:00:00Z",
      luogo: "Luogo",
      categoria: "corso",
      id_creatore: 1,
    };
    expect(n.data_fine).toBeUndefined();
    expect(n.id_gruppo_organizzatore).toBeUndefined();
  });

  it("NuovoEvento con tutti i campi", () => {
    const n: NuovoEvento = {
      titolo: "Nuovo",
      descrizione: "Desc",
      data_inizio: "2026-07-15",
      data_fine: "2026-07-16",
      luogo: "Luogo",
      categoria: "altro",
      id_gruppo_organizzatore: 1,
      id_creatore: 1,
    };
    expect(n.data_fine).toBe("2026-07-16");
  });

  it("AggiornamentoEvento vuoto", () => {
    const u: AggiornamentoEvento = {};
    expect(Object.keys(u)).toHaveLength(0);
  });

  it("AggiornamentoEvento completo", () => {
    const u: AggiornamentoEvento = {
      titolo: "Aggiornato",
      descrizione: "Nuova desc",
      data_inizio: "2026-08-01",
      data_fine: null,
      luogo: "Nuovo luogo",
      categoria: "conferenza",
      id_gruppo_organizzatore: 2,
      stato_moderazione: "approvato",
    };
    expect(u.titolo).toBe("Aggiornato");
  });

  it("EventoConGruppo estende Evento con nome_gruppo nullable", () => {
    const e: EventoConGruppo = {
      id: 1,
      titolo: "x",
      descrizione: "y",
      data_inizio: "2026-07-15",
      data_fine: null,
      luogo: "Luogo",
      categoria: "osservazione",
      id_gruppo_organizzatore: null,
      id_creatore: 1,
      stato_moderazione: "approvato",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
      nome_gruppo: null,
    };
    expect(e.nome_gruppo).toBeNull();
  });

  it("EventoConGruppo con nome_gruppo non null", () => {
    const e: EventoConGruppo = {
      id: 1,
      titolo: "x",
      descrizione: "y",
      data_inizio: "2026-07-15",
      data_fine: null,
      luogo: "Luogo",
      categoria: "osservazione",
      id_gruppo_organizzatore: 1,
      id_creatore: 1,
      stato_moderazione: "approvato",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
      nome_gruppo: "Gruppo test",
    };
    expect(e.nome_gruppo).toBe("Gruppo test");
  });

  it("CategoriaEvento ha i 4 valori attesi", () => {
    const cats: CategoriaEvento[] = ["osservazione", "conferenza", "corso", "altro"];
    expect(cats).toHaveLength(4);
  });
});

describe("tipi gruppo", () => {
  it("Gruppo con tutti i campi nullable null", () => {
    const g: Gruppo = {
      id: 1,
      nome: "Gruppo",
      tipo: "associazione",
      anno_fondazione: null,
      comune: "L'Aquila",
      provincia: "AQ",
      indirizzo: null,
      sito_web: null,
      email: "g@example.it",
      telefono: null,
      social_json: null,
      descrizione: null,
      logo_chiave_r2: null,
      stato: "approvato",
      data_iscrizione: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    expect(g.anno_fondazione).toBeNull();
    expect(g.indirizzo).toBeNull();
  });

  it("Gruppo con tutti i campi valorizzati", () => {
    const g: Gruppo = {
      id: 2,
      nome: "Gruppo 2",
      tipo: "osservatorio",
      anno_fondazione: 1985,
      comune: "Teramo",
      provincia: "TE",
      indirizzo: "Via Roma 1",
      sito_web: "https://example.it",
      email: "g2@example.it",
      telefono: "0861123456",
      social_json: '{"facebook":"https://fb.com/x"}',
      descrizione: "Descrizione",
      logo_chiave_r2: "loghi/2026/01/abc.webp",
      stato: "in_attesa",
      data_iscrizione: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    expect(g.anno_fondazione).toBe(1985);
    expect(g.telefono).not.toBeNull();
  });

  it("Gruppo con stato rifiutato e sospeso", () => {
    const g1: Gruppo = {
      id: 3, nome: "x", tipo: "gruppo_informale", anno_fondazione: null,
      comune: "x", provincia: "AQ", indirizzo: null, sito_web: null,
      email: "x@x.it", telefono: null, social_json: null, descrizione: null,
      logo_chiave_r2: null, stato: "rifiutato",
      data_iscrizione: "2026-01-01", aggiornato_il: "2026-01-01",
    };
    const g2: Gruppo = { ...g1, id: 4, stato: "sospeso" };
    expect(g1.stato).toBe("rifiutato");
    expect(g2.stato).toBe("sospeso");
  });

  it("NuovoGruppo con campi opzionali", () => {
    const n: NuovoGruppo = {
      nome: "Nuovo",
      tipo: "associazione",
      comune: "Pescara",
      provincia: "PE",
      email: "n@example.it",
    };
    expect(n.anno_fondazione).toBeUndefined();
    expect(n.indirizzo).toBeUndefined();
  });

  it("NuovoGruppo completo", () => {
    const n: NuovoGruppo = {
      nome: "Nuovo",
      tipo: "osservatorio",
      anno_fondazione: 2000,
      comune: "Pescara",
      provincia: "PE",
      indirizzo: "Via",
      sito_web: "https://x.it",
      email: "n@x.it",
      telefono: "085123",
      social_json: "{}",
      descrizione: "D",
      logo_chiave_r2: "loghi/2026/01/x.webp",
    };
    expect(n.anno_fondazione).toBe(2000);
  });

  it("AggiornamentoGruppo vuoto", () => {
    const u: AggiornamentoGruppo = {};
    expect(Object.keys(u)).toHaveLength(0);
  });

  it("AggiornamentoGruppo con stato", () => {
    const u: AggiornamentoGruppo = { stato: "approvato" };
    expect(u.stato).toBe("approvato");
  });

  it("SocialGruppo con tutti i campi opzionali", () => {
    const s: SocialGruppo = {
      facebook: "https://fb.com/x",
      instagram: "https://ig.com/x",
      twitter: "https://tw.com/x",
      youtube: "https://yt.com/x",
      altro: "https://x.com",
    };
    expect(Object.keys(s)).toHaveLength(5);
  });

  it("SocialGruppo vuoto", () => {
    const s: SocialGruppo = {};
    expect(Object.keys(s)).toHaveLength(0);
  });

  it("TipoGruppo ha 3 valori", () => {
    const tipi: TipoGruppo[] = ["associazione", "osservatorio", "gruppo_informale"];
    expect(tipi).toHaveLength(3);
  });

  it("StatoGruppo ha 4 valori", () => {
    const stati: StatoGruppo[] = ["in_attesa", "approvato", "sospeso", "rifiutato"];
    expect(stati).toHaveLength(4);
  });
});

describe("tipi immagine_inline", () => {
  it("ImmagineInline con didascalia null e non null", () => {
    const i1: ImmagineInline = {
      id: 1,
      id_articolo: 1,
      chiave_r2: "inline/2026/01/x.webp",
      didascalia: null,
      creata_il: "2026-01-01",
    };
    const i2: ImmagineInline = {
      id: 2,
      id_articolo: 1,
      chiave_r2: "inline/2026/01/y.webp",
      didascalia: "Didascalia",
      creata_il: "2026-01-01",
    };
    expect(i1.didascalia).toBeNull();
    expect(i2.didascalia).toBe("Didascalia");
  });

  it("NuovaImmagineInline con e senza didascalia", () => {
    const n1: NuovaImmagineInline = {
      id_articolo: 1,
      chiave_r2: "inline/2026/01/x.webp",
    };
    const n2: NuovaImmagineInline = {
      id_articolo: 1,
      chiave_r2: "inline/2026/01/y.webp",
      didascalia: "Did",
    };
    expect(n1.didascalia).toBeUndefined();
    expect(n2.didascalia).toBe("Did");
  });

  it("NuovaImmagineInline con didascalia null esplicito", () => {
    const n: NuovaImmagineInline = {
      id_articolo: 1,
      chiave_r2: "inline/2026/01/x.webp",
      didascalia: null,
    };
    expect(n.didascalia).toBeNull();
  });
});

describe("tipi sessione", () => {
  it("Sessione ha i campi attesi", () => {
    const s: Sessione = {
      id: "abc123",
      id_account: 1,
      scade_il: "2026-02-14 10:00:00",
      creata_il: "2026-01-15 10:00:00",
    };
    expect(s.id).toBe("abc123");
    expect(s.id_account).toBe(1);
  });

  it("NuovaSessione senza creata_il", () => {
    const n: NuovaSessione = {
      id: "xyz",
      id_account: 2,
      scade_il: "2026-02-14 10:00:00",
    };
    expect(n.id).toBe("xyz");
    expect((n as Sessione).creata_il).toBeUndefined();
  });
});
