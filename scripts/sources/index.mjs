// Elenco delle fonti. Per aggiungerne una basta un modulo con id, etichette, public, minTotal, maxTotal
// e una funzione collect({ fetch, signal, now, log }) che restituisce { total, items: [{ call, detail }] }.
import { ecSource } from './ec-ft.mjs';
import { rerSource } from './rer.mjs';

export const sources = () => [
  ecSource(),
  rerSource({ id: 'rer-fesr', label: 'Sito del PR FESR Emilia-Romagna 2021-2027', short: 'PR FESR Emilia-Romagna',
    base: 'https://fesr.regione.emilia-romagna.it', prog: 'FESR-ER', plabel: 'PR FESR Emilia-Romagna', minTotal: 60 }),
  rerSource({ id: 'rer-portale', label: 'Portale della Regione Emilia-Romagna', short: 'Regione Emilia-Romagna',
    base: 'https://www.regione.emilia-romagna.it', prog: 'RER', plabel: 'Regione Emilia-Romagna', minTotal: 30 }),
];
