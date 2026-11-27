// Opening the database: a dated backup first, then the migrations that bring
// a database made by an older version of the site up to the current schema.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

// One entry per version of the schema, applied in order. Never change an entry
// once released: append a new one (e.g. `ALTER TABLE taches ADD COLUMN priorite INTEGER;`).
export const MIGRATIONS = [
  // 1. Initial schema.
  `
-- The family: from the portal when mounted (same ids), or managed here when alone. A member who
-- leaves is only marked "parti": their history stays, and they come back as they were.
CREATE TABLE personnes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  couleur TEXT NOT NULL,
  naissance TEXT,
  connexion INTEGER NOT NULL DEFAULT 0,
  parti INTEGER NOT NULL DEFAULT 0
);
-- Each member has their own categories, in their own order.
CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  proprietaire_id INTEGER NOT NULL REFERENCES personnes(id),
  nom TEXT NOT NULL,
  emoji TEXT NOT NULL,
  couleur TEXT NOT NULL,
  ordre INTEGER NOT NULL DEFAULT 0
);
-- A place is noted once and shared by all its tasks; adresse '' = free text only.
CREATE TABLE lieux (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  adresse TEXT NOT NULL DEFAULT '',
  UNIQUE (nom, adresse)
);
-- quand: 'date' (echeance = the day, heure optional), 'semaine' | 'mois' (soft deadline,
-- echeance = its last day) or 'aucune' (no deadline; its age counts from revue_le).
-- recurrence: JSON (public/dates.js); pour_id NULL = everyone.
CREATE TABLE taches (
  id INTEGER PRIMARY KEY,
  titre TEXT NOT NULL,
  note TEXT,
  categorie_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  pour_id INTEGER REFERENCES personnes(id),
  lieu_id INTEGER REFERENCES lieux(id),
  quand TEXT NOT NULL DEFAULT 'aucune' CHECK (quand IN ('aucune', 'date', 'semaine', 'mois')),
  echeance TEXT,
  heure TEXT,
  recurrence TEXT,
  auteur_id INTEGER REFERENCES personnes(id),
  cree_le TEXT NOT NULL,
  revue_le TEXT NOT NULL,
  faite_le TEXT,
  faite_par INTEGER REFERENCES personnes(id),
  modifie_par INTEGER REFERENCES personnes(id),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX taches_a_faire ON taches (faite_le, echeance);
-- Every time a task was done, with what it was due before, so that it can be undone.
CREATE TABLE realisations (
  id INTEGER PRIMARY KEY,
  tache_id INTEGER NOT NULL REFERENCES taches(id) ON DELETE CASCADE,
  par_id INTEGER REFERENCES personnes(id),
  le TEXT NOT NULL,
  quand_avant TEXT NOT NULL,
  echeance_avant TEXT
);
CREATE INDEX realisations_le ON realisations (le);
-- What each member keeps for themselves (filters, sort, last weekly sorting), as JSON.
CREATE TABLE preferences (
  personne_id INTEGER NOT NULL REFERENCES personnes(id),
  cle TEXT NOT NULL,
  valeur TEXT NOT NULL,
  PRIMARY KEY (personne_id, cle)
);`,
  // 2. A task is for one person or several, and may be shown to others: only its author and
  // these people see it. taches.pour_id is no longer used.
  `
CREATE TABLE partages (
  tache_id INTEGER NOT NULL REFERENCES taches(id) ON DELETE CASCADE,
  personne_id INTEGER NOT NULL REFERENCES personnes(id),
  role TEXT NOT NULL CHECK (role IN ('pour', 'voit')),
  PRIMARY KEY (tache_id, personne_id)
) WITHOUT ROWID;
CREATE INDEX partages_personne ON partages (personne_id);
INSERT INTO partages (tache_id, personne_id, role) SELECT id, pour_id, 'pour' FROM taches WHERE pour_id IS NOT NULL;
-- What was for everyone is now for Alexandra and Léandre (by first name); failing them, for its author.
INSERT INTO partages (tache_id, personne_id, role)
  SELECT t.id, p.id, 'pour' FROM taches t
  JOIN personnes p ON p.parti = 0
   AND lower(substr(trim(p.nom) || ' ', 1, instr(trim(p.nom) || ' ', ' ') - 1)) IN ('alexandra', 'léandre', 'leandre')
  WHERE t.pour_id IS NULL;
INSERT INTO partages (tache_id, personne_id, role)
  SELECT t.id, t.auteur_id, 'pour' FROM taches t
  WHERE t.auteur_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM partages s WHERE s.tache_id = t.id);
UPDATE taches SET pour_id = NULL;`,
];

export const VERSION = MIGRATIONS.length;
export const SAUVEGARDES_GARDEES = 14;

const deux = n => String(n).padStart(2, '0');
const jour = d => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;

// VACUUM INTO writes one self-contained file, including what is still in the WAL.
export function sauvegarder(db, dossier, nom) {
  const sauvegardes = path.join(dossier, 'sauvegardes');
  mkdirSync(sauvegardes, { recursive: true });
  const fichier = path.join(sauvegardes, nom);
  if (!existsSync(fichier)) db.prepare('VACUUM INTO ?').run(fichier);
  // Dated names: alphabetical order is chronological order.
  const anciennes = readdirSync(sauvegardes).filter(f => /^taches-.*\.db$/.test(f)).sort().slice(0, -SAUVEGARDES_GARDEES);
  for (const f of anciennes) rmSync(path.join(sauvegardes, f));
}

export function ouvrirBase(dossier) {
  mkdirSync(dossier, { recursive: true });
  const db = new DatabaseSync(path.join(dossier, 'taches.db'));
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > VERSION) {
    db.close();
    throw new Error('Ces données viennent d’une version plus récente de Nos tâches : lancez la dernière version.');
  }
  const vide = db.prepare('SELECT count(*) AS n FROM sqlite_master').get().n === 0;
  if (!vide) {
    // One backup a day is enough; a pending migration always gets its own.
    const aujourdhui = jour(new Date());
    sauvegarder(db, dossier, `taches-${aujourdhui}.db`);
    if (version < VERSION) sauvegarder(db, dossier, `taches-${aujourdhui}-avant-version-${VERSION}.db`);
  }
  for (let v = version; v < VERSION; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return db;
}
