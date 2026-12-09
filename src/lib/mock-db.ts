export function getMockDataForQuery(query: string, args: unknown[]): Record<string, unknown>[] {
  const q = query.toLowerCase();

  if (q.includes("_test_connessione")) {
    return [{ valore: "verifica-fase-0-ok" }];
  }
  
  if (q.includes("from gruppi")) {
    if (q.includes("where id = ?")) {
      const id = (args[0] as number) || 1;
      return [{
        id,
        nome: id === 1 ? "Associazione Astrofili Aquilani" : "Osservatorio Astronomico d'Abruzzo",
        tipo: id === 1 ? "associazione" : "osservatorio",
        anno_fondazione: id === 1 ? 1985 : 2026,
        comune: id === 1 ? "L'Aquila" : "Teramo",
        provincia: id === 1 ? "AQ" : "TE",
        indirizzo: id === 1 ? "Via Campo Imperatore 10" : "Contrada Collurania",
        sito_web: "https://astroaquilani.example.it",
        email: "info@astroaquilani.example.it",
        telefono: "0862123456",
        descrizione: "Gruppo di astrofili attivo sul Gran Sasso d'Abruzzo dal 1985. Organizziamo serate osservative pubbliche e corsi di divulgazione astronomica.",
        logo_chiave_r2: id === 1 ? "/img/mock/foto1.jpg" : "/img/mock/foto2.jpg",
        stato: "approvato",
        social_json: null,
        data_iscrizione: "2026-01-10 12:00:00",
        aggiornato_il: "2026-06-23 12:00:00"
      }];
    }
    return [
      {
        id: 1,
        nome: "Associazione Astrofili Aquilani",
        tipo: "associazione",
        anno_fondazione: 1985,
        comune: "L'Aquila",
        provincia: "AQ",
        indirizzo: "Via Campo Imperatore 10",
        sito_web: "https://astroaquilani.example.it",
        email: "info@astroaquilani.example.it",
        telefono: "0862123456",
        descrizione: "Gruppo di astrofili attivo sul Gran Sasso d'Abruzzo dal 1985.",
        logo_chiave_r2: "/img/mock/foto1.jpg",
        social_json: null,
        stato: "approvato",
        data_iscrizione: "2026-01-10 12:00:00",
        aggiornato_il: "2026-06-23 12:00:00"
      },
      {
        id: 2,
        nome: "Osservatorio Astronomico d'Abruzzo",
        tipo: "osservatorio",
        anno_fondazione: 2026,
        comune: "Teramo",
        provincia: "TE",
        indirizzo: "Contrada Collurania",
        sito_web: "https://oa-abruzzo.example.it",
        email: "info@oa-abruzzo.example.it",
        telefono: "0861210490",
        descrizione: "Osservatorio scientifico e centro di divulgazione.",
        logo_chiave_r2: "/img/mock/foto2.jpg",
        social_json: null,
        stato: "approvato",
        data_iscrizione: "2026-01-15 12:00:00",
        aggiornato_il: "2026-06-23 12:00:00"
      }
    ];
  }
  
  if (q.includes("from account")) {
    return [{
      id: 999,
      nome: "Admin",
      cognome: "Demo",
      email: "admin@astroabruzzo.it",
      hash_password: "$argon2id$v=19$m=65536,t=3,p=1$m64obU6Pi1BrUAsUXwixKA$G8UWgkpwfY6ri3iWK8VDWGeQPj7scKcgBdeCTo6h7Qs",
      ruolo: "super_admin",
      // Invariante del sistema: i super_admin non hanno gruppo associato.
      id_gruppo: null,
      stato: "attivo",
      // Il mock comprende tutti i campi dell'interfaccia Account per garantire
      // coerenza con lo schema reale (migration 0012 ha aggiunto password_cambiata).
      password_cambiata: 1,
      creato_il: "2026-01-01 00:00:00",
      aggiornato_il: "2026-01-01 00:00:00"
    }];
  }

  if (q.includes("from articoli")) {
    if (q.includes("count(*)")) {
      return [{ totale: 2 }];
    }
    return [
      {
        id: 1,
        titolo: "La grande congiunzione planetaria del 2026",
        corpo: "Nel cielo estivo del 2026, assisteremo a una congiunzione eccezionale. L'evento sarà visibile ad occhio nudo da tutta la regione Abruzzo, in particolare dalle alture di Campo Imperatore. [[immagine:/img/mock/foto3.jpg|La congiunzione planetaria del 2026]] Si consiglia l'uso di un piccolo binocolo per distinguere i dettagli dei dischi planetari.",
        id_gruppo: 1,
        id_autore: 999,
        nome_autore: "Admin",
        cognome_autore: "Demo",
        nome_gruppo: "Associazione Astrofili Aquilani",
        stato_moderazione: "approvato",
        pubblicato_il: "2026-06-15 21:00:00",
        creato_il: "2026-06-14 10:00:00",
        aggiornato_il: "2026-06-14 10:00:00"
      },
      {
        id: 2,
        titolo: "Guida fotografica al cielo del Gran Sasso",
        corpo: "Il Gran Sasso offre uno dei cieli più bui d'Italia. In questa guida vedremo come fotografare la Via Lattea nel 2026 con attrezzatura base. [[immagine:/img/mock/foto4.jpg|La Via Lattea sopra il Gran Sasso]] Preparate il vostro treppiede e impostate tempi di esposizione intorno ai 15 secondi.",
        id_gruppo: 1,
        id_autore: 999,
        nome_autore: "Admin",
        cognome_autore: "Demo",
        nome_gruppo: "Associazione Astrofili Aquilani",
        stato_moderazione: "approvato",
        pubblicato_il: "2026-05-20 22:00:00",
        creato_il: "2026-05-19 11:00:00",
        aggiornato_il: "2026-05-19 11:00:00"
      }
    ];
  }

  if (q.includes("from fotografie")) {
    if (q.includes("count(*)")) {
      return [{ totale: 2 }];
    }
    return [
      {
        id: 1,
        titolo: "Nebulosa di Orione (M42)",
        chiave_r2: "/img/mock/foto5.jpg",
        id_gruppo: 1,
        id_autore: 999,
        nome_autore: "Admin",
        cognome_autore: "Demo",
        nome_gruppo: "Associazione Astrofili Aquilani",
        dati_acquisizione_json: JSON.stringify({
          strumento: "Telescopio Rifrattore 80mm",
          data_ripresa: "2026-01-15",
          luogo_ripresa: "Campo Imperatore",
          focale: "480mm",
          tempo_esposizione: "30x120s",
          iso: "800",
          numero_scatti: 30,
          sensore: "CMOS Dedicato",
          filtri: "L-Pro",
          elaborazione: "PixInsight"
        }),
        didascalia: "Uno scatto della splendida nebulosa di Orione effettuato a Gennaio 2026.",
        stato_moderazione: "approvato",
        pubblicata_il: "2026-01-20 23:00:00",
        creata_il: "2026-01-20 23:00:00",
        aggiornata_il: "2026-01-20 23:00:00"
      },
      {
        id: 2,
        titolo: "Via Lattea sul Gran Sasso",
        chiave_r2: "/img/mock/foto1.jpg",
        id_gruppo: 1,
        id_autore: 999,
        nome_autore: "Admin",
        cognome_autore: "Demo",
        nome_gruppo: "Associazione Astrofili Aquilani",
        dati_acquisizione_json: JSON.stringify({
          strumento: "Reflex Full Frame",
          data_ripresa: "2026-05-12",
          luogo_ripresa: "Rifugio Duca degli Abruzzi",
          focale: "14mm",
          tempo_esposizione: "15s",
          iso: "3200",
          numero_scatti: 1,
          sensore: "Sensore Reflex",
          filtri: "Nessuno",
          elaborazione: "Lightroom"
        }),
        didascalia: "La Via Lattea si innalza sopra il massiccio del Gran Sasso in una notte limpida.",
        stato_moderazione: "approvato",
        pubblicata_il: "2026-05-15 22:00:00",
        creata_il: "2026-05-15 22:00:00",
        aggiornata_il: "2026-05-15 22:00:00"
      }
    ];
  }

  if (q.includes("from eventi")) {
    if (q.includes("count(*)")) {
      return [{ totale: 2 }];
    }
    return [
      {
        id: 1,
        titolo: "Serata osservativa Campo Imperatore",
        descrizione: "Una serata dedicata all'osservazione dei pianeti e degli oggetti del profondo cielo con i telescopi dell'associazione.",
        data_inizio: "2026-07-15 21:00:00",
        data_fine: "2026-07-16 01:00:00",
        luogo: "Campo Imperatore (AQ)",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
        nome_gruppo: "Associazione Astrofili Aquilani",
        id_creatore: 999,
        stato_moderazione: "approvato",
        creato_il: "2026-06-20 10:00:00",
        aggiornato_il: "2026-06-20 10:00:00"
      },
      {
        id: 2,
        titolo: "Conferenza: Il cielo dell'Abruzzo",
        descrizione: "Conferenza divulgativa aperta al pubblico tenuta da esperti del settore.",
        data_inizio: "2026-08-20 18:00:00",
        data_fine: null,
        luogo: "Aula Magna Osservatorio Teramo",
        categoria: "conferenza",
        id_gruppo_organizzatore: 2,
        nome_gruppo: "Osservatorio Astronomico d'Abruzzo",
        id_creatore: 999,
        stato_moderazione: "approvato",
        creato_il: "2026-06-22 09:00:00",
        aggiornato_il: "2026-06-22 09:00:00"
      }
    ];
  }

  if (q.includes("from log_moderazione")) {
    return [
      {
        id: 1,
        id_moderatore: 999,
        tipo_entita: "account",
        id_entita: 1,
        azione: "account_approvato",
        creato_il: "2026-06-23 12:00:00",
        nota: "Account verificato e approvato automaticamente."
      }
    ];
  }

  if (q.includes("from sessioni")) {
    if (q.includes("count(*)")) {
      return [{ totale: 0 }];
    }
    return [];
  }

  if (q.includes("from media_uploads")) {
    if (q.includes("count(*)")) {
      return [{ totale: 0 }];
    }
    return [];
  }

  if (q.includes("from immagini_inline")) {
    if (q.includes("count(*)")) {
      return [{ totale: 0 }];
    }
    return [];
  }

  return [];
}
