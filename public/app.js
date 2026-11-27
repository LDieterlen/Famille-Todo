import * as d from './dates.js';
import { cle, deviner } from './devine.js';

const page = document.getElementById('page');
const fenetre = document.getElementById('fenetre');
const entete = document.querySelector('.entete');
const navBas = document.querySelector('.nav-bas');
const telephone = matchMedia('(max-width: 860px)');

const COULEURS = ['#b3362f', '#d9822b', '#c99a2e', '#4a9b77', '#1f5f4a', '#2f7fa8', '#4a5bb5', '#7a4fa8', '#b04a86', '#6b5d52'];
const EMOJIS = ['🏠', '📄', '🎒', '💼', '🩺', '🛒', '🚗', '🌿', '🎵', '⚽', '🎁', '💰', '🐱', '🔧', '🍳', '✈️', '📚', '🧺'];
const JOURS_COURTS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

let moi = null;
// Mounted in the family portal: { accueil, famille }, the addresses of its pages. The portal then
// owns the family and the choice of profile.
let portail = null;
let jour = d.maintenantMaison().jour;
let personnes = [];
let teintes = [];
let preferences = {};
// My categories, in my order: the choices of the task form.
let mesCategories = [];

// ---------- HTML templates (everything interpolated is escaped unless wrapped in brut) ----------

class Brut {
  constructor(s) { this.s = s; }
}
const brut = s => new Brut(s);
const echapper = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function rendre(v) {
  if (v instanceof Brut) return v.s;
  if (Array.isArray(v)) return v.map(rendre).join('');
  if (v == null || v === false) return '';
  return echapper(v);
}
const h = (chaines, ...valeurs) => brut(chaines.reduce((t, s, i) => t + s + (i < valeurs.length ? rendre(valeurs[i]) : ''), ''));
const afficher = contenu => { page.innerHTML = rendre(contenu); };

// ---------- formatting ----------

// Object.groupBy is too recent for older phones.
const grouperPar = (liste, cleDe) => liste.reduce((g, x) => ((g[cleDe(x)] ??= []).push(x), g), {});
const pluriel = (n, mot, mots = `${mot}s`) => `${n} ${n > 1 ? mots : mot}`;
const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);
const initiales = nom => nom.trim().split(/\s+/).map(m => m[0]).join('').slice(0, 2).toUpperCase();
const avatar = (p, classe = '') => h`<span class="av ${classe}" style="--c:${p.couleur}" aria-hidden="true">${initiales(p.nom)}</span>`;
const partie = iso => iso.split('-').map(Number);
const quantieme = j => (j === 1 ? '1er' : String(j));
// « ven. 20 nov. »
function jourCourt(iso, annee = false) {
  const [a, m, j] = partie(iso);
  return `${JOURS_COURTS[d.jourSemaine(iso) - 1]} ${quantieme(j)} ${MOIS_COURTS[m - 1]}${annee ? ` ${a}` : ''}`;
}
// « lundi 30 novembre »
function jourLong(iso) {
  const [, m, j] = partie(iso);
  return `${d.NOMS_JOURS[d.jourSemaine(iso) - 1]} ${quantieme(j)} ${d.NOMS_MOIS[m - 1]}`;
}
const heureTexte = hh => (hh ? `${Number(hh.slice(0, 2))} h ${hh.slice(3)}`.replace(/ h 00$/, ' h') : '');
const ageLong = n => (n <= 0 ? 'aujourd’hui' : n < 14 ? `il y a ${pluriel(n, 'jour')}` : n < 60 ? `il y a ${Math.round(n / 7)} semaines` : `il y a ${Math.round(n / 30)} mois`);
const ageTexte = n => (n <= 0 ? 'nouvelle' : n < 14 ? `${n} j` : n < 60 ? `${Math.round(n / 7)} sem.` : `${Math.round(n / 30)} mois`);
const horodatageTexte = le => {
  const [j, hh] = le.split(' ');
  if (j === jour) return `aujourd’hui à ${heureTexte(hh)}`;
  if (j === d.ajouterJours(jour, -1)) return 'hier';
  if (d.ecart(j, jour) < 7) return d.NOMS_JOURS[d.jourSemaine(j) - 1];
  return jourCourt(j);
};

// What the deadline column says: « aujourd’hui », « mer. 25 · 16 h 30 », « avant dim. », « 3 sem. »…
function echeanceTexte(t) {
  if (t.faite_le) return `faite ${horodatageTexte(t.faite_le)}`;
  if (t.quand === 'aucune') return t.a_revoir ? `à revoir · ${ageTexte(t.age)}` : ageTexte(t.age);
  const [a, m, j] = partie(t.echeance);
  if (t.quand === 'semaine') return t.echeance < jour ? `prévue avant le ${quantieme(j)} ${MOIS_COURTS[m - 1]}` : 'avant dim.';
  if (t.quand === 'mois') return t.echeance < jour ? `prévue avant le ${quantieme(j)} ${MOIS_COURTS[m - 1]}` : `avant le ${quantieme(j)}`;
  const heure = t.heure ? heureTexte(t.heure) : '';
  let texte;
  if (t.echeance === jour) return heure || 'aujourd’hui';
  if (t.echeance === d.ajouterJours(jour, 1)) texte = 'demain';
  else if (t.echeance > jour && t.echeance <= d.dimanche(jour)) texte = `${JOURS_COURTS[d.jourSemaine(t.echeance) - 1]} ${j}`;
  else if (t.echeance < jour) texte = jourCourt(t.echeance);
  else texte = `${quantieme(j)} ${MOIS_COURTS[m - 1]}${a !== partie(jour)[0] ? ` ${a}` : ''}`;
  return heure ? `${texte} · ${heure}` : texte;
}

const pastille = c => (c
  ? h`<span class="cat t-${c.couleur} ${c.proprietaire_id !== moi.id ? 'ext' : ''}">${c.emoji} ${c.nom}</span>`
  : h`<span class="cat t-aucune">📌 Sans catégorie</span>`);
const noms = gens => (gens.length > 1 ? `${gens.slice(0, -1).map(p => p.nom).join(', ')} et ${gens.at(-1).nom}` : gens[0]?.nom ?? 'personne');
// Who a task is for: their faces, and in a list the first name only (« Alexandra +1 »).
const qui = (gens, complet = false) => (gens.length
  ? h`<span class="qui" title="${noms(gens)}">${gens.map(p => avatar(p))} ${complet || gens.length < 2 ? noms(gens) : `${gens[0].nom} +${gens.length - 1}`}</span>`
  : h`<span class="qui personne">Pour personne</span>`);

// One task in a list: the round to check it, the title (opens its card), what it is and when.
function ligne(t, { colonnes = false, sansEcheance = false } = {}) {
  const ech = sansEcheance ? '' : echeanceTexte(t);
  const classeEch = t.groupe === 'retard' ? 'r' : t.a_revoir ? 'o' : '';
  const souple = !t.faite_le && (t.quand === 'semaine' || t.quand === 'mois') && t.echeance >= jour;
  const details = [
    t.texte_recurrence && h`<span>↻ ${t.texte_recurrence}</span>`,
    t.lieu && h`<span class="lieu">📍 ${t.lieu.nom}</span>`,
  ];
  return h`
    <div class="t ${t.faite_le ? 'fait' : ''}" data-id="${t.id}">
      ${t.faite_le
        ? h`<span class="coche ok" aria-label="Faite">✓</span>`
        : h`<button class="coche" type="button" data-action="cocher" data-id="${t.id}" data-version="${t.version}" aria-label="Cocher « ${t.titre} »">✓</button>`}
      <button class="tc" type="button" data-action="ouvrir" data-id="${t.id}">
        <span class="tt">${t.titre}</span>
        <span class="tm">${colonnes ? details : [pastille(t.categorie), ...details, qui(t.pour)]}</span>
      </button>
      ${colonnes ? h`<span class="col-cat">${pastille(t.categorie)}</span><span class="col-qui">${qui(t.pour)}</span>` : ''}
      ${ech ? (souple ? h`<span class="ech"><span class="souple">${ech}</span></span>` : h`<span class="ech ${classeEch}">${ech}</span>`) : ''}
    </div>`;
}

// ---------- server ----------

class Deconnecte extends Error {}

