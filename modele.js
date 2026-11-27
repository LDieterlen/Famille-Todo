// Data and rules of the tasks. Days are home days ('YYYY-MM-DD', public/dates.js). A task is
// due on a day (quand 'date', time optional), by the end of a week or a month (soft deadline:
// quand 'semaine' | 'mois', echeance = its last day), or has no date (quand 'aucune'). A soft
// deadline that has passed, like a task without date, is never late: it waits to be sorted.
// A task is for one member or several (partages 'pour'), and may be shown to others ('voit'):
// only its author and these members see it.
import path from 'node:path';
import { ouvrirBase, sauvegarder } from './base.js';
import * as d from './public/dates.js';
import { cle } from './public/devine.js';

export class ErreurMetier extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}
const introuvable = (message = 'Introuvable.') => new ErreurMetier(404, message);
const invalide = message => new ErreurMetier(400, message);
const conflit = message => new ErreurMetier(409, message);
const interdit = message => new ErreurMetier(403, message);

// Tests set the clock; otherwise it is the time at home.
export const horloge = { maintenant: () => d.maintenantMaison() };
const aujourdhui = () => horloge.maintenant().jour;
const horodatage = () => {
  const { jour, heure } = horloge.maintenant();
  return `${jour} ${heure}`;
};

export const QUAND = ['aucune', 'date', 'semaine', 'mois'];
// Colours of the categories, one pair (background, text) each in style.css (.t-<name>).
export const TEINTES = ['sapin', 'vert', 'bleu', 'violet', 'rose', 'rouge', 'orange', 'jaune', 'brun', 'gris'];
// What each new member starts with; theirs to change.
const CATEGORIES_DE_DEPART = [
  ['Maison', '🏠', 'sapin'], ['Papiers', '📄', 'bleu'], ['Enfants', '🎒', 'violet'],
  ['Travail', '💼', 'jaune'], ['Santé', '🩺', 'rouge'], ['Courses', '🛒', 'orange'],
];
// Past this age, a task without date is « à revoir » (in gold, never in red).
export const JOURS_AVANT_REVOIR = 30;
// Done tasks leave the home page after this many days; they stay in the history.
const JOURS_FAIT_RECEMMENT = 7;

const SELECT_TACHE = `
  SELECT t.*,
         c.nom AS c_nom, c.emoji AS c_emoji, c.couleur AS c_couleur, c.proprietaire_id AS c_proprietaire,
         l.nom AS l_nom, l.adresse AS l_adresse,
         au.nom AS auteur_nom, fp.nom AS faite_par_nom, mp.nom AS modifie_par_nom,
         (SELECT count(*) FROM realisations r WHERE r.tache_id = t.id) AS nb_faites,
         (SELECT json_object('le', r.le, 'par', rp.nom) FROM realisations r LEFT JOIN personnes rp ON rp.id = r.par_id
          WHERE r.tache_id = t.id ORDER BY r.le DESC, r.id DESC LIMIT 1) AS derniere_json,
         (SELECT json_group_array(json_object('id', sp.id, 'nom', sp.nom, 'couleur', sp.couleur, 'role', s.role))
          FROM partages s JOIN personnes sp ON sp.id = s.personne_id WHERE s.tache_id = t.id) AS partages_json
  FROM taches t
  LEFT JOIN categories c ON c.id = t.categorie_id
  LEFT JOIN lieux l ON l.id = t.lieu_id
  LEFT JOIN personnes au ON au.id = t.auteur_id
  LEFT JOIN personnes fp ON fp.id = t.faite_par
  LEFT JOIN personnes mp ON mp.id = t.modifie_par`;
// The tasks :moi may see: theirs, the ones for them and the ones shown to them.
const VISIBLE = `(t.auteur_id = :moi OR EXISTS (SELECT 1 FROM partages s WHERE s.tache_id = t.id AND s.personne_id = :moi))`;

