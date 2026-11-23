// Calendar arithmetic on days written 'YYYY-MM-DD', shared by the server and the pages.
// A day is handled at noon UTC, so that no change of time ever moves it; "today" is the
// day at home (FUSEAU), whatever the clock of the machine.
export const FUSEAU = 'Europe/Paris';

const deux = n => String(n).padStart(2, '0');
const versDate = j => new Date(`${j}T12:00:00Z`);
const versJour = d => d.toISOString().slice(0, 10);

export const dateValide = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && versJour(versDate(s)) === s;
export const heureValide = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// The day and the time at home at a given instant.
export function maintenantMaison(instant = new Date(), fuseau = FUSEAU) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map(x => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
}

export function ajouterJours(j, n) {
  const d = versDate(j);
  d.setUTCDate(d.getUTCDate() + n);
  return versJour(d);
}
export const ecart = (de, a) => Math.round((versDate(a) - versDate(de)) / 86400000);
// 1 = Monday … 7 = Sunday.
export const jourSemaine = j => versDate(j).getUTCDay() || 7;
export const lundi = j => ajouterJours(j, 1 - jourSemaine(j));
export const dimanche = j => ajouterJours(j, 7 - jourSemaine(j));
// Saturday of this week, or today during the week-end.
export const weekend = j => (jourSemaine(j) >= 6 ? j : ajouterJours(j, 6 - jourSemaine(j)));
const joursDuMois = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();

// Day `jj` of a month (m may run past 12), or its last day when the month is shorter
// (31 → 30, 29 February → 28); jj = -1 is always the last day.
function jourDuMois(a, m, jj) {
  const d = new Date(Date.UTC(a, m - 1, 1, 12));
  const [an, mois] = [d.getUTCFullYear(), d.getUTCMonth() + 1];
  const max = joursDuMois(an, mois);
  return `${an}-${deux(mois)}-${deux(jj === -1 ? max : Math.min(jj, max))}`;
}
export const finDuMois = j => jourDuMois(...j.split('-').slice(0, 2).map(Number), -1);
const moisEntre = (de, a) => {
  const [ya, ma] = de.split('-').map(Number);
  const [yb, mb] = a.split('-').map(Number);
  return (yb - ya) * 12 + mb - ma;
};

// ---------- recurrences ----------
// { f: 'jour' | 'semaine' | 'mois' | 'annee', n: every n of them, jours: [1-7] (weeks),
//   jm: day of the month, -1 = the last (months, years), mode: 'fixe' | 'apres' }
// The day of a month or a year is kept in jm, so that the 31st clipped to 30 April comes back
// on 31 May, and 29 February on the 29th in leap years.
// 'fixe': on its dates, even when done late; 'apres': n days/weeks/… after it was last done.

export const FREQUENCES = ['jour', 'semaine', 'mois', 'annee'];

// A clean copy of a recurrence, or null; throws a RangeError (in French) when it makes no sense.
export function normaliserRecurrence(r) {
  if (r == null || r === '') return null;
  if (typeof r !== 'object' || !FREQUENCES.includes(r.f)) throw new RangeError('Récurrence inconnue.');
  const n = Number(r.n ?? 1);
  if (!Number.isInteger(n) || n < 1 || n > 99) throw new RangeError('L’intervalle doit aller de 1 à 99.');
  const sortie = { f: r.f, n, mode: r.mode === 'apres' ? 'apres' : 'fixe' };
  if (r.f === 'semaine' && Array.isArray(r.jours) && r.jours.length) {
    const jours = [...new Set(r.jours.map(Number))].sort((a, b) => a - b);
    if (jours.some(j => !Number.isInteger(j) || j < 1 || j > 7)) throw new RangeError('Jour de la semaine inconnu.');
    sortie.jours = jours;
  }
  if ((r.f === 'mois' || r.f === 'annee') && r.jm != null) {
    const jm = Number(r.jm);
    if (!(jm === -1 || (Number.isInteger(jm) && jm >= 1 && jm <= 31))) throw new RangeError('Jour du mois inconnu.');
    sortie.jm = jm;
  }
  return sortie;
}

// The first day of the series that starts on `ancre`, after `apres` (and never before `ancre`).
export function suivante(r, ancre, apres) {
  if (r.f === 'jour') {
    const k = Math.max(0, Math.floor(ecart(ancre, apres) / r.n) + 1);
    return ajouterJours(ancre, k * r.n);
  }
  if (r.f === 'semaine') {
    const jours = r.jours ?? [jourSemaine(ancre)];
    const debut = lundi(ancre);
    for (let k = Math.max(0, Math.floor(ecart(debut, apres) / (7 * r.n))); ; k++) {
      const semaine = ajouterJours(debut, 7 * r.n * k);
      for (const j of jours) {
        const c = ajouterJours(semaine, j - 1);
        if (c > apres && c >= ancre) return c;
      }
    }
  }
  const [a, m, j] = ancre.split('-').map(Number);
  const pas = r.f === 'mois' ? r.n : 12 * r.n;
  const jj = r.jm ?? j;
  for (let k = Math.max(0, Math.floor(moisEntre(ancre, apres) / pas) - 1); ; k++) {
    const c = jourDuMois(a, m + pas * k, jj);
    if (c > apres && c >= ancre) return c;
  }
}

// The first day due from today on, for a new recurring task.
export const premiere = (r, aujourdhui) => suivante(r, aujourdhui, ajouterJours(aujourdhui, -1));

// The day a recurring task comes back once done today. A late one never piles up: the next
// date is always after today.
export function prochaine(r, echeance, aujourdhui) {
  if (r.mode === 'apres') {
    const { jours, jm, ...simple } = r;
    return suivante(simple, aujourdhui, aujourdhui);
  }
  const ancre = echeance ?? aujourdhui;
  return suivante(r, ancre, ancre > aujourdhui ? ancre : aujourdhui);
}

// ---------- words ----------

export const NOMS_JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre',
  'octobre', 'novembre', 'décembre'];
const liste = mots => (mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots.at(-1)}` : mots[0]);

// « chaque lundi », « tous les 3 jours après la dernière fois », « chaque année le 5 janvier »…
export function texteRecurrence(r, echeance) {
  if (!r) return '';
  const n = r.n;
  let t;
  if (r.f === 'jour') t = n === 1 ? 'chaque jour' : `tous les ${n} jours`;
  else if (r.f === 'semaine') {
    const jours = r.mode === 'apres' ? null : r.jours ?? (echeance ? [jourSemaine(echeance)] : null);
    const noms = jours && liste(jours.map(j => NOMS_JOURS[j - 1]));
    if (n === 1) t = noms ? `chaque ${noms}` : 'chaque semaine';
    else t = `toutes les ${n} semaines${noms ? `, le ${noms}` : ''}`;
  } else if (r.f === 'mois') {
    t = n === 1 ? 'chaque mois' : `tous les ${n} mois`;
    if (r.mode !== 'apres' && r.jm === -1) t += ', le dernier jour';
  } else {
    t = n === 1 ? 'chaque année' : `tous les ${n} ans`;
    if (echeance && r.mode !== 'apres') {
      const [, m, j] = echeance.split('-').map(Number);
      const jj = r.jm === -1 ? j : r.jm ?? j;
      t += ` le ${jj === 1 ? '1er' : jj} ${NOMS_MOIS[m - 1]}`;
    }
  }
  return r.mode === 'apres' ? `${t} après la dernière fois` : t;
}