async function api(methode, url, corps = methode === 'GET' ? undefined : {}) {
  const rep = await fetch(url, {
    method: methode,
    headers: corps ? { 'Content-Type': 'application/json' } : {},
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const donnees = await rep.json().catch(() => ({}));
  if (rep.status === 401) {
    moi = null;
    route();
    throw new Deconnecte();
  }
  if (!rep.ok) throw Object.assign(new Error(donnees.erreur || 'Une erreur est survenue.'), { statut: rep.status });
  return donnees;
}

// A short message at the bottom, with an optional button (« Annuler »).
let minuterie;
function annoncer(texte, { bouton, faire, duree = bouton ? 6000 : 2600 } = {}) {
  const zone = document.getElementById('message');
  zone.innerHTML = rendre(h`<span>${texte}</span>${bouton ? h`<button type="button">${bouton}</button>` : ''}`);
  zone.querySelector('button')?.addEventListener('click', async () => {
    zone.classList.remove('visible');
    clearTimeout(minuterie);
    try {
      await faire();
    } catch (e) {
      if (!(e instanceof Deconnecte)) annoncer(e.message);
    }
  });
  zone.classList.add('visible');
  clearTimeout(minuterie);
  minuterie = setTimeout(() => zone.classList.remove('visible'), duree);
}
const echec = e => { if (!(e instanceof Deconnecte)) annoncer(e.message); };

async function enregistrerPreferences(changements) {
  preferences = { ...preferences, ...changements };
  try {
    await api('PATCH', 'api/preferences', changements);
  } catch (e) {
    echec(e);
  }
}

// Re-render the current page in place after a change.
// What is being typed in the field of the home page, kept across a refresh.
let brouillon = null;
async function rafraichir() {
  if (formulaire && page.contains(formulaire.zone) && formulaire.etat.titre) brouillon = formulaire.etat;
  const y = scrollY;
  const actif = document.activeElement?.id;
  await route();
  scrollTo(0, y);
  if (actif) document.getElementById(actif)?.focus();
}

// Others change the tasks too: reload the page when one comes back to it (tab, app, phone woken
// up). Never under an open dialog or while typing: the refresh waits.
let chargeLe = 0;
let enAttente = false;
const occupe = () => fenetre.open || page.querySelector('.ajout.ouvert');
function auRetour() {
  if (document.hidden || Date.now() - chargeLe < 2000) return;
  if (occupe()) enAttente = true;
  else rafraichir();
}
document.addEventListener('visibilitychange', auRetour);
window.addEventListener('focus', auRetour);
fenetre.addEventListener('close', () => {
  if (!enAttente) return;
  enAttente = false;
  rafraichir();
});

// ---------- navigation ----------

async function route() {
  chargeLe = Date.now();
  const [, section = ''] = (location.hash.slice(1) || '/').split('/');
  try {
    // In the portal, the profile may have been changed from another tab: ask each time.
    ({ moi, portail, jour, personnes, teintes, preferences } = await api('GET', 'api/session'));
    if (!moi) {
      montrerNavigation(false);
      return portail ? location.assign(portail.accueil) : await pageConnexion();
    }
    montrerNavigation(section);
    if (section === '') return await pageAccueil();
    if (section === 'taches') return await pageTaches();
    if (section === 'categories') return await pageCategories();
    if (section === 'tri') return await pageTri();
    if (section === 'famille' && !portail) return await pageFamille();
    location.hash = '#/';
  } catch (e) {
    if (!(e instanceof Deconnecte)) afficher(h`<p class="vide">${e.message}</p>`);
  }
}

function montrerNavigation(section) {
  entete.hidden = section === false;
  navBas.hidden = section === false;
  if (section === false) return;
  const onglet = section === '' || section === 'tri' ? 'accueil' : section;
  for (const a of document.querySelectorAll('[data-onglet]')) a.classList.toggle('actif', a.dataset.onglet === onglet);
  const retour = entete.querySelector('.retour-portail');
  retour.hidden = !portail;
  if (portail) retour.href = portail.accueil;
  const profil = entete.querySelector('.profil');
  profil.innerHTML = rendre(h`${avatar(moi)} <span class="nom">${moi.nom}</span>`);
  profil.title = portail ? 'Retour au portail de la famille' : 'La famille et le choix du profil';
}

entete.querySelector('.profil').addEventListener('click', () => {
  if (portail) location.assign(portail.accueil);
  else location.hash = '#/famille';
});

// Clicks and changes inside pages and the dialog are dispatched by data-action / data-change.
const actions = {};
for (const zone of [page, fenetre]) {
  zone.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || !actions[el.dataset.action]) return;
    e.preventDefault();
    Promise.resolve(actions[el.dataset.action](el.dataset, el)).catch(echec);
  });
  zone.addEventListener('change', e => {
    const el = e.target.closest('[data-change]');
    if (el) Promise.resolve(actions[el.dataset.change](el.dataset, el)).catch(echec);
  });
}
fenetre.addEventListener('click', e => {
  // A click on the backdrop closes the dialog.
  if (e.target === fenetre) fenetre.close();
});

function ouvrirFenetre(contenu, classe = '') {
  fenetre.className = classe;
  fenetre.innerHTML = rendre(contenu);
  if (!fenetre.open) fenetre.showModal();
}
actions.fermer = () => fenetre.close();

async function chargerCategories() {
  const resume = await api('GET', 'api/categories');
  mesCategories = resume.miennes;
  return resume;
}

// ---------- checking a task ----------

actions.cocher = async ({ id, version }, el) => {
  el.closest('.t')?.classList.add('fait');
  try {
    const { realisation, revient } = await api('POST', `api/taches/${id}/fait`, { version: Number(version) });
    if (fenetre.open && fenetre.dataset.tache === id) fenetre.close();
    annoncer(revient ? `✓ Fait ! Revient ${revient === d.ajouterJours(jour, 1) ? 'demain' : jourLong(revient)}` : '✓ Fait !', {
      bouton: 'Annuler',
      faire: async () => {
        await api('DELETE', `api/realisations/${realisation}`);
        await rafraichir();
      },
    });
  } finally {
    await rafraichir();
  }
};

// ---------- the card of a task ----------

