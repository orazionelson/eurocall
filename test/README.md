# Prove di eurocall

Le prove non usano la rete. La raccolta viene eseguita su risposte reali delle fonti salvate in `fixtures/` (contatti sostituiti), con un `fetch` finto; le prove end-to-end aprono la pagina su un server locale con l'orologio fermo al 20 dicembre 2026.

```
cd test
npm install && npx playwright install chromium
npm test            # prove unitarie (solo Node)
npm run test:e2e    # prove end-to-end in Chromium
npm run test:all    # tutte
```

`CHROME_PATH` indica un Chrome già installato; `PLAYWRIGHT_MODULE` un'installazione di Playwright diversa da quella locale.

| File | Cosa verifica o fornisce |
|---|---|
| `unit.test.mjs` | ripulitura dell'HTML e dei contatti, date e ora di Bruxelles, ora delle scadenze dal testo, call a due fasi, CERV, DUT ed EUCF, finanziamenti a cascata, NEB, budget, bandi regionali (orari, senza scadenza, destinatari, doppioni), fonti non pubbliche, guasto di una fonte, numero anomalo di risultati, prima comparsa, filtri e ordinamento, file .ics |
| `e2e.test.mjs` | primo avvio e seconda apertura, parole chiave, filtri e ricerca, tastiera, dettaglio, ripulitura dell'HTML nel browser, preferiti, segno "nuova", avvisi di fonte guasta e dati vecchi, contrasto WCAG AA nei due temi, telefono a 375 px |
| `fixtures/ec/` | campione di 11 risultati reali dell'API Funding & Tenders e le faccette della stessa query |
| `fixtures/rer/` | elenchi dei due siti regionali e dettagli dei bandi FESR non scaduti |
| `lib/fixtures.mjs` | `fetch` finto e raccolta di prova in una cartella temporanea |
| `lib/server.mjs` | server di prova per la pagina, i caratteri e i dati |
