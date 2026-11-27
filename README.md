# Nos tâches

Les tâches de la maison, partagées en famille : ce qui presse, ce qui peut attendre, qui s'en occupe. Le site est servi par le portail de la famille (`/taches/`) sur le PC de la maison ; il tourne aussi seul pour le développement.

- **Accueil** : ce qui presse (en retard, aujourd'hui, cette semaine), l'encart « À caser » (trois tâches sans date, les plus anciennes d'abord, celles pour moi en premier) et ce qui vient d'être fait. Filtre « Toutes / Pour moi », retenu pour chaque profil.
- **Ajouter** : tous les détails sont proposés dès l'ajout (Quand, Catégorie, Pour qui, Visible aussi par, Où, Se répète, Note) ; seul le titre est obligatoire. Le titre pré-remplit ce qu'il reconnaît : `demain`, `mercredi`, `25/11`, `15 décembre`, `16h30`, `cette semaine`, `ce mois-ci`, `chaque lundi`, `tous les 3 jours`, `#catégorie`, `@prénom` (plusieurs possibles), et des mots comme « dentiste » (→ Santé).
- **Qui voit quoi** : une tâche est pour une ou plusieurs personnes de la famille, moi par défaut, ou pour personne. Celui qui se retire d'une tâche y reste en « Visible aussi par », sauf s'il le décoche. Seuls la voient celui qui l'a notée, les personnes pour qui elle est et celles choisies dans « Visible aussi par ». Exemple : A donne une tâche à B, A et B la voient ; B en donne une à A et B et la rend visible à C, les trois la voient. Seuls les membres de la famille peuvent donner ou recevoir une tâche ; « Tout le monde » n'existe plus. Les lieux proposés, « Fait récemment » et les compteurs ne tiennent compte que des tâches que l'on voit.
- **Quand** : *Sans date* par défaut, un jour précis (heure facultative), ou une échéance souple : *Cette semaine*, *Ce mois-ci*. Une tâche sans date, ou dont l'échéance souple est passée, n'est jamais « en retard » : au-delà de 30 jours elle devient « à revoir », en doré.
- **Faire le tri** : proposé le dimanche, ou dès qu'une tâche traîne depuis un mois. Une question par tâche : cette semaine, ce mois-ci, choisir un jour, garder sans date (son âge repart de zéro), déjà fait, supprimer. On peut le passer : il revient la semaine suivante.
- **Cocher** : d'un toucher, sans confirmation ; un bandeau « Annuler » reste quelques secondes. Qui l'a fait et quand restent dans l'historique.
- **Récurrences** : chaque jour, semaine (jours au choix), mois (tel jour ou le dernier), année, toutes les N. *À date fixe* (la poubelle revient le lundi suivant, même sortie le mardi) ou *après la dernière fois* (le filtre revient 3 mois après le jour où on l'a changé). Une tâche récurrente en retard ne s'accumule pas.
- **Catégories** : chacun a les siennes (Maison, Papiers, Enfants, Travail, Santé, Courses au départ), dans son ordre. Les catégories des autres qui rangent des tâches que je vois apparaissent « Chez les autres », à reprendre d'un toucher ; celles qui portent le même nom que les miennes sont regroupées avec elles. Supprimer une catégorie ne perd rien : ses tâches vont dans une autre de mes catégories ou dans « Sans catégorie ».
- **Où** : un lieu (nom et adresse) n'est noté qu'une fois et proposé ensuite, les plus utilisés d'abord. La fiche ouvre l'itinéraire dans l'application de cartes du téléphone ; le site ne charge rien de l'extérieur.
- **À plusieurs** : la page se recharge quand on y revient ; si quelqu'un a modifié une tâche depuis qu'on l'a ouverte, l'enregistrement est refusé avec son nom, sans rien écraser.

## Lancer le site seul

Il faut Node.js 22.13 ou plus récent ; aucune dépendance à installer.

```sh
npm start            # écoute sur le port 3000 (PORT=8080 npm start pour changer)
npm test             # dates et récurrences, lecture du titre, règles des tâches, base, montage dans le portail
```

Seul, le site gère sa propre famille : on ajoute les membres depuis l'écran d'accueil, et le bouton du profil mène à la page Famille.

Les données sont dans le dossier `donnees` (base SQLite `taches.db`). La variable `DONNEES` permet de choisir un autre dossier. Les jours sont ceux de la maison (heure de Paris), quelle que soit l'horloge de la machine.

- **Sauvegarde automatique** : à chaque lancement, la base est copiée dans `donnees/sauvegardes/` (une par jour, les 14 dernières sont gardées), plus une copie avant chaque mise à jour de la base et avant chaque retrait d'un membre.
- **Sauvegarde à la main** : fermer d'abord le site, puis copier **tout** le dossier `donnees` (les derniers ajouts sont encore dans `taches.db-wal` tant que le site tourne).
- **Restaurer** : fermer le site, supprimer `taches.db`, `taches.db-wal` et `taches.db-shm`, puis copier la sauvegarde voulue à leur place sous le nom `taches.db`.
- **Mises à jour** : une nouvelle version adapte la base toute seule au lancement, sans rien perdre. Une ancienne version refuse de s'ouvrir sur des données passées par une version plus récente.
- **Version 2 de la base** (plusieurs personnes par tâche) : chaque tâche garde la personne pour qui elle était ; les anciennes tâches « Tout le monde » passent à Alexandra et Léandre (reconnus par leur prénom ; à celui des deux qui est dans la famille s'il n'y en a qu'un), ou, si aucun n'y est, à la personne qui les avait notées.

## Dans le portail de la famille

Le portail monte le site sous `/taches/`, comme Nos cadeaux : même contrat (voir la section « Dans le portail de la famille » du README de Nos cadeaux).

```js
import { creerSite, PUBLIC } from 'nos-taches';

const taches = creerSite({
  donnees: 'donnees/taches',                                // dossier de la base du site
  portail: { accueil: '../', famille: '../#/famille' },     // adresses du portail, vues depuis /taches/
  lireActif: nom => …,                                      // facultatif : lit un fichier de public/ ('app.js')
});
taches.synchroniserFamille(personnes); // au démarrage et après chaque changement de la famille
taches.traiter(req, res, '/api/accueil', idDuProfil); // chemin sous /taches, profil choisi dans le portail
```

- **La famille** : `synchroniserFamille` reçoit la liste complète des membres (`id`, `nom`, `couleur`, `naissance`, `connexion`) et garde leurs identifiants ; les champs inconnus sont ignorés ; une liste vide, un membre sans identifiant ou en double sont refusés, et rien n'est appliqué si une partie échoue. Un nouveau membre reçoit les catégories de départ. `listerPersonnes()` rend la famille connue du site (vide pour un site neuf).
- **Un membre qui part** (absent de la liste) n'est pas effacé : après une copie de la base, il est masqué, on ne peut plus lui donner de tâche, mais ses tâches et son historique restent (« fait par ») : ceux qui les voient peuvent les confier à quelqu'un d'autre. S'il revient dans la liste (sauvegarde du portail restaurée), il retrouve ses tâches, ses catégories, ses préférences et son historique.
- **Le profil** : le portail donne l'identifiant de la personne choisie ; seuls les profils « Peut se connecter » sont acceptés. Les créations, modifications et suppressions de membres et le choix du profil sont refusés ici (403).
- **L'adresse** : le portail redirige `/taches` vers `/taches/` ; les pages n'utilisent que des adresses relatives.