function itineraire(lieu) {
  const q = encodeURIComponent([lieu.nom, lieu.adresse].filter(Boolean).join(', '));
  if (/iPhone|iPad|Macintosh/.test(navigator.userAgent)) return `https://maps.apple.com/?q=${q}`;
  if (/Android/.test(navigator.userAgent)) return `geo:0,0?q=${q}`;
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

actions.ouvrir = async ({ id }) => {
  const t = await api('GET', `api/taches/${id}`);
  const quand = t.quand === 'aucune' ? `Sans date · ${ageTexte(t.age)}` : t.quand === 'date'
    ? `📅 ${jourCourt(t.echeance)}${t.heure ? ` · ${heureTexte(t.heure)}` : ''}`
    : `${t.quand === 'semaine' ? 'Cette semaine' : 'Ce mois-ci'} · ${echeanceTexte(t)}`;
  ouvrirFenetre(h`
    <div class="fiche">
      <div class="haut"><span>Ajoutée${t.auteur ? ` par ${t.auteur.nom}` : ''} le ${jourCourt(t.cree_le.slice(0, 10))}</span>
        <button class="x" type="button" data-action="fermer" aria-label="Fermer">✕</button></div>
      <h2>${t.titre}</h2>
      <div class="puces-fiche">${pastille(t.categorie)} <span class="info ${t.groupe === 'retard' ? 'r' : ''}">${quand}</span> ${qui(t.pour, true)}</div>
      ${t.visible_par.length ? h`<p class="info">👁 Visible aussi par ${noms(t.visible_par)}</p>` : ''}
      ${t.texte_recurrence ? h`<p class="info">↻ ${majuscule(t.texte_recurrence)}</p>` : ''}
      ${t.lieu ? h`
        <div class="lieu-fiche">
          <div><b>📍 ${t.lieu.nom}</b>${t.lieu.adresse ? h`<small>${t.lieu.adresse}</small>` : ''}</div>
          <div class="boutons-lieu">
            <a class="bouton" href="${itineraire(t.lieu)}" target="_blank" rel="noopener">🧭 Itinéraire</a>
            <button class="bouton second" type="button" data-action="copier" data-texte="${[t.lieu.nom, t.lieu.adresse].filter(Boolean).join(', ')}">Copier</button>
          </div>
        </div>` : ''}
      ${t.note ? h`<div class="note"><b>Note</b> ${t.note}</div>` : ''}
      ${t.nb_faites ? h`<p class="historique">Faite ${pluriel(t.nb_faites, 'fois', 'fois')} · dernière : ${jourCourt(t.historique[0].le.slice(0, 10))}${t.historique[0].par_nom ? `, ${t.historique[0].par_nom}` : ''}</p>` : ''}
      <div class="actions-fiche">
        <button class="bouton second" type="button" data-action="modifier" data-id="${t.id}">Modifier</button>
        ${t.faite_le ? '' : h`<button class="bouton" type="button" data-action="cocher" data-id="${t.id}" data-version="${t.version}">✓ C’est fait</button>`}
      </div>
    </div>`, 'panneau');
  fenetre.dataset.tache = String(t.id);
};

actions.copier = async ({ texte }) => {
  try {
    await navigator.clipboard.writeText(texte);
  } catch {
    // Without HTTPS the clipboard API is missing: the old way still works.
    const zone = Object.assign(document.createElement('textarea'), { value: texte });
    document.body.append(zone);
    zone.select();
    document.execCommand('copy');
    zone.remove();
  }
  annoncer('Adresse copiée.');
};

actions.modifier = async ({ id }) => {
  const t = await api('GET', `api/taches/${id}`);
  ouvrirFormulaire(t);
};

// ---------- the task form ----------
// The same form adds and changes a task: inline under the field of the home page on a computer,
// in the side panel (full screen on a phone) otherwise. `etat` holds what is chosen; the fields
// the title filled are replaced while it is typed, unless chosen by hand (`touches`).

// For me by default; seen only by me and the people it is for, unless shown to others.
const etatVide = () => ({
  titre: '', quand: 'aucune', echeance: null, heure: null, categorie_id: null, pour_ids: [moi.id], visible_ids: [],
  partis: [], lieu: null, recurrence: null, note: '', touches: new Set(), reconnus: [], ajoutCategorie: false,
});

function etatDe(t) {
  return {
    ...etatVide(),
    id: t.id,
    version: t.version,
    titre: t.titre,
    quand: t.quand,
    echeance: t.echeance,
    heure: t.heure,
    categorie_id: t.categorie?.id ?? null,
    categorieAutre: t.categorie && t.categorie.proprietaire_id !== moi.id ? t.categorie : null,
    auteur_id: t.auteur?.id ?? null,
    pour_ids: t.pour.map(p => p.id),
    visible_ids: t.visible_par.map(p => p.id),
    // People gone from the family stay where they were, until taken off.
    partis: [...t.pour, ...t.visible_par].filter(p => !personnes.some(x => x.id === p.id)),
    lieu: t.lieu,
    recurrence: t.recurrence,
    note: t.note ?? '',
    // Nothing is guessed again from the title of an existing task.
    touches: new Set(['quand', 'heure', 'categorie_id', 'pour_ids', 'recurrence']),
  };
}

const choix = (actif, action, valeur, texte, classe = '') =>
  h`<button type="button" class="${actif ? 'on' : ''} ${classe}" data-action="${action}" data-valeur="${valeur}" aria-pressed="${String(actif)}">${texte}</button>`;

function champsQuand(e) {
  const date = e.quand === 'date' ? e.echeance : null;
  const precise = date && ![jour, d.ajouterJours(jour, 1), d.weekend(jour)].includes(date);
  return h`
    <div class="choix">
      ${choix(e.quand === 'aucune', 'quand', 'aucune', 'Sans date')}
      ${choix(date === jour, 'quand', 'aujourdhui', 'Aujourd’hui')}
      ${choix(date === d.ajouterJours(jour, 1) && date !== d.weekend(jour), 'quand', 'demain', 'Demain')}
      ${choix(date === d.weekend(jour) && date !== jour, 'quand', 'weekend', 'Ce week-end')}
      <label class="choix-date ${precise ? 'on' : ''}">📅 <input type="date" data-change="date" value="${date ?? ''}" aria-label="Choisir un jour"></label>
      ${choix(e.quand === 'semaine', 'quand', 'semaine', 'Cette semaine', 'souple')}
      ${choix(e.quand === 'mois', 'quand', 'mois', 'Ce mois-ci', 'souple')}
    </div>
    ${e.quand === 'date' ? h`<label class="heure">🕒 <input type="time" data-change="heure" value="${e.heure ?? ''}" aria-label="Heure, facultative"> <small>heure facultative</small></label>` : ''}`;
}

function champsCategorie(e) {
  const cases = [
    ...mesCategories.map(c => h`
      <button type="button" class="case t-${c.couleur} ${e.categorie_id === c.id ? 'on' : ''}" data-action="categorie" data-valeur="${c.id}" aria-pressed="${String(e.categorie_id === c.id)}">
        <span class="e">${c.emoji}</span>${c.nom}</button>`),
    e.categorieAutre ? h`
      <button type="button" class="case ext t-${e.categorieAutre.couleur} ${e.categorie_id === e.categorieAutre.id ? 'on' : ''}" data-action="categorie" data-valeur="${e.categorieAutre.id}" title="Une catégorie d’une autre personne">
        <span class="e">${e.categorieAutre.emoji}</span>${e.categorieAutre.nom}</button>` : '',
    h`<button type="button" class="case t-aucune ${e.categorie_id == null ? 'on' : ''}" data-action="categorie" data-valeur="" aria-pressed="${String(e.categorie_id == null)}"><span class="e">📌</span>Aucune</button>`,
    h`<button type="button" class="case plus" data-action="nouvelle-categorie-rapide"><span class="e">＋</span>Autre</button>`,
  ];
  return h`
    <div class="cases">${cases}</div>
    ${e.ajoutCategorie ? h`
      <div class="ajout-categorie">
        <input id="rapide-emoji" class="emoji-saisie" value="🏷️" maxlength="16" aria-label="Emoji">
        <input id="rapide-nom" placeholder="Nom de la catégorie" maxlength="40" aria-label="Nom de la catégorie">
        <button class="bouton petit" type="button" data-action="creer-categorie-rapide">Créer</button>
      </div>` : ''}`;
}

// One button per member, several may be chosen; `ids` the chosen ones, `auteur` chosen for good.
function gens(liste, ids, action, auteur = null) {
  return h`
    <div class="gens">${liste.map(p => (p.id === auteur
      ? h`<button type="button" class="on" disabled aria-pressed="true" title="La voit toujours : l’a notée">${avatar(p)}${p.nom}</button>`
      : h`<button type="button" class="${ids.includes(p.id) ? 'on' : ''}" data-action="${action}" data-valeur="${p.id}" aria-pressed="${String(ids.includes(p.id))}">${avatar(p)}${p.nom}</button>`))}
    </div>`;
}
const auteurDe = e => e.auteur_id ?? moi.id;
function champsPour(e) {
  const partis = e.partis.filter(p => e.pour_ids.includes(p.id));
  return gens([...partis, ...personnes], e.pour_ids, 'pour');
}
// The people it is for see it anyway; its author too, shown chosen for good.
function champsVisible(e) {
  const autres = [...e.partis.filter(p => e.visible_ids.includes(p.id)), ...personnes]
    .filter(p => !e.pour_ids.includes(p.id));
  return autres.length ? gens(autres, e.visible_ids, 'voit', auteurDe(e)) : h`<small class="aide">Toute la famille la voit déjà.</small>`;
}

function champsRecurrence(e) {
  const r = e.recurrence;
  const f = r?.f ?? '';
  const unites = { jour: 'jour(s)', semaine: 'semaine(s)', mois: 'mois', annee: 'an(s)' };
  const jours = r?.jours ?? (e.echeance ? [d.jourSemaine(e.echeance)] : []);
  let revient = '';
  if (r) {
    try {
      const norme = d.normaliserRecurrence(r);
      const echeance = e.quand === 'date' && e.echeance ? e.echeance : d.premiere(norme, jour);
      revient = d.prochaine(norme, echeance, echeance > jour ? echeance : jour);
    } catch {
      revient = '';
    }
  }
  return h`
    <div class="choix">
      ${choix(!r, 'recurrence', '', 'Non')}
      ${choix(f === 'jour', 'recurrence', 'jour', 'Chaque jour')}
      ${choix(f === 'semaine', 'recurrence', 'semaine', 'Chaque semaine')}
      ${choix(f === 'mois', 'recurrence', 'mois', 'Chaque mois')}
      ${choix(f === 'annee', 'recurrence', 'annee', 'Chaque année')}
    </div>
    ${r ? h`
      <div class="recurrence">
        <label class="ligne-champ">Toutes les <input type="number" min="1" max="99" value="${r.n ?? 1}" data-change="intervalle" aria-label="Intervalle"> ${unites[f]}${f === 'semaine' ? ', le :' : ''}</label>
        ${f === 'semaine' && r.mode !== 'apres' ? h`
          <div class="jours">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((l, i) => h`
            <button type="button" class="${jours.includes(i + 1) ? 'on' : ''}" data-action="jour-semaine" data-valeur="${i + 1}" aria-label="${d.NOMS_JOURS[i]}" aria-pressed="${String(jours.includes(i + 1))}">${l}</button>`)}</div>` : ''}
        ${f === 'mois' && r.mode !== 'apres' ? h`
          <label class="ligne-champ"><input type="checkbox" data-change="dernier-jour" ${r.jm === -1 ? 'checked' : ''}> le dernier jour du mois</label>` : ''}
        <label class="mode"><input type="radio" name="mode" value="fixe" data-change="mode" ${r.mode !== 'apres' ? 'checked' : ''}>
          <span><b>À date fixe</b> — même si c’est fait en retard</span></label>
        <label class="mode"><input type="radio" name="mode" value="apres" data-change="mode" ${r.mode === 'apres' ? 'checked' : ''}>
          <span><b>Après la dernière fois</b> — compte à partir du jour où c’est fait</span></label>
        ${revient ? h`<p class="aide">Une fois cochée, elle revient le <b>${jourLong(revient)}</b>.</p>` : ''}
      </div>` : ''}`;
}

function champsLieu(e) {
  const l = e.lieu;
  return h`
    <div class="lieu-champ">
      <input id="lieu-nom" class="input" placeholder="📍 Adresse ou lieu…" autocomplete="off" value="${l?.nom ?? ''}" data-saisie="lieu-nom" aria-label="Où">
      <input id="lieu-adresse" class="input" placeholder="Adresse (facultatif)" autocomplete="off" value="${l?.id ? '' : l?.adresse ?? ''}" data-saisie="lieu-adresse" aria-label="Adresse" ${l?.nom && !l.id ? '' : 'hidden'}>
      ${l?.id && l.adresse ? h`<small class="aide">${l.adresse}</small>` : ''}
      <div class="suggestions" hidden></div>
    </div>`;
}

function detailsFormulaire(e) {
  return h`
    <div class="champ"><div class="lbl">Quand</div>${champsQuand(e)}</div>
    <div class="champ"><div class="lbl">Catégorie <small>parmi les vôtres</small></div>${champsCategorie(e)}</div>
    <div class="champ"><div class="lbl">Pour qui <small>une, plusieurs ou personne</small></div>${champsPour(e)}</div>
    <div class="champ"><div class="lbl">Visible aussi par <small>facultatif</small></div>${champsVisible(e)}</div>
    <div class="champ"><div class="lbl">Où <small>facultatif</small></div>${champsLieu(e)}</div>
    <div class="champ large"><div class="lbl">Se répète</div>${champsRecurrence(e)}</div>
    <div class="champ large"><div class="lbl">Note</div>
      <textarea id="note" class="input" rows="2" placeholder="Téléphone, référence, ce qu’il faut apporter…" data-saisie="note" maxlength="2000">${e.note}</textarea></div>`;
}

// The form being filled: its state, and the element it lives in (inline or in the dialog).
let formulaire = null;

function majDetails() {
  const { etat, zone } = formulaire;
  const details = zone.querySelector('.details');
  const actif = document.activeElement?.id;
  details.innerHTML = rendre(detailsFormulaire(etat));
  const devine = zone.querySelector('.devine');
  if (devine) {
    devine.hidden = !etat.reconnus.length;
    devine.textContent = etat.reconnus.length ? `✨ ${etat.reconnus.join(', ')} ${etat.reconnus.length > 1 ? 'reconnus' : 'reconnu'}` : '';
  }
  // The home page and the dialog may both hold a form: look in this one only.
  if (actif && actif !== 'titre') zone.querySelector(`#${actif}`)?.focus();
}

function surTitre(valeur) {
  const e = formulaire.etat;
  e.titre = valeur;
  if (e.id) return;
  const lu = deviner(valeur, { aujourdhui: jour, categories: mesCategories, personnes });
  e.reconnus = lu.reconnus.filter(r => !e.touches.has({ date: 'quand', heure: 'heure', 'catégorie': 'categorie_id', 'pour qui': 'pour_ids', 'répétition': 'recurrence' }[r]));
  if (!e.touches.has('quand')) [e.quand, e.echeance] = [lu.quand ?? 'aucune', lu.echeance ?? null];
  if (!e.touches.has('heure')) e.heure = lu.heure ?? null;
  if (!e.touches.has('categorie_id')) e.categorie_id = lu.categorie_id ?? null;
  if (!e.touches.has('pour_ids')) {
    e.pour_ids = lu.pour_ids ?? [moi.id];
    e.visible_ids = e.visible_ids.filter(id => !e.pour_ids.includes(id));
  }
  if (!e.touches.has('recurrence')) e.recurrence = lu.recurrence ?? null;
  e.titreLu = lu.titre;
  majDetails();
}

function lierFormulaire(zone, etat) {
  const lie = { zone, etat };
  formulaire = lie;
  // The inline form of the home page and the dialog may both exist: the one used is the current one.
  zone.addEventListener('focusin', () => { formulaire = lie; });
  zone.addEventListener('pointerdown', () => { formulaire = lie; });
  const titre = zone.querySelector('#titre');
  titre.addEventListener('input', () => surTitre(titre.value));
  titre.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      envoyerFormulaire().catch(echec);
    }
  });
  zone.addEventListener('input', ev => {
    const champ = ev.target.dataset.saisie;
    if (!champ) return;
    formulaire = lie;
    const e = formulaire.etat;
    if (champ === 'note') e.note = ev.target.value;
    if (champ === 'lieu-adresse') e.lieu = { ...e.lieu, adresse: ev.target.value };
    if (champ === 'lieu-nom') {
      // Typed by hand: a new place (the address field shows), no longer a known one.
      e.lieu = ev.target.value.trim() ? { nom: ev.target.value, adresse: e.lieu?.id ? '' : e.lieu?.adresse ?? '' } : null;
      const adresse = zone.querySelector('#lieu-adresse');
      adresse.hidden = !e.lieu;
      if (e.lieu && !e.lieu.adresse) adresse.value = '';
      zone.querySelector('.lieu-champ .aide')?.remove();
      chercherLieux(ev.target.value);
    }
  });
}

