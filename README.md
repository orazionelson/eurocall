# eurocall

Pagina web per il telefono che mostra le call di finanziamento aperte e in arrivo, europee e della Regione Emilia-Romagna, ordinate per scadenza. Funziona nel browser, senza installazione, account o server: legge soltanto i file JSON di `data/`, aggiornati ogni giorno da GitHub Actions.

Progetto indipendente, non affiliato alla Commissione europea né alla Regione Emilia-Romagna. L'elenco non è completo, perché alcune call sono pubblicate solo sui siti dei singoli programmi; fa fede la pagina ufficiale di ogni call.

## Struttura

| Percorso | Contenuto |
|---|---|
| `index.html` | la pagina: HTML, CSS e JavaScript in un solo file; le funzioni pure sono in `<script id="core">` |
| `fonts/` | Inter e Space Grotesk (sottoinsieme latino), con le licenze OFL; nessuna richiesta a servizi esterni |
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
node scripts/collect.mjs --all    # anche le fonti regionali, per una prova locale
```

Se una fonte non risponde, o dà un numero di risultati fuori dai limiti o inferiore alla metà dell'ultima lettura, restano i suoi ultimi dati validi e il comando termina con codice 2.

Prove:

```
cd test
npm install && npx playwright install chromium
npm test             # prove unitarie (solo Node)
npm run test:e2e     # prove end-to-end in Chromium
```

## Pubblicazione su GitHub Pages

1. In *Settings → Pages* scegliere come sorgente **GitHub Actions**. Con un repository privato GitHub Pages richiede un piano a pagamento; il sito pubblicato è comunque pubblico.
2. Il workflow `update.yml` parte ogni giorno alle 4:23 UTC, a ogni push su `main` e a mano da *Actions → Dati e pubblicazione → Run workflow*. Raccoglie i dati, li salva con un commit in `data/` e pubblica il sito nello stesso workflow, perché i commit fatti con `GITHUB_TOKEN` non avviano altri workflow.
3. Il sito è all'indirizzo `https://<utente>.github.io/eurocall/`.

## Fonti

**Portale Funding & Tenders** della Commissione europea, API di ricerca pubblica (chiave `SEDIA`). La query è la stessa della pagina *Calls for proposals* del portale: tipi 1, 2, 8 e 17, stato aperto o in arrivo, `DATASOURCE` SEDIA, lingua inglese. La ricerca restituisce già descrizioni, condizioni e budget, quindi non servono richieste di dettaglio. Note sui dati:

- le call con tutte le scadenze passate ma ancora "aperte" per il portale restano nei dati e la pagina le nasconde, indicandone il numero;
- per i grant `deadlineDate` riporta sempre le 00:00; l'ora si prende dalle condizioni solo se compare subito dopo giorno e mese della scadenza, altrimenti la pagina mostra solo la data;
- per i finanziamenti a cascata l'ora di `deadlineDate` è l'ora di Bruxelles, anche se marcata `+0000`, come sul portale; il link corretto si ricava dal numero del campo `reference`.

**Regione Emilia-Romagna**: sito del PR FESR e portale della Regione, API REST di Plone (`++api++`). Si tengono le tipologie "Agevolazioni, finanziamenti, contributi" e "Manifestazioni di interesse"; i bandi senza scadenza compaiono solo se la fonte li dichiara attivi. `apertura_bando` non indica il fuso ma è in UTC.

**Condizioni di riuso dei dati regionali.** Non sono state trovate condizioni di riuso esplicite per i dati dei siti regionali. Per questo le due fonti regionali hanno `public: false` in `scripts/sources/rer.mjs`: il workflow non le legge e il sito pubblico non le mostra. Per attivarle, dopo averne verificato le condizioni, basta impostare `public: true`.

## Aggiungere una fonte

Un modulo in `scripts/sources/` esporta un oggetto con `id`, `label`, `short`, `home`, `lang`, `public`, `minTotal`, `maxTotal` e `collect({ fetch, signal, now, log })`, che restituisce `{ total, items }`. Ogni elemento di `items` è `{ call, detail }` nel formato di `data/calls.json` e di `data/details/`. Il modulo va aggiunto a `scripts/sources/index.mjs`, con le risposte reali in `test/fixtures/` e le prove in `test/unit.test.mjs`.

## Riservatezza

Non sono conservati nomi, email o telefoni dei referenti: i campi dei contatti non vengono letti e gli indirizzi email e i numeri di telefono rimasti nei testi sono rimossi. La pagina non usa cookie né strumenti di tracciamento; preferenze, preferiti e data dell'ultima visita restano nel `localStorage` del dispositivo.