let dossier;
let db;
let q;
const preparer = db => ({
  personnes: db.prepare('SELECT * FROM personnes WHERE parti = 0 ORDER BY connexion DESC, nom COLLATE NOCASE'),
  tousLesMembres: db.prepare('SELECT * FROM personnes'),
  personne: db.prepare('SELECT * FROM personnes WHERE id = :id'),
  insererPersonne: db.prepare(
    'INSERT INTO personnes (nom, couleur, naissance, connexion) VALUES (:nom, :couleur, :naissance, :connexion)'),
  insererPersonneId: db.prepare(
    'INSERT INTO personnes (id, nom, couleur, naissance, connexion) VALUES (:id, :nom, :couleur, :naissance, :connexion)'),
  modifierPersonne: db.prepare(`
    UPDATE personnes SET nom = :nom, couleur = :couleur, naissance = :naissance, connexion = :connexion, parti = 0
    WHERE id = :id`),
  partir: db.prepare('UPDATE personnes SET parti = 1 WHERE id = :id'),

  categories: db.prepare('SELECT * FROM categories ORDER BY proprietaire_id, ordre, id'),
  categoriesDe: db.prepare('SELECT * FROM categories WHERE proprietaire_id = :moi ORDER BY ordre, id'),
  categorie: db.prepare('SELECT * FROM categories WHERE id = :id'),
  insererCategorie: db.prepare(`
    INSERT INTO categories (proprietaire_id, nom, emoji, couleur, ordre)
    VALUES (:proprietaire_id, :nom, :emoji, :couleur,
            (SELECT coalesce(max(ordre), 0) + 1 FROM categories WHERE proprietaire_id = :proprietaire_id))`),
  modifierCategorie: db.prepare('UPDATE categories SET nom = :nom, emoji = :emoji, couleur = :couleur WHERE id = :id'),
  ordreCategorie: db.prepare('UPDATE categories SET ordre = :ordre WHERE id = :id'),
  deplacerTaches: db.prepare('UPDATE taches SET categorie_id = :vers, version = version + 1 WHERE categorie_id = :de'),
  supprimerCategorie: db.prepare('DELETE FROM categories WHERE id = :id'),
  usageCategorie: db.prepare(`
    SELECT count(*) FILTER (WHERE faite_le IS NULL) AS a_faire, count(*) FILTER (WHERE faite_le IS NOT NULL) AS faites
    FROM taches t WHERE categorie_id = :id AND ${VISIBLE}`),

  lieux: db.prepare(`
    SELECT l.*, count(t.id) AS n FROM lieux l JOIN taches t ON t.lieu_id = l.id
    WHERE ${VISIBLE} GROUP BY l.id ORDER BY n DESC, l.nom COLLATE NOCASE`),
  lieuVisible: db.prepare(`SELECT 1 FROM taches t WHERE t.lieu_id = :id AND ${VISIBLE} LIMIT 1`),
  lieuPar: db.prepare('SELECT * FROM lieux WHERE nom = :nom AND adresse = :adresse'),
  insererLieu: db.prepare('INSERT INTO lieux (nom, adresse) VALUES (:nom, :adresse)'),

  tache: db.prepare(`${SELECT_TACHE} WHERE t.id = :id`),
  aFaire: db.prepare(`${SELECT_TACHE} WHERE t.faite_le IS NULL AND ${VISIBLE}`),
  toutes: db.prepare(`${SELECT_TACHE} WHERE ${VISIBLE}`),
  insererTache: db.prepare(`
    INSERT INTO taches (titre, note, categorie_id, lieu_id, quand, echeance, heure, recurrence,
                        auteur_id, modifie_par, cree_le, revue_le)
    VALUES (:titre, :note, :categorie_id, :lieu_id, :quand, :echeance, :heure, :recurrence,
            :auteur_id, :auteur_id, :cree_le, :revue_le)`),
  modifierTache: db.prepare(`
    UPDATE taches SET titre = :titre, note = :note, categorie_id = :categorie_id,
      lieu_id = :lieu_id, quand = :quand, echeance = :echeance, heure = :heure, recurrence = :recurrence,
      revue_le = :revue_le, modifie_par = :modifie_par, version = version + 1
    WHERE id = :id`),
  revoir: db.prepare('UPDATE taches SET revue_le = :jour, modifie_par = :moi, version = version + 1 WHERE id = :id'),
  avancer: db.prepare(`
    UPDATE taches SET quand = :quand, echeance = :echeance, faite_le = :faite_le, faite_par = :faite_par,
      modifie_par = :moi, version = version + 1
    WHERE id = :id`),
  supprimerTache: db.prepare('DELETE FROM taches WHERE id = :id'),
  oublierPartages: db.prepare('DELETE FROM partages WHERE tache_id = :id'),
  partager: db.prepare('INSERT INTO partages (tache_id, personne_id, role) VALUES (:id, :personne_id, :role)'),

  insererRealisation: db.prepare(`
    INSERT INTO realisations (tache_id, par_id, le, quand_avant, echeance_avant)
    VALUES (:tache_id, :par_id, :le, :quand_avant, :echeance_avant)`),
  realisation: db.prepare('SELECT * FROM realisations WHERE id = :id'),
  derniereRealisation: db.prepare('SELECT id FROM realisations WHERE tache_id = :id ORDER BY le DESC, id DESC LIMIT 1'),
  supprimerRealisation: db.prepare('DELETE FROM realisations WHERE id = :id'),
  faitDepuis: db.prepare(`
    SELECT r.id, r.le, r.tache_id, r.par_id, p.nom AS par_nom, p.couleur AS par_couleur,
           t.titre, t.recurrence, t.quand, t.echeance
    FROM realisations r JOIN taches t ON t.id = r.tache_id LEFT JOIN personnes p ON p.id = r.par_id
    WHERE r.le >= :depuis AND ${VISIBLE} ORDER BY r.le DESC, r.id DESC`),
  historique: db.prepare(`
    SELECT r.le, p.nom AS par_nom FROM realisations r LEFT JOIN personnes p ON p.id = r.par_id
    WHERE r.tache_id = :id ORDER BY r.le DESC, r.id DESC LIMIT 20`),

  preferences: db.prepare('SELECT cle, valeur FROM preferences WHERE personne_id = :moi'),
  ecrirePreference: db.prepare(`
    INSERT INTO preferences (personne_id, cle, valeur) VALUES (:moi, :cle, :valeur)
    ON CONFLICT (personne_id, cle) DO UPDATE SET valeur = excluded.valeur`),
});