let rechercheLieu = 0;
async function chercherLieux(texte) {
  const numero = ++rechercheLieu;
  const lieux = texte.trim() ? await api('GET', `api/lieux?q=${encodeURIComponent(texte)}`) : [];
  if (numero !== rechercheLieu || !formulaire) return;
  const boite = formulaire.zone.querySelector('.suggestions');
  if (!boite) return;
  boite.hidden = !lieux.length;
  boite.innerHTML = rendre([
    ...lieux.map(l => h`
      <button type="button" data-action="choisir-lieu" data-id="${l.id}" data-nom="${l.nom}" data-adresse="${l.adresse}">
        <b>📍 ${l.nom}</b><small>${l.adresse}${l.n > 1 ? ` · déjà utilisé ${l.n} fois` : ''}</small></button>`),
    h`<button type="button" data-action="garder-lieu"><small>✏️ Garder « ${texte.trim()} » tel quel</small></button>`,
  ]);
}

actions['choisir-lieu'] = ({ id, nom, adresse }) => {
  formulaire.etat.lieu = { id: Number(id), nom, adresse };
  majDetails();
};
actions['garder-lieu'] = () => {
  formulaire.zone.querySelector('.suggestions').hidden = true;
  formulaire.zone.querySelector('#lieu-adresse')?.focus();
};

const toucher = (...champs) => champs.forEach(c => formulaire.etat.touches.add(c));
actions.quand = ({ valeur }) => {
  const e = formulaire.etat;
  toucher('quand');
  const jours = { aujourdhui: jour, demain: d.ajouterJours(jour, 1), weekend: d.weekend(jour) };
  if (jours[valeur]) [e.quand, e.echeance] = ['date', jours[valeur]];
  else [e.quand, e.echeance, e.heure] = [valeur, valeur === 'semaine' ? d.dimanche(jour) : valeur === 'mois' ? d.finDuMois(jour) : null, null];
  if (e.quand !== 'date' && e.recurrence) e.recurrence = null;
  majDetails();
};
actions.date = (_, el) => {
  const e = formulaire.etat;
  toucher('quand');
  if (el.value) [e.quand, e.echeance] = ['date', el.value];
  majDetails();
};
actions.heure = (_, el) => {
  toucher('heure');
  formulaire.etat.heure = el.value || null;
};
actions.categorie = ({ valeur }) => {
  toucher('categorie_id');
  formulaire.etat.categorie_id = valeur ? Number(valeur) : null;
  majDetails();
};
// It may end up for nobody. Taking myself off, I keep seeing it (« Visible aussi par »), unless I
// take that off too.
actions.pour = ({ valeur }) => {
  const e = formulaire.etat;
  const id = Number(valeur);
  toucher('pour_ids');
  if (!e.pour_ids.includes(id)) e.pour_ids = [...e.pour_ids, id];
  else {
    e.pour_ids = e.pour_ids.filter(x => x !== id);
    if (id === moi.id && id !== auteurDe(e)) e.visible_ids = [...e.visible_ids, id];
  }
  e.visible_ids = e.visible_ids.filter(x => !e.pour_ids.includes(x));
  majDetails();
};
actions.voit = ({ valeur }) => {
  const e = formulaire.etat;
  const id = Number(valeur);
  e.visible_ids = e.visible_ids.includes(id) ? e.visible_ids.filter(x => x !== id) : [...e.visible_ids, id];
  majDetails();
};
actions.recurrence = ({ valeur }) => {
  const e = formulaire.etat;
  toucher('recurrence');
  e.recurrence = valeur ? { f: valeur, n: 1, mode: e.recurrence?.mode ?? 'fixe' } : null;
  if (e.recurrence && e.quand !== 'date') [e.quand, e.echeance] = ['date', d.premiere(e.recurrence, jour)];
  majDetails();
};
actions.intervalle = (_, el) => {
  formulaire.etat.recurrence.n = Math.min(99, Math.max(1, Number(el.value) || 1));
  majDetails();
};
actions['jour-semaine'] = ({ valeur }) => {
  const e = formulaire.etat;
  const j = Number(valeur);
  const jours = new Set(e.recurrence.jours ?? (e.echeance ? [d.jourSemaine(e.echeance)] : []));
  if (jours.has(j) && jours.size > 1) jours.delete(j);
  else jours.add(j);
  e.recurrence.jours = [...jours].sort();
  // Due on the first of the chosen days from today.
  [e.quand, e.echeance] = ['date', d.premiere(d.normaliserRecurrence(e.recurrence), jour)];
  majDetails();
};
actions['dernier-jour'] = (_, el) => {
  const r = formulaire.etat.recurrence;
  if (el.checked) r.jm = -1;
  else delete r.jm;
  majDetails();
};
actions.mode = (_, el) => {
  formulaire.etat.recurrence.mode = el.value;
  majDetails();
};
actions['nouvelle-categorie-rapide'] = () => {
  formulaire.etat.ajoutCategorie = !formulaire.etat.ajoutCategorie;
  majDetails();
  formulaire.zone.querySelector('#rapide-nom')?.focus();
};
actions['creer-categorie-rapide'] = async () => {
  const zone = formulaire.zone;
  const c = await api('POST', 'api/categories', {
    nom: zone.querySelector('#rapide-nom').value,
    emoji: zone.querySelector('#rapide-emoji').value.trim() || '🏷️',
    couleur: teintes[mesCategories.length % teintes.length],
  });
  await chargerCategories();
  Object.assign(formulaire.etat, { categorie_id: c.id, ajoutCategorie: false });
  toucher('categorie_id');
  majDetails();
};

let envoiEnCours = false;
async function envoyerFormulaire() {
  if (envoiEnCours) return;
  envoiEnCours = true;
  try {
    await envoyer();
  } finally {
    envoiEnCours = false;
  }
}
async function envoyer() {
  const { etat: e, zone } = formulaire;
  const titre = (e.id ? e.titre : e.titreLu ?? e.titre).trim();
  if (!titre) {
    zone.querySelector('#titre').focus();
    return;
  }
  const corps = {
    titre,
    note: e.note,
    quand: e.quand,
    echeance: e.echeance,
    heure: e.quand === 'date' ? e.heure : null,
    categorie_id: e.categorie_id,
    pour_ids: e.pour_ids,
    visible_ids: e.visible_ids,
    recurrence: e.recurrence,
    lieu: e.lieu?.id ? { id: e.lieu.id } : e.lieu,
  };
  const erreur = zone.querySelector('.erreur');
  try {
    if (e.id) {
      await api('PATCH', `api/taches/${e.id}`, { ...corps, version: e.version });
      fenetre.close();
      annoncer('Tâche enregistrée.');
    } else {
      const t = await api('POST', 'api/taches', corps);
      if (fenetre.open) fenetre.close();
      formulaire = null;
      annoncer(`Ajoutée : ${t.titre}`);
    }
  } catch (err) {
    if (err instanceof Deconnecte) return;
    if (erreur) erreur.textContent = err.message;
    else annoncer(err.message);
    return;
  }
  await rafraichir();
}
actions.envoyer = () => envoyerFormulaire();

actions.supprimer = async () => {
  const e = formulaire.etat;
  if (!confirm(`Supprimer « ${e.titre} » ? Elle disparaîtra aussi de l’historique.`)) return;
  await api('DELETE', `api/taches/${e.id}`, { version: e.version });
  fenetre.close();
  annoncer('Tâche supprimée.');
  await rafraichir();
};

