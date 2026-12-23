# eurocall

eurocall è una pagina web che raccoglie le call di finanziamento europee aperte e in arrivo, insieme ai bandi della Regione Emilia-Romagna, e le ordina per scadenza. Si consulta dal browser del telefono o del computer, senza installazioni né account, ed è pensata per enti di ricerca, imprese, associazioni e professionisti che cercano un finanziamento per un progetto e vogliono sapere quali call scadono e quando.

Ogni mattina una raccolta automatica legge il portale Funding & Tenders della Commissione europea, che pubblica le call di Horizon Europe, Erasmus+, Europa digitale, LIFE e degli altri programmi a gestione diretta, e i siti del PR FESR e della Regione Emilia-Romagna. La pagina permette di cercare per titolo, codice o tema e di filtrare le call per programma, area di Horizon Europe, stato, tipo, fonte e mese di scadenza. Oltre all'elenco offre tre viste d'insieme, cioè un mosaico con un tassello per programma o area, tanto più grande quante più call contiene, una tabella che incrocia programmi e mesi di scadenza e un calendario che colora i giorni con almeno una scadenza; da ogni tassello, casella o giorno si arriva all'elenco delle call corrispondenti. Nelle preferenze si indicano i programmi e le parole chiave di interesse, e la pagina segnala le call nuove dall'ultima visita. Le call si salvano fra i preferiti, che restano soltanto sul dispositivo, e la scadenza si aggiunge al proprio calendario con un file .ics. Ogni scheda rimanda alla pagina ufficiale della call, che resta il riferimento per termini e documenti.

Il sito è pubblicato su GitHub Pages all'indirizzo [orazionelson.github.io/eurocall](https://orazionelson.github.io/eurocall/).

Progetto indipendente, non affiliato alla Commissione europea né alla Regione Emilia-Romagna.

## Struttura

| Percorso | Contenuto |
|---|---|
| `index.html` | la pagina: HTML, CSS e JavaScript in un solo file; le funzioni pure sono in `<script id="core">` |
| `fonts/` | Bricolage Grotesque e Figtree (sottoinsieme latino), con le licenze OFL; nessuna richiesta a servizi esterni |
| `img/` | icona del sito e immagine di anteprima per chat e social (Open Graph) |
| `data/calls.json` | elenco leggero: stato delle fonti, data di aggiornamento e una riga per call |
| `data/details/<id>.json` | descrizione, condizioni, budget e aggiornamenti di ogni call, con l'HTML già ripulito |
| `scripts/collect.mjs` | raccolta dei dati, Node 22 senza dipendenze |
| `scripts/sources/` | un modulo per fonte; `index.mjs` le elenca |
| `test/` | prove unitarie ed end-to-end sulle risposte reali salvate in `test/fixtures/` |
| `.github/workflows/` | `test.yml` (prove) e `update.yml` (raccolta, commit, pubblicazione) |

## Avvio in locale

La pagina legge i dati con `fetch`, quindi va servita da un server, anche minimo:

```
python3 -m http.server 8000      # poi http://localhost:8000/
```

Per aggiornare i dati (serve Node 22):

```
node scripts/collect.mjs          # solo le fonti pubbliche
node scripts/collect.mjs --all    # anche le fonti con public: false, per una prova locale
```

Se una fonte non risponde, o dà un numero di risultati fuori dai limiti o inferiore alla metà dell'ultima lettura, restano i suoi ultimi dati validi e il comando termina con codice 2.

Prove:

```
cd test
npm install && npx playwright install chromium
npm test             # prove unitarie (solo Node)
npm run test:e2e     # prove end-to-end in Chromium
```

## Fonti

**Portale Funding & Tenders** della Commissione europea, API di ricerca pubblica (chiave `SEDIA`). La query è la stessa della pagina *Calls for proposals* del portale: tipi 1, 2, 8 e 17, stato aperto o in arrivo, `DATASOURCE` SEDIA, lingua inglese. La ricerca restituisce già descrizioni, condizioni e budget, quindi non servono richieste di dettaglio. Note sui dati:

- le call con tutte le scadenze passate ma ancora "aperte" per il portale restano nei dati e la pagina le nasconde, indicandone il numero;
- per i grant `deadlineDate` riporta sempre le 00:00; l'ora si prende dalle condizioni solo se compare subito dopo giorno e mese della scadenza, altrimenti la pagina mostra solo la data;
- per i finanziamenti a cascata l'ora di `deadlineDate` è l'ora di Bruxelles, anche se marcata `+0000`, come sul portale; il link corretto si ricava dal numero del campo `reference`.

**Regione Emilia-Romagna**: sito del PR FESR e portale della Regione, API REST di Plone (`++api++`). Si tengono le tipologie "Agevolazioni, finanziamenti, contributi" e "Manifestazioni di interesse"; i bandi senza scadenza compaiono solo se la fonte li dichiara attivi. `apertura_bando` non indica il fuso ma è in UTC.

**Dati regionali.** Sono pubblicati senza licenza espressa, quindi sono aperti per l'art. 52, comma 2, del CAD.

## Aggiungere una fonte

Un modulo in `scripts/sources/` esporta un oggetto con `id`, `label`, `short`, `home`, `lang`, `public`, `minTotal`, `maxTotal` e `collect({ fetch, signal, now, log })`, che restituisce `{ total, items }`. Ogni elemento di `items` è `{ call, detail }` nel formato di `data/calls.json` e di `data/details/`. Il modulo va aggiunto a `scripts/sources/index.mjs`, con le risposte reali in `test/fixtures/` e le prove in `test/unit.test.mjs`.

## Riservatezza

Non sono conservati nomi, email o telefoni dei referenti: i campi dei contatti non vengono letti e gli indirizzi email e i numeri di telefono rimasti nei testi sono rimossi. La pagina non usa cookie né strumenti di tracciamento; preferenze, preferiti e data dell'ultima visita restano nel `localStorage` del dispositivo.

## Licenza

Il codice è distribuito con licenza MIT (file `LICENSE`). I caratteri Bricolage Grotesque e Figtree mantengono la licenza OFL e il marchio GitHub, tratto dalle Octicons, la licenza MIT. I dati pubblicati restano soggetti alle condizioni delle rispettive fonti.