// Opens the data folder (DONNEES, or `donnees` next to the code by default). Once per process.
export function ouvrir(choisi = process.env.DONNEES || path.join(import.meta.dirname, 'donnees')) {
  dossier = choisi;
  db = ouvrirBase(dossier);
  q = preparer(db);
}

function enTransaction(faire) {
  db.exec('BEGIN');
  try {
    const r = faire();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const texte = (v, nom, max, requis = false) => {
  const t = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (requis && !t) throw invalide(`${nom} est obligatoire.`);
  if (t.length > max) throw invalide(`${nom} est trop long (${max} caractères au plus).`);
  return t || null;
};
const idOuNull = v => (v == null || v === '' ? null : Number(v));

// ---------- family ----------

const versPersonne = p => p && ({ id: p.id, nom: p.nom, couleur: p.couleur, naissance: p.naissance, connexion: !!p.connexion });

function lirePersonne(corps) {
  const nom = texte(corps.nom, 'Le nom', 60, true);
  const couleur = String(corps.couleur ?? '');
  if (!/^#[0-9a-f]{6}$/i.test(couleur)) throw invalide('Couleur invalide.');
  const naissance = corps.naissance || null;
  if (naissance && !d.dateValide(naissance)) throw invalide('Date de naissance invalide.');
  return { nom, couleur, naissance, connexion: corps.connexion ? 1 : 0 };
}

export const listerPersonnes = () => q.personnes.all().map(versPersonne);
export const personne = id => versPersonne(q.personne.get({ id: Number(id) }));
// A member still in the family (not gone).
const membre = id => {
  const p = q.personne.get({ id: Number(id) });
  return p && !p.parti ? p : null;
};

function donnerCategoriesDeDepart(id) {
  for (const [nom, emoji, couleur] of CATEGORIES_DE_DEPART) q.insererCategorie.run({ proprietaire_id: id, nom, emoji, couleur });
}

export function creerPersonne(corps) {
  return enTransaction(() => {
    const { lastInsertRowid } = q.insererPersonne.run(lirePersonne(corps));
    donnerCategoriesDeDepart(Number(lastInsertRowid));
    return personne(lastInsertRowid);
  });
}

export function modifierPersonne(id, corps) {
  const avant = membre(id);
  if (!avant) throw introuvable('Cette personne n’existe plus.');
  q.modifierPersonne.run({ ...lirePersonne({ ...versPersonne(avant), ...corps }), id: avant.id });
  return personne(avant.id);
}

// Only marks them gone: their tasks and history stay, and they come back as they were. Inside a
// transaction, after a backup (VACUUM INTO cannot run inside one).
function marquerPartis(ids) {
  for (const id of ids) q.partir.run({ id });
}

export function supprimerPersonne(id) {
  const p = membre(id);
  if (!p) throw introuvable('Cette personne n’existe plus.');
  if (q.personnes.all().length === 1) throw invalide('La famille ne peut pas rester vide.');
  sauvegarder(db, dossier, `taches-${aujourdhui()}-avant-retrait-${p.id}.db`);
  enTransaction(() => marquerPartis([p.id]));
  return {};
}

// The whole family of the portal, ids kept: newcomers get their starting categories, members
// absent from the list are marked gone (the tasks for them stay theirs), members back
// in the list find everything again. All or nothing.
export function synchroniserFamille(liste) {
  if (!Array.isArray(liste) || !liste.length) throw invalide('La famille du portail est vide.');
  const famille = liste.map(p => {
    const id = Number(p?.id);
    if (!Number.isInteger(id) || id <= 0) throw invalide('Membre de la famille sans identifiant.');
    return { ...lirePersonne(p), id };
  });
  if (new Set(famille.map(p => p.id)).size < famille.length) throw invalide('Membre de la famille en double.');
  const gardes = new Set(famille.map(p => p.id));
  const partis = q.personnes.all().filter(p => !gardes.has(p.id)).map(p => p.id);
  if (partis.length) sauvegarder(db, dossier, `taches-${aujourdhui()}-avant-retrait-${partis.join('-')}.db`);
  enTransaction(() => {
    marquerPartis(partis);
    for (const p of famille) {
      if (q.personne.get({ id: p.id })) q.modifierPersonne.run(p);
      else {
        q.insererPersonneId.run(p);
        donnerCategoriesDeDepart(p.id);
      }
    }
  });
}

// The member a session may act as: in the family and allowed to log in.
export function profilConnecte(id) {
  const p = id && membre(id);
  return p?.connexion ? versPersonne(p) : null;
}

// ---------- places ----------

// The places of the tasks I see.
export function lieux(recherche, moi) {
  const mot = cle(recherche);
  return q.lieux.all({ moi })
    .filter(l => !mot || cle(`${l.nom} ${l.adresse}`).includes(mot))
    .slice(0, 8)
    .map(l => ({ id: l.id, nom: l.nom, adresse: l.adresse, n: l.n }));
}

// { id } of a known place (one of the tasks I see, or the one it already had), or { nom, adresse }
// typed: noted once, shared afterwards.
function lieuDe(v, moi, avant) {
  if (v == null || v === '') return null;
  if (typeof v !== 'object') throw invalide('Lieu invalide.');
  if (v.id != null) {
    const id = Number(v.id);
    if (id !== avant?.lieu_id && !q.lieuVisible.get({ id, moi })) throw invalide('Ce lieu n’existe plus.');
    return id;
  }
  const nom = texte(v.nom, 'Le lieu', 120);
  const adresse = texte(v.adresse, 'L’adresse', 200) ?? '';
  if (!nom && !adresse) return null;
  const lieu = { nom: nom ?? adresse, adresse: nom ? adresse : '' };
  return Number(q.lieuPar.get(lieu)?.id ?? q.insererLieu.run(lieu).lastInsertRowid);
}

// ---------- tasks ----------

// Where a task stands today: retard, aujourdhui, semaine (by Sunday), plus-tard, sans-date,
// a-trier (soft deadline gone by) or faite.
function groupe(t, jour) {
  if (t.faite_le) return 'faite';
  if (t.quand === 'aucune') return 'sans-date';
  if (t.quand !== 'date') {
    if (t.echeance < jour) return 'a-trier';
    return t.echeance <= d.dimanche(jour) ? 'semaine' : 'plus-tard';
  }
  if (t.echeance < jour) return 'retard';
  if (t.echeance === jour) return 'aujourdhui';
  return t.echeance <= d.dimanche(jour) ? 'semaine' : 'plus-tard';
}

const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }) || a.id - b.id;
const partagesDe = t => JSON.parse(t.partages_json).sort(parNom);
const voit = (t, moi) => t.auteur_id === moi || partagesDe(t).some(p => p.id === moi);

function versTache(t, jour = aujourdhui()) {
  if (!t) return null;
  const g = groupe(t, jour);
  const partages = partagesDe(t);
  const avec = role => partages.filter(p => p.role === role).map(({ id, nom, couleur }) => ({ id, nom, couleur }));
  const age = d.ecart(t.revue_le, jour);
  const recurrence = t.recurrence ? JSON.parse(t.recurrence) : null;
  return {
    id: t.id,
    titre: t.titre,
    note: t.note,
    quand: t.quand,
    echeance: t.echeance,
    heure: t.heure,
    recurrence,
    texte_recurrence: d.texteRecurrence(recurrence, t.echeance),
    categorie: t.categorie_id
      ? { id: t.categorie_id, nom: t.c_nom, emoji: t.c_emoji, couleur: t.c_couleur, proprietaire_id: t.c_proprietaire, cle: cle(t.c_nom) }
      : null,
    pour: avec('pour'),
    visible_par: avec('voit'),
    lieu: t.lieu_id ? { id: t.lieu_id, nom: t.l_nom, adresse: t.l_adresse } : null,
    auteur: t.auteur_id ? { id: t.auteur_id, nom: t.auteur_nom } : null,
    cree_le: t.cree_le,
    revue_le: t.revue_le,
    faite_le: t.faite_le,
    faite_par: t.faite_par ? { id: t.faite_par, nom: t.faite_par_nom } : null,
    version: t.version,
    nb_faites: t.nb_faites,
    derniere: t.derniere_json ? JSON.parse(t.derniere_json) : null,
    groupe: g,
    age: g === 'sans-date' || g === 'a-trier' ? age : null,
    a_revoir: g === 'a-trier' || (g === 'sans-date' && age > JOURS_AVANT_REVOIR),
  };
}

const brute = id => q.tache.get({ id: Number(id) });
// A task that is not mine to see is, for me, a task that does not exist.
function existante(id, moi) {
  const t = brute(id);
  if (!t || !voit(t, moi)) throw introuvable('Cette tâche n’existe plus.');
  return t;
}

export const tache = (id, moi) => {
  const t = versTache(existante(id, moi));
  return { ...t, historique: q.historique.all({ id: t.id }) };
};

// The fields of a task from what the page sent, checked; `avant` is the task being changed.
function lireTache(corps, moi, avant = null) {
  const jour = aujourdhui();
  const titre = texte(corps.titre, 'Le titre', 200, true);
  const note = texte(corps.note, 'La note', 2000);
  let quand = corps.quand ?? 'aucune';
  if (!QUAND.includes(quand)) throw invalide('Échéance inconnue.');
  let echeance = corps.echeance || null;
  let heure = corps.heure || null;
  let recurrence;
  try {
    recurrence = d.normaliserRecurrence(corps.recurrence);
  } catch (e) {
    if (e instanceof RangeError) throw invalide(e.message);
    throw e;
  }
  // A repetition needs a day to come back on, and keeps the day of the month it started on.
  if (recurrence && quand !== 'date') [quand, echeance] = ['date', d.premiere(recurrence, jour)];
  // Moved to another day, it now comes back on that day (unless « le dernier jour »).
  const deplacee = avant && echeance !== avant.echeance && recurrence?.jm !== -1;
  if (recurrence && ['mois', 'annee'].includes(recurrence.f) && (recurrence.jm == null || deplacee) && d.dateValide(echeance)) {
    recurrence.jm = Number(echeance.slice(8));
  }
  if (quand === 'aucune') [echeance, heure] = [null, null];
  else if (quand === 'semaine') [echeance, heure] = [echeance ?? d.dimanche(jour), null];
  else if (quand === 'mois') [echeance, heure] = [echeance ?? d.finDuMois(jour), null];
  if (quand !== 'aucune' && !d.dateValide(echeance)) throw invalide('Date invalide.');
  if (heure && !d.heureValide(heure)) throw invalide('Heure invalide.');

  // Members only; someone gone may stay where they already were. At least one person: me by default.
  const deja = new Set(avant ? partagesDe(avant).map(p => p.id) : []);
  const gens = (v, nom) => {
    if (v != null && !Array.isArray(v)) throw invalide(`${nom} : liste de personnes attendue.`);
    const ids = [...new Set((v ?? []).map(Number))];
    if (ids.some(id => !deja.has(id) && !membre(id))) throw invalide('Cette personne n’est plus dans la famille.');
    return ids;
  };
  const pour_ids = gens(corps.pour_ids, 'Pour qui');
  if (!pour_ids.length) {
    if (avant) throw invalide('Choisissez au moins une personne pour cette tâche.');
    pour_ids.push(moi);
  }
  // The author and the people it is for see it anyway.
  const auteur = avant ? avant.auteur_id : moi;
  const visible_ids = gens(corps.visible_ids, 'Visible par').filter(id => id !== auteur && !pour_ids.includes(id));
  // My categories, or the one the task already had (someone else's).
  const categorie_id = idOuNull(corps.categorie_id);
  if (categorie_id != null && categorie_id !== avant?.categorie_id) {
    const c = q.categorie.get({ id: categorie_id });
    if (!c || c.proprietaire_id !== moi) throw invalide('Choisissez une de vos catégories.');
  }
  const lieu_id = 'lieu' in corps ? lieuDe(corps.lieu, moi, avant) : avant?.lieu_id ?? null;
  // Its age without date counts again from the day it lost its date.
  const revue_le = !avant || (quand === 'aucune' && avant.quand !== 'aucune') ? jour : avant.revue_le;
  return {
    titre, note, quand, echeance, heure, pour_ids, visible_ids, categorie_id, lieu_id, revue_le,
    recurrence: recurrence ? JSON.stringify(recurrence) : null,
  };
}

// A change made on a task that someone changed since it was opened is refused.
function verifierVersion(t, version) {
  if (version == null || Number(version) === t.version) return;
  const qui = t.modifie_par_nom ? `${t.modifie_par_nom} vient` : 'Quelqu’un vient';
  throw conflit(`${qui} de modifier cette tâche : rouvrez-la pour voir ce qui a changé.`);
}

function partager(id, { pour_ids, visible_ids }) {
  q.oublierPartages.run({ id });
  for (const personne_id of pour_ids) q.partager.run({ id, personne_id, role: 'pour' });
  for (const personne_id of visible_ids) q.partager.run({ id, personne_id, role: 'voit' });
}

export function creerTache(corps, moi) {
  const { pour_ids, visible_ids, ...champs } = lireTache(corps, moi);
  return enTransaction(() => {
    const id = Number(q.insererTache.run({ ...champs, auteur_id: moi, cree_le: horodatage() }).lastInsertRowid);
    partager(id, { pour_ids, visible_ids });
    return versTache(brute(id));
  });
}

export function modifierTache(id, corps, moi) {
  const avant = existante(id, moi);
  verifierVersion(avant, corps.version);
  const actuel = {
    titre: avant.titre, note: avant.note, quand: avant.quand, echeance: avant.echeance, heure: avant.heure,
    recurrence: avant.recurrence ? JSON.parse(avant.recurrence) : null,
    categorie_id: avant.categorie_id,
    pour_ids: partagesDe(avant).filter(p => p.role === 'pour').map(p => p.id),
    visible_ids: partagesDe(avant).filter(p => p.role === 'voit').map(p => p.id),
  };
  // A new kind of deadline sent alone drops the old day and time.
  const fusion = { ...actuel, ...corps };
  if ('quand' in corps && !('echeance' in corps)) fusion.echeance = null;
  if ('quand' in corps && !('heure' in corps)) fusion.heure = null;
  const { pour_ids, visible_ids, ...champs } = lireTache(fusion, moi, avant);
  return enTransaction(() => {
    q.modifierTache.run({ ...champs, modifie_par: moi, id: avant.id });
    partager(avant.id, { pour_ids, visible_ids });
    return versTache(brute(avant.id));
  });
}

export function supprimerTache(id, moi, version) {
  const t = existante(id, moi);
  verifierVersion(t, version);
  q.supprimerTache.run({ id: t.id });
  return {};
}

// « Garder sans date » in the weekly sorting: its age starts again from today.
export function garderSansDate(id, moi, version) {
  const t = existante(id, moi);
  verifierVersion(t, version);
  if (t.quand !== 'aucune') return modifierTache(id, { quand: 'aucune' }, moi);
  q.revoir.run({ id: t.id, jour: aujourdhui(), moi });
  return versTache(brute(t.id));
}

// Done: noted with who and when. A recurring task comes back on its next day instead of
// leaving the list. Returns what « Annuler » needs, and when it comes back.
export function cocher(id, moi, version) {
  return enTransaction(() => {
    const t = existante(id, moi);
    if (t.faite_le) throw conflit(`Déjà fait${t.faite_par_nom ? ` par ${t.faite_par_nom}` : ''}.`);
    if (version != null && Number(version) !== t.version) {
      throw conflit(`${t.modifie_par_nom ?? 'Quelqu’un'} vient de changer cette tâche : regardez-la avant de la cocher.`);
    }
    const le = horodatage();
    const { lastInsertRowid } = q.insererRealisation.run({
      tache_id: t.id, par_id: moi, le, quand_avant: t.quand, echeance_avant: t.echeance,
    });
    const recurrence = t.recurrence && JSON.parse(t.recurrence);
    const revient = recurrence ? d.prochaine(recurrence, t.echeance, aujourdhui()) : null;
    q.avancer.run(recurrence
      ? { id: t.id, quand: 'date', echeance: revient, faite_le: null, faite_par: null, moi }
      : { id: t.id, quand: t.quand, echeance: t.echeance, faite_le: le, faite_par: moi, moi });
    return { realisation: Number(lastInsertRowid), revient, tache: versTache(brute(t.id)) };
  });
}

// « Annuler » right after checking: only the last time it was done, and only by who did it.
export function annulerRealisation(id, moi) {
  return enTransaction(() => {
    const r = q.realisation.get({ id: Number(id) });
    if (!r) throw introuvable('Rien à annuler.');
    if (r.par_id !== moi) throw interdit('Seul celui qui l’a cochée peut l’annuler.');
    existante(r.tache_id, moi);
    if (q.derniereRealisation.get({ id: r.tache_id }).id !== r.id) throw conflit('Elle a été cochée de nouveau depuis.');
    q.supprimerRealisation.run({ id: r.id });
    q.avancer.run({ id: r.tache_id, quand: r.quand_avant, echeance: r.echeance_avant, faite_le: null, faite_par: null, moi });
    return versTache(brute(r.tache_id));
  });
}

// Every task I see to do, and the done ones too when asked (the history).
export function taches(moi, { faites = false } = {}) {
  const jour = aujourdhui();
  return (faites ? q.toutes : q.aFaire).all({ moi }).map(t => versTache(t, jour));
}

// ---------- home ----------

const concerne = (t, moi) => t.pour.some(p => p.id === moi);
const parEcheance = (a, b) => (a.echeance ?? '').localeCompare(b.echeance ?? '') || (a.heure ?? '99').localeCompare(b.heure ?? '99') || a.id - b.id;
// Mine first, then the oldest.
const aCaser = moi => (a, b) => concerne(b, moi) - concerne(a, moi) || a.revue_le.localeCompare(b.revue_le) || a.id - b.id;

// The weekly sorting: tasks without date, and soft deadlines gone by, that concern me or that I
// noted; offered on Sundays, or as soon as one waits too long, unless already done this week.
export function aTrier(moi) {
  return taches(moi)
    .filter(t => (t.groupe === 'sans-date' || t.groupe === 'a-trier') && (concerne(t, moi) || t.auteur?.id === moi))
    .sort((a, b) => (b.groupe === 'a-trier') - (a.groupe === 'a-trier') || a.revue_le.localeCompare(b.revue_le) || a.id - b.id);
}

function triPropose(moi, liste) {
  if (!liste.length) return false;
  const jour = aujourdhui();
  if (preferences(moi).tri_vu === d.lundi(jour)) return false;
  return d.jourSemaine(jour) === 7 || liste.some(t => t.a_revoir);
}

// pour: 'tous' (all I see) or 'moi' (the ones for me).
export function accueil(moi, pour = preferences(moi).accueil_pour ?? 'tous') {
  const jour = aujourdhui();
  const toutes = taches(moi);
  const vues = pour === 'moi' ? toutes.filter(t => concerne(t, moi)) : toutes;
  const de = g => vues.filter(t => t.groupe === g).sort(parEcheance);
  const sansDate = vues.filter(t => t.groupe === 'sans-date').sort(aCaser(moi));
  const semaine = de('semaine').sort((a, b) => (b.quand !== 'date') - (a.quand !== 'date') || parEcheance(a, b));
  const fait = q.faitDepuis.all({ moi, depuis: d.ajouterJours(jour, -JOURS_FAIT_RECEMMENT) }).map(r => ({
    id: r.id, le: r.le, tache_id: r.tache_id, titre: r.titre,
    par: r.par_id ? { id: r.par_id, nom: r.par_nom, couleur: r.par_couleur } : null,
    // A recurring task done earlier and already due again.
    revenue: !!r.recurrence && r.quand === 'date' && r.echeance === jour && !r.le.startsWith(jour),
  }));
  const faitAujourdhui = fait.filter(r => r.le.startsWith(jour));
  const parPersonne = Object.values(Object.groupBy(faitAujourdhui.filter(r => r.par), r => r.par.id))
    .map(rs => ({ nom: rs[0].par.nom, n: rs.length, id: rs[0].par.id })).sort((a, b) => b.n - a.n);
  const liste = aTrier(moi);
  return {
    jour,
    pour,
    retard: de('retard'),
    aujourdhui: de('aujourdhui'),
    semaine,
    caser: sansDate.slice(0, 3),
    nb_sans_date: sansDate.length,
    // What comes next, for when nothing is due today.
    ensuite: [...semaine.filter(t => t.quand === 'date'), ...de('plus-tard')].slice(0, 3),
    fait: fait.slice(0, 5),
    fait_aujourdhui: { n: faitAujourdhui.length, par: parPersonne },
    tri: { propose: triPropose(moi, liste), n: liste.length },
    categories: resumeCategories(moi, toutes),
  };
}

// ---------- categories ----------

const versCategorie = c => ({ id: c.id, nom: c.nom, emoji: c.emoji, couleur: c.couleur, ordre: c.ordre, proprietaire_id: c.proprietaire_id, cle: cle(c.nom) });

function lireCategorie(corps) {
  const nom = texte(corps.nom, 'Le nom', 40, true);
  const emoji = texte(corps.emoji, 'L’emoji', 16, true);
  if (!TEINTES.includes(corps.couleur)) throw invalide('Couleur inconnue.');
  return { nom, emoji, couleur: corps.couleur };
}

function miennes(moi) {
  return q.categoriesDe.all({ moi }).map(versCategorie);
}

function siDejaPrise(moi, nom, sauf) {
  if (miennes(moi).some(c => c.cle === cle(nom) && c.id !== sauf)) throw conflit(`Vous avez déjà une catégorie « ${nom} ».`);
}

// Mine with what they hold; « Chez les autres »: the categories of the others that hold tasks
// I see, the ones named like mine pointing to mine (`comme`). Only the tasks I see are counted.
export function resumeCategories(moi, toutes = taches(moi)) {
  const jour = aujourdhui();
  const parCategorie = Object.groupBy(toutes.filter(t => t.categorie), t => t.categorie.id);
  const decompte = id => {
    const ts = (parCategorie[id] ?? []).sort(parEcheance);
    const datees = ts.filter(t => t.quand === 'date');
    return {
      a_faire: ts.length,
      en_retard: ts.filter(t => t.groupe === 'retard').length,
      prochaine: datees[0] ?? ts[0] ?? null,
    };
  };
  const mes = miennes(moi).map(c => ({ ...c, ...decompte(c.id), ...q.usageCategorie.get({ id: c.id, moi }) }));
  const parCle = new Map(mes.map(c => [c.cle, c.id]));
  const gens = new Map(q.personnes.all().map(p => [p.id, p]));
  const autres = q.categories.all()
    .filter(c => c.proprietaire_id !== moi && gens.has(c.proprietaire_id))
    .map(c => {
      const ts = parCategorie[c.id] ?? [];
      const p = gens.get(c.proprietaire_id);
      return {
        ...versCategorie(c),
        proprietaire: { id: p.id, nom: p.nom, couleur: p.couleur },
        a_faire: ts.length,
        pour_moi: ts.filter(t => concerne(t, moi)).length,
        en_retard: ts.filter(t => t.groupe === 'retard').length,
        comme: parCle.get(cle(c.nom)) ?? null,
      };
    })
    .filter(c => c.a_faire > 0);
  const sans = toutes.filter(t => !t.categorie);
  return {
    miennes: mes,
    autres,
    sans_categorie: { a_faire: sans.length, en_retard: sans.filter(t => t.groupe === 'retard').length },
    jour,
  };
}

export function creerCategorie(corps, moi) {
  const c = lireCategorie(corps);
  siDejaPrise(moi, c.nom);
  const { lastInsertRowid } = q.insererCategorie.run({ ...c, proprietaire_id: moi });
  return versCategorie(q.categorie.get({ id: lastInsertRowid }));
}

function mienne(id, moi) {
  const c = q.categorie.get({ id: Number(id) });
  if (!c) throw introuvable('Cette catégorie n’existe plus.');
  if (c.proprietaire_id !== moi) throw interdit('Cette catégorie n’est pas à vous.');
  return c;
}

export function modifierCategorie(id, corps, moi) {
  const avant = mienne(id, moi);
  const c = lireCategorie({ ...avant, ...corps });
  siDejaPrise(moi, c.nom, avant.id);
  q.modifierCategorie.run({ ...c, id: avant.id });
  return versCategorie(q.categorie.get({ id: avant.id }));
}

// Its tasks go to `vers` (another of mine) or to « Sans catégorie »: nothing is lost.
export function supprimerCategorie(id, moi, vers = null) {
  const c = mienne(id, moi);
  const cible = vers == null || vers === '' ? null : mienne(vers, moi).id;
  if (cible === c.id) throw invalide('Choisissez une autre catégorie.');
  enTransaction(() => {
    q.deplacerTaches.run({ de: c.id, vers: cible });
    q.supprimerCategorie.run({ id: c.id });
  });
  return {};
}

// My order, the order of my choices when I add a task.
export function ordonnerCategories(ids, moi) {
  const mes = miennes(moi).map(c => c.id).sort((a, b) => a - b);
  const voulu = Array.isArray(ids) ? ids.map(Number) : [];
  if (voulu.length !== mes.length || [...voulu].sort((a, b) => a - b).some((id, i) => id !== mes[i])) {
    throw conflit('Vos catégories ont changé entre-temps : rechargez la page.');
  }
  enTransaction(() => voulu.forEach((id, i) => q.ordreCategorie.run({ id, ordre: i + 1 })));
  return miennes(moi);
}

// « Reprendre » someone else's category: a copy of it becomes mine.
export function reprendreCategorie(id, moi) {
  const c = q.categorie.get({ id: Number(id) });
  if (!c) throw introuvable('Cette catégorie n’existe plus.');
  return creerCategorie(c, moi);
}

// ---------- preferences ----------
// accueil_pour: 'tous' | 'moi'; liste: sort and filters of the task list; tri_vu: the Monday of
// the last week whose sorting was done or skipped.

const PREFERENCES = {
  accueil_pour: v => ['tous', 'moi'].includes(v),
  liste: v => v && typeof v === 'object' && !Array.isArray(v),
  tri_vu: v => d.dateValide(v),
};

export function preferences(moi) {
  return Object.fromEntries(q.preferences.all({ moi }).map(p => [p.cle, JSON.parse(p.valeur)]));
}

export function ecrirePreferences(moi, corps) {
  // All checked before anything is written.
  const lignes = Object.entries(corps).map(([cle, valeur]) => {
    if (!Object.hasOwn(PREFERENCES, cle) || !PREFERENCES[cle](valeur)) throw invalide(`Préférence inconnue : ${cle}.`);
    const json = JSON.stringify(valeur);
    if (json.length > 2000) throw invalide('Préférence trop longue.');
    return { moi, cle, valeur: json };
  });
  enTransaction(() => lignes.forEach(l => q.ecrirePreference.run(l)));
  return preferences(moi);
}

// Skipping or finishing the weekly sorting: it comes back next week.
export const triFait = moi => ecrirePreferences(moi, { tri_vu: d.lundi(aujourdhui()) });

export { aujourdhui };