// In the dialog: a new task (with what was already typed), or a task to change.
function ouvrirFormulaire(t = null, depart = {}) {
  const etat = t ? etatDe(t) : { ...etatVide(), ...depart };
  ouvrirFenetre(h`
    <form class="formulaire" novalidate>
      <div class="form-haut">
        <button class="lien-bouton" type="button" data-action="fermer">Annuler</button>
        <b>${t ? 'Modifier la tâche' : 'Nouvelle tâche'}</b>
        <button class="bouton petit" type="button" data-action="envoyer">${t ? 'Enregistrer' : 'Ajouter'}</button>
      </div>
      <div class="form-corps">
        <input id="titre" class="champ-titre" value="${etat.titre}" placeholder="Que faut-il faire ?" maxlength="200" autocomplete="off" aria-label="Titre">
        <div class="devine" hidden></div>
        <div class="details"></div>
        <p class="erreur" role="alert"></p>
        ${t ? h`<button class="bouton danger" type="button" data-action="supprimer">Supprimer</button>` : ''}
      </div>
    </form>`, 'panneau');
  delete fenetre.dataset.tache;
  lierFormulaire(fenetre.querySelector('form'), etat);
  if (!t && etat.titre) surTitre(etat.titre);
  else majDetails();
  if (!t) fenetre.querySelector('#titre').focus();
}
actions['nouvelle-tache'] = () => ouvrirFormulaire();
fenetre.addEventListener('close', () => {
  if (formulaire?.zone && fenetre.contains(formulaire.zone)) formulaire = null;
});

// ---------- home ----------

const COMPTEURS = [
  ['retard', 'r', n => `${n} en retard`],
  ['aujourdhui', 'a', n => `${n} aujourd’hui`],
  ['semaine', '', n => `${n} d’ici dimanche`],
  ['sans_date', 'o', n => `${n} sans date, à caser`],
];

async function pageAccueil() {
  const [a] = await Promise.all([api('GET', 'api/accueil'), chargerCategories()]);
  const compte = { retard: a.retard.length, aujourdhui: a.aujourdhui.length, semaine: a.semaine.length, sans_date: a.nb_sans_date };
  const aFaire = compte.retard + compte.aujourdhui + compte.semaine;
  const parJour = grouperPar(a.semaine.filter(t => t.quand === 'date'), t => t.echeance);
  const souples = a.semaine.filter(t => t.quand !== 'date');
  const section = (titre, n, contenu, classe = '') => h`
    <div class="sec ${classe}"><h2>${titre}</h2><span class="n">${n}</span><span class="filet"></span></div>${contenu}`;
  const rienNePresse = !compte.retard && !compte.aujourdhui;
  const autre = a.fait_aujourdhui.par.find(p => p.id !== moi.id);

  afficher(h`
    <div class="colonnes-accueil">
      <section class="principal">
        <div class="surtitre">${majuscule(jourLong(a.jour))}</div>
        <h1>Bonjour ${moi.nom}${aFaire ? h`<em>— ${pluriel(aFaire, 'chose', 'choses')} à faire bientôt</em>` : ''}</h1>
        ${a.tri.propose ? h`
          <div class="bandeau-tri">
            <span>🧺 <b>C’est le moment de faire le tri</b> : ${pluriel(a.tri.n, 'tâche attend', 'tâches attendent')} une décision.</span>
            <a class="bouton petit" href="#/tri">Faire le tri</a>
            <button class="lien-bouton" type="button" data-action="passer-tri">Plus tard</button>
          </div>` : ''}
        <form class="ajout" novalidate>
          <div class="l">
            <input id="titre" class="texte" placeholder="Noter une tâche…" autocomplete="off" maxlength="200" aria-label="Noter une tâche">
            <span class="devine" hidden></span>
            <button class="bouton" type="button" data-action="envoyer" aria-label="Ajouter">Ajouter ↵</button>
          </div>
          <div class="details"></div>
          <p class="erreur" role="alert"></p>
        </form>
        <div class="resume">
          ${COMPTEURS.map(([nom, classe, texte]) => h`<button type="button" class="${classe}" data-action="aller" data-valeur="${nom}"><b>${compte[nom]}</b><small>${texte(compte[nom]).replace(/^\d+ /, '')}</small></button>`)}
        </div>
        <div class="filtres"><span class="l">Afficher</span>
          <button type="button" class="puce ${a.pour === 'tous' ? 'on' : ''}" data-action="accueil-pour" data-valeur="tous">Toutes</button>
          <button type="button" class="puce ${a.pour === 'moi' ? 'on' : ''}" data-action="accueil-pour" data-valeur="moi">${avatar(moi)} Pour moi</button>
        </div>
        ${rienNePresse ? h`
          <div class="tout-fait">
            <div class="fete" aria-hidden="true">🎉</div>
            <h2>Tout est fait pour aujourd’hui</h2>
            ${a.fait_aujourdhui.n ? h`<p>${pluriel(a.fait_aujourdhui.n, 'tâche cochée', 'tâches cochées')} aujourd’hui${autre ? `, dont ${autre.n} par ${autre.nom}` : ''}.</p>` : ''}
          </div>
          ${a.ensuite.length && !a.semaine.length ? section('Ensuite', '', h`<div class="liste">${a.ensuite.map(t => ligne(t))}</div>`) : ''}` : ''}
        ${compte.retard ? h`<div id="ancre-retard" class="ancre"></div>${section('En retard', compte.retard, h`<div class="liste">${a.retard.map(t => ligne(t))}</div>`, 'retard')}` : ''}
        ${compte.aujourdhui ? h`<div id="ancre-aujourdhui" class="ancre"></div>${section('Aujourd’hui', compte.aujourdhui, h`<div class="liste">${a.aujourdhui.map(t => ligne(t, { sansEcheance: !t.heure }))}</div>`)}` : ''}
        ${compte.semaine ? h`<div id="ancre-semaine" class="ancre"></div>${section('Cette semaine', compte.semaine, h`
          <div class="liste">
            ${souples.length ? h`<div class="jourlbl">Quand vous pouvez</div>${souples.map(t => ligne(t))}` : ''}
            ${Object.entries(parJour).map(([j, ts]) => h`<div class="jourlbl">${majuscule(d.NOMS_JOURS[d.jourSemaine(j) - 1])} ${partie(j)[2]}</div>${ts.map(t => ligne(t, { sansEcheance: !t.heure }))}`)}
            <a class="voir" href="#/taches">Voir toute la liste →</a>
          </div>`)}` : ''}
      </section>
      <aside class="cote">
        ${a.caser.length ? h`
          <div class="carte caser">
            <h3>À caser <small>${pluriel(a.nb_sans_date, 'tâche sans date', 'tâches sans date')}</small></h3>
            <p>Un moment de libre ? Les plus anciennes d’abord.</p>
            ${a.caser.map(t => h`
              <div class="ic">
                <button class="ic-titre" type="button" data-action="ouvrir" data-id="${t.id}">${t.titre}<small class="${t.a_revoir ? 'vieux' : ''}">notée ${ageLong(t.age)}</small></button>
                <button class="mini" type="button" data-action="caser" data-id="${t.id}" data-version="${t.version}">Aujourd’hui</button>
              </div>`)}
            <a class="lien" href="#/tri">Les ${a.nb_sans_date} sans date · Faire le tri →</a>
          </div>` : ''}
        <div class="carte cats">
          <h3>Mes catégories</h3>
          ${a.categories.miennes.map(c => h`
            <a href="#/taches" data-action="filtrer-categorie" data-cle="${c.cle}" class="t-${c.couleur}"><span class="e">${c.emoji}</span>${c.nom}
              <span class="n ${c.en_retard ? 'r' : ''}">${c.a_faire}${c.en_retard ? ` · ${c.en_retard} en retard` : ''}</span></a>`)}
          ${a.categories.autres.filter(c => !c.comme).length ? h`
            <div class="sep">Chez les autres</div>
            ${a.categories.autres.filter(c => !c.comme).map(c => h`
              <a href="#/taches" data-action="filtrer-categorie" data-cle="${c.cle}" class="ext t-${c.couleur}"><span class="e">${c.emoji}</span>${c.nom}<small>· ${c.proprietaire.nom}</small>
                <span class="n ${c.en_retard ? 'r' : ''}">${c.a_faire}${c.en_retard ? ` · ${c.en_retard} en retard` : ''}</span></a>`)}` : ''}
          <a class="lien" href="#/categories">Gérer mes catégories →</a>
        </div>
        ${a.fait.length ? h`
          <div class="carte">
            <h3>Fait récemment</h3>
            ${a.fait.map(r => h`
              <div class="fait"><span class="ok" aria-hidden="true">✓</span>
                <div><s>${r.titre}</s><small>${r.par?.nom ?? ''} · ${horodatageTexte(r.le)}${r.revenue ? ' · revenue aujourd’hui' : ''}</small></div></div>`)}
            <a class="lien" href="#/taches" data-action="voir-faites">Tout l’historique →</a>
          </div>` : ''}
      </aside>
    </div>`);
  lierAjoutAccueil();
}

// The field of the home page: on a computer its details unfold under it; on a phone it opens the
// whole form.
function lierAjoutAccueil() {
  const zone = page.querySelector('.ajout');
  const etat = brouillon ?? etatVide();
  brouillon = null;
  lierFormulaire(zone, etat);
  majDetails();
  const titre = zone.querySelector('#titre');
  if (etat.titre) {
    titre.value = etat.titre;
    zone.classList.add('ouvert');
  }
  titre.addEventListener('focus', () => {
    if (telephone.matches) {
      titre.blur();
      ouvrirFormulaire(null, { titre: titre.value });
      return;
    }
    zone.classList.add('ouvert');
  });
  // Folded again once left empty.
  zone.addEventListener('focusout', () => setTimeout(() => {
    if (!zone.contains(document.activeElement) && !formulaire?.etat.titre && formulaire?.zone === zone) zone.classList.remove('ouvert');
  }, 150));
}

