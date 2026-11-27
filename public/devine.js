// Reads what the title of a new task already says: « Dentiste Léo mercredi 16h30 #santé ».
// Dates, times and repetitions are taken out of the title; #catégorie and @prénom (one or more)
// too. A word that hints at one of my categories (« dentiste » → Santé) only picks it, the title
// keeps it.
import { ajouterJours, dateValide, dimanche, finDuMois, jourSemaine, premiere, weekend } from './dates.js';

// Same length as the text, so that a match found here is cut at the same place in the title.
const aplatir = s => [...s].map(c => (c.length === 1 ? c.normalize('NFD')[0].toLowerCase() : c)).join('').replace(/[’`]/g, '\'');
export const cle = s => aplatir(String(s).trim()).replace(/\s+/g, ' ');

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const J = JOURS.join('|');
const M = `${MOIS.join('|')}|janv|fevr?|avr|juil|sept|oct|nov|dec`;
const avant = '(?<![\\p{L}\\d])';
const apres = '(?![\\p{L}\\d])';
const motif = s => new RegExp(`${avant}(?:${s})${apres}`, 'gu');

// Words that hint at a category, by the category's name (cle).
const INDICES = {
  sante: ['dentiste', 'medecin', 'docteur', 'pediatre', 'pharmacie', 'ordonnance', 'vaccin', 'kine', 'ophtalmo', 'orthodontiste', 'mutuelle', 'prise de sang'],
  courses: ['acheter', 'courses', 'supermarche', 'marche', 'pain', 'lait', 'boulangerie', 'colis'],
  papiers: ['payer', 'facture', 'impots', 'assurance', 'attestation', 'formulaire', 'dossier', 'carte d\'identite', 'passeport', 'banque', 'cantine', 'declaration'],
  maison: ['poubelle', 'menage', 'aspirateur', 'lessive', 'linge', 'vaisselle', 'reparer', 'ranger', 'plantes', 'hotte', 'filtre'],
  enfants: ['ecole', 'creche', 'nounou', 'carnet', 'devoirs', 'goûter', 'gouter', 'stage'],
  travail: ['reunion', 'planning', 'conges', 'collegue', 'travail', 'boulot'],
  voiture: ['garage', 'vidange', 'pneus', 'controle technique', 'voiture', 'carrosserie'],
  jardin: ['tondre', 'tondeuse', 'haie', 'jardin', 'potager', 'pelouse'],
};

const MOTS_NOMBRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12 };
const nombre = s => (s ? MOTS_NOMBRES[s] ?? Number(s) : 1);
const uniteRecurrence = u => (u.startsWith('jour') ? 'jour' : u.startsWith('semaine') ? 'semaine' : u === 'mois' ? 'mois' : 'annee');

// The next day of that name, after today (« mercredi » said on a Wednesday is next week's).
const prochainJour = (aujourdhui, j) => ajouterJours(aujourdhui, ((j - jourSemaine(aujourdhui) + 6) % 7) + 1);

function dateDuJour(aujourdhui, jj, mm, aaaa) {
  const [a] = aujourdhui.split('-').map(Number);
  const essai = an => `${an}-${String(mm).padStart(2, '0')}-${String(jj).padStart(2, '0')}`;
  if (aaaa) return essai(aaaa < 100 ? 2000 + aaaa : aaaa);
  return essai(a) >= aujourdhui ? essai(a) : essai(a + 1);
}

// categories: mine [{ id, nom }]; personnes: [{ id, nom }]. Returns the cleaned title and the
// fields it set, plus `reconnus`, what was understood (for the « ✨ » hint).
export function deviner(titre, { aujourdhui, categories = [], personnes = [] }) {
  const plat = aplatir(titre);
  const coupes = [];
  const champs = {};
  const reconnus = new Set();
  const prendre = (re, faire) => {
    for (const m of plat.matchAll(re)) {
      if (coupes.some(([d, f]) => m.index < f && m.index + m[0].length > d)) continue;
      if (faire(m) === false) continue;
      coupes.push([m.index, m.index + m[0].length]);
    }
  };
  const fixer = (quand, echeance) => {
    // « 31/04 » is not a day: left in the title.
    if (champs.quand || !dateValide(echeance)) return false;
    Object.assign(champs, { quand, echeance });
    reconnus.add('date');
  };

  prendre(motif(`(?:chaque|tous les|toutes les)\\s+(?:(\\d+|${Object.keys(MOTS_NOMBRES).join('|')})\\s+)?(jours?|semaines?|mois|ans|annees?|${J})s?`), m => {
    if (champs.recurrence) return false;
    const unite = m[2];
    const j = JOURS.indexOf(unite) + 1;
    champs.recurrence = j ? { f: 'semaine', n: 1, jours: [j], mode: 'fixe' } : { f: uniteRecurrence(unite), n: nombre(m[1]), mode: 'fixe' };
    reconnus.add('répétition');
  });
  prendre(motif('apres[- ]demain'), () => fixer('date', ajouterJours(aujourdhui, 2)));
  prendre(motif('aujourd\'?hui|ce soir|ce matin|ce midi|cet apres-midi'), () => fixer('date', aujourdhui));
  prendre(motif('demain'), () => fixer('date', ajouterJours(aujourdhui, 1)));
  prendre(motif('ce week-?end|ce we'), () => fixer('date', weekend(aujourdhui)));
  prendre(motif('cette semaine'), () => fixer('semaine', dimanche(aujourdhui)));
  prendre(motif('ce mois(?:-ci| ci)?'), () => fixer('mois', finDuMois(aujourdhui)));
  prendre(motif(`(?:le\\s+)?(\\d{1,2}|1er)\\s+(${M})\\.?(?:\\s+(\\d{4}))?`), m => {
    const mm = MOIS.findIndex(x => x.startsWith(m[2])) + 1;
    return fixer('date', dateDuJour(aujourdhui, parseInt(m[1], 10), mm, m[3] && Number(m[3])));
  });
  prendre(motif('(?:le\\s+)?(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2}|\\d{4}))?'), m => {
    const [jj, mm] = [Number(m[1]), Number(m[2])];
    if (jj < 1 || jj > 31 || mm < 1 || mm > 12) return false;
    return fixer('date', dateDuJour(aujourdhui, jj, mm, m[3] && Number(m[3])));
  });
  prendre(motif(`(?:le\\s+|ce\\s+)?(${J})(?:\\s+prochain)?`), m => fixer('date', prochainJour(aujourdhui, JOURS.indexOf(m[1]) + 1)));
  prendre(motif('(?:a\\s+|vers\\s+)?(\\d{1,2})\\s*(?:h|:)\\s*(\\d{2})?'), m => {
    const [hh, mn] = [Number(m[1]), Number(m[2] ?? 0)];
    if (hh > 23 || mn > 59 || champs.heure) return false;
    champs.heure = `${String(hh).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
    reconnus.add('heure');
  });

  const parNom = (liste, mot) => liste.find(x => cle(x.nom) === mot) ?? liste.find(x => cle(x.nom).startsWith(mot));
  prendre(/#([\p{L}\d'-]+)/gu, m => {
    const c = parNom(categories, m[1]);
    if (!c) return false;
    champs.categorie_id = c.id;
    reconnus.add('catégorie');
  });
  prendre(/@([\p{L}\d'-]+)/gu, m => {
    const p = parNom(personnes, m[1]);
    if (!p) return false;
    champs.pour_ids = [...new Set([...champs.pour_ids ?? [], p.id])];
    reconnus.add('pour qui');
  });
  if (champs.categorie_id == null) {
    const parCle = new Map(categories.map(c => [cle(c.nom), c]));
    for (const [nom, mots] of Object.entries(INDICES)) {
      const c = parCle.get(nom);
      if (c && mots.some(mot => motif(mot.normalize('NFD').replace(/\p{M}/gu, '')).test(plat))) {
        champs.categorie_id = c.id;
        reconnus.add('catégorie');
        break;
      }
    }
  }

  // A time alone is for today; a repetition without a date starts on its first day.
  if (champs.heure && !champs.quand) fixer('date', aujourdhui);
  if (champs.heure && champs.quand !== 'date') delete champs.heure;
  if (champs.recurrence && champs.quand !== 'date') {
    Object.assign(champs, { quand: 'date', echeance: premiere(champs.recurrence, aujourdhui) });
  }

  let reste = [...titre];
  // Cut by code points: same positions as in `plat`, built the same way.
  const indices = [];
  let i = 0;
  for (const c of reste) {
    indices.push(i);
    i += c.length === 1 ? 1 : c.length;
  }
  reste = reste.filter((c, k) => !coupes.some(([d, f]) => indices[k] >= d && indices[k] < f)).join('');
  reste = reste.replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').replace(/\s+(?:à|a|le|pour|vers)$/i, '').trim();
  if (reste) reste = reste[0].toUpperCase() + reste.slice(1);
  return { titre: reste || titre.trim(), ...champs, reconnus: [...reconnus] };
}