// The counters lead to their section, or to the tasks without date.
actions.aller = async ({ valeur }) => {
  if (valeur !== 'sans_date') return page.querySelector(`#ancre-${valeur}`)?.scrollIntoView({ behavior: 'smooth' });
  await enregistrerPreferences({ liste: { ...preferences.liste, etat: 'afaire', vue: 'sans', cat: '' } });
  location.hash = '#/taches';
};
actions['accueil-pour'] = async ({ valeur }) => {
  await enregistrerPreferences({ accueil_pour: valeur });
  await rafraichir();
};
actions.caser = async ({ id, version }) => {
  await api('PATCH', `api/taches/${id}`, { quand: 'date', echeance: jour, version: Number(version) });
  annoncer('Prévue pour aujourd’hui.');
  await rafraichir();
};
actions['passer-tri'] = async () => {
  await api('POST', 'api/tri');
  annoncer('Le tri reviendra la semaine prochaine.');
  await rafraichir();
};
actions['filtrer-categorie'] = async ({ cle: c }) => {
  await enregistrerPreferences({ liste: { ...preferences.liste, cat: c, etat: 'afaire', vue: 'toutes' } });
  location.hash = '#/taches';
};
actions['voir-faites'] = async () => {
  await enregistrerPreferences({ liste: { ...preferences.liste, etat: 'faites', vue: 'toutes', cat: '' } });
  location.hash = '#/taches';
};

// ---------- all the tasks ----------

const TRIS = [['echeance', 'échéance'], ['categorie', 'catégorie'], ['personne', 'personne'], ['ajout', 'date d’ajout']];
const VUES = [['toutes', 'Toutes'], ['datees', 'Datées'], ['souples', 'Sem. / mois'], ['sans', 'Sans date']];
let recherche = '';

// Typing a search filters what is already loaded, without asking the server again.
let listeChargee = null;
async function pageTaches(recharger = true) {
  const p = { tri: 'echeance', pour: '', etat: 'afaire', cat: '', recurrentes: false, adresse: false, vue: 'toutes', ...preferences.liste };
  if (recharger || !listeChargee) {
    listeChargee = await Promise.all([api('GET', `api/taches${p.etat === 'afaire' ? '' : '?faites'}`), chargerCategories()]);
  }
  const [toutes, resume] = listeChargee;
  const aFaire = toutes.filter(t => !t.faite_le);
  const mot = cle(recherche);
  const mesCles = new Set(resume.miennes.map(c => c.cle));
  const autresCles = [...new Map(resume.autres.filter(c => !mesCles.has(c.cle)).map(c => [c.cle, c])).values()];
  const dansVue = (t, v) => (v === 'datees' ? t.quand === 'date' : v === 'souples' ? ['semaine', 'mois'].includes(t.quand) : v === 'sans' ? t.quand === 'aucune' : true);
  // « tous » was « for everyone only », gone with « Tout le monde ».
  const pour = p.pour === 'tous' ? '' : p.pour;
  const garde = toutes.filter(t =>
    (p.etat === 'toutes' || (p.etat === 'faites') === !!t.faite_le)
    && (!p.cat || (p.cat === 'aucune' ? !t.categorie : t.categorie?.cle === p.cat))
    && (!pour || t.pour.some(x => x.id === Number(pour)))
    && (!p.recurrentes || t.recurrence)
    && (!p.adresse || t.lieu)
    && (p.etat !== 'afaire' || dansVue(t, p.vue))
    && (!mot || cle(`${t.titre} ${t.note ?? ''} ${t.lieu?.nom ?? ''} ${t.lieu?.adresse ?? ''}`).includes(mot)));

  const groupes = grouper(garde, p);
  const parVue = Object.fromEntries(VUES.map(([v]) => [v, aFaire.filter(t => dansVue(t, v)).length]));

  afficher(h`
    <div class="page-taches">
      <div class="titre">
        <div><h1>Toutes les tâches</h1>
          <p>${aFaire.length} à faire · ${aFaire.filter(t => t.groupe === 'retard').length} en retard · ${aFaire.filter(t => t.quand === 'aucune').length} sans date</p></div>
        <button class="bouton" type="button" data-action="nouvelle-tache">+ Nouvelle tâche</button>
      </div>
      ${p.etat === 'afaire' ? h`<div class="vues" role="tablist">${VUES.map(([v, texte]) => h`
        <button type="button" role="tab" class="${p.vue === v ? 'on' : ''}" aria-selected="${String(p.vue === v)}" data-action="liste" data-cle="vue" data-valeur="${v}">${texte} <small>${parVue[v]}</small></button>`)}</div>` : ''}
      <div class="barre">
        <input id="recherche" class="cherche" type="search" placeholder="🔍 Chercher une tâche, un lieu…" value="${recherche}" aria-label="Chercher">
        <label class="select">Trier par <select data-change="liste-select" data-cle="tri">${TRIS.map(([v, t]) => h`<option value="${v}" ${p.tri === v ? 'selected' : ''}>${t}</option>`)}</select></label>
        <label class="select">Pour <select data-change="liste-select" data-cle="pour">
          <option value="">toutes les personnes</option>
          ${personnes.map(x => h`<option value="${x.id}" ${String(pour) === String(x.id) ? 'selected' : ''}>${x.nom}</option>`)}</select></label>
        <div class="etats">${[['afaire', 'À faire'], ['faites', 'Faites'], ['toutes', 'Toutes']].map(([v, t]) => h`
          <button type="button" class="${p.etat === v ? 'on' : ''}" data-action="liste" data-cle="etat" data-valeur="${v}" aria-pressed="${String(p.etat === v)}">${t}</button>`)}</div>
      </div>
      <div class="puces">
        <button type="button" class="puce ${p.cat ? '' : 'on'}" data-action="liste" data-cle="cat" data-valeur="">Toutes catégories</button>
        ${resume.miennes.map(c => h`<button type="button" class="puce t-${c.couleur} ${p.cat === c.cle ? 'on' : ''}" data-action="liste" data-cle="cat" data-valeur="${c.cle}">${c.emoji} ${c.nom}</button>`)}
        <button type="button" class="puce ${p.cat === 'aucune' ? 'on' : ''}" data-action="liste" data-cle="cat" data-valeur="aucune">📌 Sans catégorie</button>
        ${autresCles.length ? h`<span class="sep"></span><span class="lbl-a">Chez les autres</span>
          ${autresCles.map(c => h`<button type="button" class="puce ext t-${c.couleur} ${p.cat === c.cle ? 'on' : ''}" data-action="liste" data-cle="cat" data-valeur="${c.cle}">${c.emoji} ${c.nom}</button>`)}` : ''}
        <span class="sep"></span>
        <button type="button" class="puce ${p.recurrentes ? 'on' : ''}" data-action="liste-bascule" data-cle="recurrentes">↻ Récurrentes</button>
        <button type="button" class="puce ${p.adresse ? 'on' : ''}" data-action="liste-bascule" data-cle="adresse">📍 Avec adresse</button>
      </div>
      ${groupes.length ? groupes.map(([titre, ts, classe]) => h`
        <div class="groupe ${classe ?? ''}">${titre}<span class="filet"></span><span class="n">${ts.length}</span></div>
        <div class="liste colonnes">${ts.map(t => ligne(t, { colonnes: true }))}</div>`)
        : h`<p class="vide">${recherche || p.cat || pour || p.recurrentes || p.adresse ? 'Aucune tâche ne correspond.' : 'Rien à faire : profitez-en !'}</p>`}
    </div>`);
  const champ = page.querySelector('#recherche');
  champ.addEventListener('input', () => {
    recherche = champ.value;
    clearTimeout(champ.minuterie);
    champ.minuterie = setTimeout(async () => {
      await pageTaches(false);
      const nouveau = page.querySelector('#recherche');
      nouveau.focus();
      nouveau.setSelectionRange(nouveau.value.length, nouveau.value.length);
    }, 250);
  });
}

// The groups of the list, by the chosen sort: [title, tasks, class].
function grouper(taches, p) {
  const parEcheance = (a, b) => (a.echeance ?? '9').localeCompare(b.echeance ?? '9') || (a.heure ?? '99').localeCompare(b.heure ?? '99');
  const anciennes = (a, b) => a.revue_le.localeCompare(b.revue_le);
  const faites = taches.filter(t => t.faite_le).sort((a, b) => b.faite_le.localeCompare(a.faite_le));
  const reste = taches.filter(t => !t.faite_le);
  const avecFaites = groupes => [...groupes, ['Faites', faites, '']].filter(([, ts]) => ts.length);
  if (p.tri === 'ajout') return avecFaites([['Les plus récentes d’abord', reste.sort((a, b) => b.cree_le.localeCompare(a.cree_le)), '']]);
  if (p.tri === 'categorie' || p.tri === 'personne' || p.vue === 'sans') {
    // By person: the tasks for several people together, after the ones for one person.
    const parCle = p.tri === 'personne' ? t => (t.pour.length ? noms(t.pour) : 'Pour personne') : t => (t.categorie ? `${t.categorie.emoji} ${t.categorie.nom}` : '📌 Sans catégorie');
    const ordre = p.tri === 'personne' ? personnes.map(x => x.nom) : mesCategories.map(c => `${c.emoji} ${c.nom}`);
    const g = Object.entries(grouperPar(reste, parCle))
      .sort(([a], [b]) => ((ordre.indexOf(a) + 1) || 999) - ((ordre.indexOf(b) + 1) || 999) || a.localeCompare(b))
      .map(([titre, ts]) => [titre, ts.sort(p.vue === 'sans' ? anciennes : parEcheance), '']);
    return avecFaites(g);
  }
  const de = (...gs) => reste.filter(t => gs.includes(t.groupe));
  return avecFaites([
    ['En retard', de('retard').sort(parEcheance), 'r'],
    ['Cette semaine', de('aujourdhui', 'semaine').sort(parEcheance), ''],
    ['Plus tard', de('plus-tard').sort(parEcheance), ''],
    [h`Sans date <em>· les plus anciennes d’abord</em>`, de('sans-date', 'a-trier').sort(anciennes), 'o'],
  ]);
}

actions.liste = async ({ cle: c, valeur }) => {
  await enregistrerPreferences({ liste: { ...preferences.liste, [c]: valeur } });
  await rafraichir();
};
actions['liste-select'] = async ({ cle: c }, el) => actions.liste({ cle: c, valeur: el.value });
actions['liste-bascule'] = async ({ cle: c }) => {
  await enregistrerPreferences({ liste: { ...preferences.liste, [c]: !preferences.liste?.[c] } });
  await rafraichir();
};

// ---------- categories ----------

let edition = false;

async function pageCategories() {
  const r = await chargerCategories();
  const parPersonne = grouperPar(r.autres, c => c.proprietaire.id);
  afficher(h`
    <div class="page-categories ${edition ? 'edition' : ''}">
      <section>
        <div class="titre">
          <div><h1>Mes catégories</h1>
            <p>Elles ne sont qu’à vous : ajoutez, renommez, réordonnez ou supprimez sans rien changer chez les autres.</p></div>
          <button class="bouton second seulement-tel" type="button" data-action="edition">${edition ? 'Terminé' : 'Modifier'}</button>
        </div>
        ${edition ? h`<p class="aide seulement-tel">Glissez ⋮⋮ pour changer l’ordre. Touchez ✏️ pour renommer ou supprimer.</p>` : ''}
        <div class="mes-categories" id="mes-categories">
          ${r.miennes.map(c => h`
            <div class="ligne-cat t-${c.couleur}" data-id="${c.id}">
              <span class="poignee" title="Glisser pour changer l’ordre" aria-hidden="true">⋮⋮</span>
              <span class="e">${c.emoji}<b class="badge">${c.a_faire}</b></span>
              <span class="nom-cat"><b>${c.nom}</b>
                <small>${c.prochaine ? `${c.prochaine.titre}${c.prochaine.groupe === 'retard' ? ' · en retard' : c.prochaine.quand !== 'aucune' ? ` · ${echeanceTexte(c.prochaine)}` : ''}` : 'rien à faire'}</small></span>
              <span class="n ${c.en_retard ? 'r' : ''}">${c.a_faire}${c.en_retard ? ` · ${c.en_retard} en retard` : ''}</span>
              <span class="actions-cat">
                <button class="icone-bouton" type="button" data-action="modifier-categorie" data-id="${c.id}" aria-label="Modifier ${c.nom}">✏️</button>
                <button class="icone-bouton cache-tel" type="button" data-action="supprimer-categorie" data-id="${c.id}" aria-label="Supprimer ${c.nom}">🗑️</button>
              </span>
            </div>`)}
          <div class="ligne-cat t-aucune fixe">
            <span class="poignee vide" aria-hidden="true"></span>
            <span class="e">📌<b class="badge">${r.sans_categorie.a_faire}</b></span>
            <span class="nom-cat"><b>Sans catégorie</b><small>toujours là, ne se supprime pas</small></span>
            <span class="n">${r.sans_categorie.a_faire}</span><span class="actions-cat"></span>
          </div>
          <button class="ligne-cat nouvelle" type="button" data-action="nouvelle-categorie"><span class="e">＋</span><b>Nouvelle catégorie</b></button>
        </div>
      </section>
      <aside>
        <div class="carte">
          <h3>Chez les autres</h3>
          <p class="aide">Les catégories des autres qui rangent des tâches que vous voyez. Celles qui portent le même nom que les vôtres sont regroupées avec elles.</p>
          ${r.autres.length ? Object.values(parPersonne).map(cs => h`
            <div class="proprietaire">${avatar(cs[0].proprietaire)} ${cs[0].proprietaire.nom}</div>
            ${cs.map(c => h`
              <div class="autre-cat t-${c.couleur}">
                <span class="cat ext">${c.emoji} ${c.nom}</span>
                <small>${pluriel(c.a_faire, 'tâche')}${c.pour_moi === c.a_faire ? ' · pour moi' : c.pour_moi ? ` · dont ${c.pour_moi} pour moi` : ''}</small>
                ${c.comme ? h`<span class="comme">= votre ${r.miennes.find(m => m.id === c.comme)?.nom}</span>`
                  : h`<button class="bouton petit second" type="button" data-action="reprendre" data-id="${c.id}">＋ Reprendre</button>`}
              </div>`)}`)
            : h`<p class="vide-petit">Personne d’autre ne range encore de tâche que vous voyez.</p>`}
        </div>
      </aside>
    </div>`);
  lierGlisser(page.querySelector('#mes-categories'));
}

actions.edition = () => {
  edition = !edition;
  return rafraichir();
};

// Dragging ⋮⋮ (mouse or finger) moves a category; the new order is saved when dropped.
function lierGlisser(liste) {
  liste.addEventListener('pointerdown', e => {
    const poignee = e.target.closest('.poignee:not(.vide)');
    if (!poignee) return;
    const ligneCat = poignee.closest('.ligne-cat');
    e.preventDefault();
    ligneCat.classList.add('glisse');
    const bouger = ev => {
      const autres = [...liste.querySelectorAll('.ligne-cat[data-id]:not(.glisse)')];
      const apres = autres.find(x => {
        const r = x.getBoundingClientRect();
        return ev.clientY < r.top + r.height / 2 && (liste.offsetWidth > 500 || ev.clientX < r.right);
      });
      liste.insertBefore(ligneCat, apres ?? liste.querySelector('.ligne-cat.fixe'));
    };
    const lacher = async () => {
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      window.removeEventListener('pointercancel', lacher);
      ligneCat.classList.remove('glisse');
      const ids = [...liste.querySelectorAll('.ligne-cat[data-id]')].map(x => Number(x.dataset.id));
      try {
        await api('PUT', 'api/categories/ordre', { ids });
      } catch (err) {
        echec(err);
        await rafraichir();
      }
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    window.addEventListener('pointercancel', lacher);
  });
}

function formulaireCategorie(c = null) {
  const couleur = c?.couleur ?? teintes[mesCategories.length % teintes.length];
  const emoji = c?.emoji ?? '🎵';
  ouvrirFenetre(h`
    <form class="formulaire-cat" novalidate>
      <div class="form-haut"><button class="lien-bouton" type="button" data-action="fermer">Annuler</button>
        <b>${c ? h`${c.emoji} ${c.nom}` : 'Nouvelle catégorie'}</b><span></span></div>
      <div class="form-corps">
        <label class="lbl" for="cat-nom">Nom</label>
        <input id="cat-nom" class="input" value="${c?.nom ?? ''}" maxlength="40" required placeholder="Loisirs, Animaux…">
        <div class="lbl">Emoji</div>
        <div class="emojis">${EMOJIS.map(x => h`<button type="button" class="${x === emoji ? 'on' : ''}" data-action="choisir-emoji" data-valeur="${x}">${x}</button>`)}
          <input id="cat-emoji" class="input emoji-saisie" value="${emoji}" maxlength="16" aria-label="Autre emoji"></div>
        <div class="lbl">Couleur</div>
        <div class="teintes">${teintes.map(t => h`
          <label class="teinte t-${t}"><input type="radio" name="couleur" value="${t}" ${t === couleur ? 'checked' : ''}><span aria-label="${t}"></span></label>`)}</div>
        ${c ? h`<p class="aide">Elle n’appartient qu’à vous. Les autres voient son nom sur les tâches que vous y rangez.</p>` : ''}
        <p class="erreur" role="alert"></p>
        <div class="actions-fiche">
          ${c ? h`<button class="bouton danger" type="button" data-action="supprimer-categorie" data-id="${c.id}">Supprimer</button>` : ''}
          <button class="bouton" type="submit">${c ? 'Enregistrer' : 'Ajouter'}</button>
        </div>
      </div>
    </form>`, 'feuille');
  const form = fenetre.querySelector('form');
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const corps = {
      nom: form.querySelector('#cat-nom').value,
      emoji: form.querySelector('#cat-emoji').value.trim(),
      couleur: form.querySelector('[name=couleur]:checked')?.value,
    };
    try {
      if (c) await api('PATCH', `api/categories/${c.id}`, corps);
      else await api('POST', 'api/categories', corps);
      fenetre.close();
      await rafraichir();
    } catch (err) {
      if (!(err instanceof Deconnecte)) form.querySelector('.erreur').textContent = err.message;
    }
  });
  if (!c) form.querySelector('#cat-nom').focus();
}

actions['nouvelle-categorie'] = () => formulaireCategorie();
actions['modifier-categorie'] = ({ id }) => formulaireCategorie(mesCategories.find(c => c.id === Number(id)));
actions['choisir-emoji'] = ({ valeur }, el) => {
  fenetre.querySelector('#cat-emoji').value = valeur;
  for (const b of fenetre.querySelectorAll('.emojis button')) b.classList.toggle('on', b === el);
};
actions.reprendre = async ({ id }) => {
  const c = await api('POST', `api/categories/${id}/reprendre`);
  annoncer(`« ${c.nom} » fait maintenant partie de vos catégories.`);
  await rafraichir();
};

actions['supprimer-categorie'] = ({ id }) => {
  const c = mesCategories.find(x => x.id === Number(id));
  const autres = mesCategories.filter(x => x.id !== c.id);
  const usage = [c.a_faire && pluriel(c.a_faire, 'tâche à faire', 'tâches à faire'), c.faites && pluriel(c.faites, 'tâche faite', 'tâches faites')].filter(Boolean);
  ouvrirFenetre(h`
    <form class="formulaire-cat" novalidate>
      <div class="form-corps">
        <h2>Supprimer « ${c.nom} » ?</h2>
        ${usage.length ? h`
          <p>Vous y avez rangé <b>${usage.join(' et ')}</b>. Où les mettre ?</p>
          <label class="mode"><input type="radio" name="vers" value="" checked><span>📌 Dans « Sans catégorie » <small>choix par défaut</small></span></label>
          ${autres.length ? h`<label class="mode"><input type="radio" name="vers" value="autre"><span>Dans une autre de vos catégories :
            <select id="vers-autre">${autres.map(x => h`<option value="${x.id}">${x.emoji} ${x.nom}</option>`)}</select></span></label>` : ''}
          <p class="aide">Les tâches des autres ne bougent pas.</p>` : h`<p>Elle ne range aucune tâche.</p>`}
        <p class="erreur" role="alert"></p>
        <div class="actions-fiche">
          <button class="bouton second" type="button" data-action="fermer">Annuler</button>
          <button class="bouton danger plein" type="submit">Supprimer la catégorie</button>
        </div>
      </div>
    </form>`, 'feuille');
  const form = fenetre.querySelector('form');
  form.querySelector('#vers-autre')?.addEventListener('change', () => { form.querySelector('[name=vers][value=autre]').checked = true; });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const choisi = form.querySelector('[name=vers]:checked')?.value;
    const vers = choisi === 'autre' ? Number(form.querySelector('#vers-autre').value) : null;
    try {
      await api('DELETE', `api/categories/${c.id}`, { vers });
      fenetre.close();
      annoncer(`« ${c.nom} » est supprimée.`);
      await rafraichir();
    } catch (err) {
      if (!(err instanceof Deconnecte)) form.querySelector('.erreur').textContent = err.message;
    }
  });
};

// ---------- the weekly sorting ----------
// One question per task, answered in one touch; the list is fetched once and walked through.

let tri = null;

async function pageTri() {
  if (!tri) tri = { taches: await api('GET', 'api/tri'), rang: 0, choixJour: false };
  const t = tri.taches[tri.rang];
  if (!t) {
    tri = null;
    await api('POST', 'api/tri');
    annoncer('Tri terminé : à la semaine prochaine.');
    location.hash = '#/';
    return;
  }
  const suivantes = tri.taches.slice(tri.rang + 1, tri.rang + 3);
  const [, m, j] = partie(t.revue_le.slice(0, 10));
  afficher(h`
    <div class="page-tri">
      <div class="titre"><h1>Faire le tri <small>· ${tri.rang + 1} sur ${tri.taches.length}</small></h1>
        <button class="lien-bouton" type="button" data-action="arreter-tri">Passer le tri</button></div>
      <div class="carte question">
        <div class="surtitre">${t.groupe === 'a-trier' ? `Prévue ${echeanceTexte(t)}` : 'Toujours d’actualité ?'}</div>
        <h2>${t.titre}</h2>
        <p class="aide">${t.categorie ? `${t.categorie.emoji} ${t.categorie.nom}` : '📌 Sans catégorie'} · pour ${noms(t.pour)}<br>
          Notée${t.auteur ? ` par ${t.auteur.nom}` : ''} le ${quantieme(j)} ${d.NOMS_MOIS[m - 1]}, ${ageLong(t.age)}</p>
        <div class="reponses">
          <button class="bouton second" type="button" data-action="trier" data-valeur="semaine">Cette semaine</button>
          <button class="bouton second" type="button" data-action="trier" data-valeur="mois">Ce mois-ci</button>
          <button class="bouton second" type="button" data-action="trier" data-valeur="jour">📅 Choisir un jour</button>
          <button class="bouton second" type="button" data-action="trier" data-valeur="garder">Garder sans date</button>
          <button class="bouton" type="button" data-action="trier" data-valeur="fait">✓ Déjà fait</button>
          <button class="bouton danger" type="button" data-action="trier" data-valeur="supprimer">Supprimer</button>
        </div>
        ${tri.choixJour ? h`<label class="choix-jour">Le <input type="date" id="jour-tri" min="${jour}" value="${d.ajouterJours(jour, 1)}">
          <button class="bouton petit" type="button" data-action="trier" data-valeur="jour-choisi">Valider</button></label>` : ''}
      </div>
      ${suivantes.length ? h`<p class="ensuite"><b>Ensuite</b> ${suivantes[0].titre}${suivantes[1] ? h`<br><b>Puis</b> ${suivantes[1].titre}` : ''}</p>` : ''}
    </div>`);
}

actions.trier = async ({ valeur }) => {
  const t = tri.taches[tri.rang];
  const v = { version: t.version };
  if (valeur === 'jour') {
    tri.choixJour = true;
    return rafraichir();
  }
  try {
    if (valeur === 'semaine' || valeur === 'mois') await api('PATCH', `api/taches/${t.id}`, { quand: valeur, ...v });
    if (valeur === 'jour-choisi') await api('PATCH', `api/taches/${t.id}`, { quand: 'date', echeance: page.querySelector('#jour-tri').value, ...v });
    if (valeur === 'garder') await api('POST', `api/taches/${t.id}/garder`, v);
    if (valeur === 'fait') await api('POST', `api/taches/${t.id}/fait`, v);
    if (valeur === 'supprimer') {
      if (!confirm(`Supprimer « ${t.titre} » ?`)) return;
      await api('DELETE', `api/taches/${t.id}`, v);
    }
  } catch (e) {
    // Changed or deleted by someone else meanwhile: theirs stands, on to the next one.
    if (e.statut !== 404 && e.statut !== 409) throw e;
    annoncer(e.message);
  }
  tri.rang += 1;
  tri.choixJour = false;
  await rafraichir();
};
actions['arreter-tri'] = async () => {
  tri = null;
  await api('POST', 'api/tri');
  annoncer('Le tri reviendra la semaine prochaine.');
  location.hash = '#/';
};
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/tri')) tri = null;
  if (fenetre.open) fenetre.close();
  route();
});

// ---------- profiles and family (alone only: in the portal, the portal does it) ----------

async function pageConnexion() {
  const gens = personnes.filter(p => p.connexion);
  afficher(h`
    <div class="connexion">
      <div class="logo-grand" aria-hidden="true">✅</div>
      <h1>Nos tâches</h1>
      ${gens.length ? h`<p>Qui êtes-vous ?</p>
        <div class="profils">${gens.map(p => h`<button type="button" class="profil-choix" data-action="choisir-profil" data-id="${p.id}">${avatar(p, 'grand')}<span>${p.nom}</span></button>`)}</div>`
        : h`<p>Commencez par ajouter les membres de la famille.</p>`}
      ${formulaireMembre()}
    </div>`);
  lierFormulaireMembre(page.querySelector('form.membre'));
}

function formulaireMembre(p = null) {
  return h`
    <form class="carte membre" data-id="${p?.id ?? ''}" novalidate>
      <h3>${p ? `Modifier ${p.nom}` : 'Ajouter un membre'}</h3>
      <input name="nom" class="input" placeholder="Prénom" value="${p?.nom ?? ''}" maxlength="60" required aria-label="Prénom">
      <div class="couleurs">${COULEURS.map((c, i) => h`
        <label class="couleur" style="--c:${c}"><input type="radio" name="couleur" value="${c}" ${(p ? p.couleur === c : i === personnes.length % COULEURS.length) ? 'checked' : ''}><span></span></label>`)}</div>
      <label class="ligne-champ"><input type="checkbox" name="connexion" ${!p || p.connexion ? 'checked' : ''}> Peut se connecter</label>
      <p class="erreur" role="alert"></p>
      <button class="bouton" type="submit">${p ? 'Enregistrer' : 'Ajouter'}</button>
    </form>`;
}

function lierFormulaireMembre(form) {
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const corps = {
      nom: form.nom.value,
      couleur: form.querySelector('[name=couleur]:checked')?.value,
      connexion: form.connexion.checked,
    };
    try {
      if (form.dataset.id) await api('PATCH', `api/personnes/${form.dataset.id}`, corps);
      else await api('POST', 'api/personnes', corps);
      if (fenetre.open) fenetre.close();
      await rafraichir();
    } catch (err) {
      if (!(err instanceof Deconnecte)) form.querySelector('.erreur').textContent = err.message;
    }
  });
}

actions['choisir-profil'] = async ({ id }) => {
  await api('POST', 'api/session', { id: Number(id) });
  location.hash = '#/';
  await route();
};

async function pageFamille() {
  afficher(h`
    <div class="page-famille">
      <div class="titre"><h1>La famille</h1>
        <button class="bouton second" type="button" data-action="changer-profil">Changer de profil</button></div>
      <div class="liste">${personnes.map(p => h`
        <div class="t">${avatar(p)}<span class="tc"><span class="tt">${p.nom}</span>
          <span class="tm">${p.connexion ? 'Peut se connecter' : 'Ne se connecte pas'}</span></span>
          <button class="icone-bouton" type="button" data-action="modifier-membre" data-id="${p.id}" aria-label="Modifier ${p.nom}">✏️</button>
          ${p.id === moi.id ? '' : h`<button class="icone-bouton" type="button" data-action="retirer-membre" data-id="${p.id}" aria-label="Retirer ${p.nom}">🗑️</button>`}
        </div>`)}</div>
      ${formulaireMembre()}
    </div>`);
  lierFormulaireMembre(page.querySelector('form.membre'));
}

actions['changer-profil'] = async () => {
  await api('DELETE', 'api/session');
  location.hash = '#/';
  await route();
};
actions['modifier-membre'] = ({ id }) => {
  ouvrirFenetre(formulaireMembre(personnes.find(p => p.id === Number(id))), 'feuille');
  lierFormulaireMembre(fenetre.querySelector('form.membre'));
};
actions['retirer-membre'] = async ({ id }) => {
  const p = personnes.find(x => x.id === Number(id));
  if (!confirm(`Retirer ${p.nom} de la famille ? Ses tâches et son historique restent ; ceux qui les voient pourront les confier à quelqu’un d’autre.`)) return;
  await api('DELETE', `api/personnes/${p.id}`);
  await rafraichir();
};

route();
