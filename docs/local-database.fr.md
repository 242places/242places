# PostgreSQL et PostGIS en local

[English](local-database.md)

Depuis la racine du dépôt, définissez un mot de passe local avec `$env:POSTGRES_PASSWORD = '<mot-de-passe-local>'` dans PowerShell ou `export POSTGRES_PASSWORD='<mot-de-passe-local>'` dans Bash. Docker Compose utilise la même image Linux PostgreSQL 18 / PostGIS 3.6 figée par empreinte qu’en CI. Le port local est 55432, configurable via `POSTGRES_PORT`. Le volume Docker conserve les données entre deux démarrages.

```sh
docker compose up -d --wait db
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/bootstrap.sql
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/migrate.sql
docker compose exec -T db bash /workspace/database/test.sh
docker compose stop db
```

L’administrateur initialise un cluster de développement dédié. Le script active PostGIS et crée trois rôles collectifs sans mot de passe. Le compte local du conteneur administre le cluster. Accordez à chaque futur compte applicatif uniquement le rôle requis. Les migrations créent les tables sous `places_migrator`, propriétaire des schémas. Les droits par défaut accordent la lecture et l’écriture des nouvelles tables éditoriales à `places_editor`, et la lecture des nouvelles tables publiées à `places_reader`. Le lecteur ne peut pas accéder au schéma éditorial. Les tables d’accès du personnel de la migration 002 font exception : `places_editor` peut enregistrer des sessions et des tentatives de connexion et fixer le sujet du fournisseur, mais ne peut ni ajouter, ni modifier, ni supprimer un membre du personnel.

Ajoutez chaque migration SQL numérotée dans l’ordre dans `database/migrate.sql`. Gardez immuables les versions déjà appliquées. Un verrou transactionnel sérialise les migrations sur une base. La modification du schéma et son inscription au registre sont validées ensemble. Après une erreur, corrigez la migration en attente et relancez la commande.

Le test crée des bases jetables, vérifie la concurrence et les permissions, sauvegarde des données fictives avec `pg_dump -Fc` et les restaure avec `pg_restore --exit-on-error` dans une base créée depuis `template0`. Il vérifie les données et les droits restaurés avant nettoyage. Pour restaurer sur un nouveau cluster, créez d’abord les rôles collectifs et vérifiez la disponibilité de la même extension PostGIS. Après restauration, relancez le script bootstrap pour accorder les droits sur la base cible, puis relancez les migrations. Conservez sauvegardes et identifiants réels hors de Git.

La cible hébergée est Render Managed PostgreSQL. Lors du provisionnement, vérifiez la version d’extension proposée pour la version majeure choisie et les privilèges d’initialisation du compte Render. L’API utilise encore son catalogue embarqué. [Extensions Render](https://render.com/docs/postgresql-extensions)

## Importer le référentiel éditorial

Après l’initialisation et les migrations, renseignez `EDITORIAL_MIGRATION_DATABASE_URL` dans le shell ou le gestionnaire de secrets avec une connexion dont le compte a reçu le rôle `places_migrator`. Depuis la racine du dépôt, lancez `node database/seed-reference.mjs`. L’import utilise ce rôle, le référentiel Congo et le registre d’identités du dépôt. Il écrit dans le schéma `editorial` la hiérarchie administrative, les sources, les preuves, les observations non résolues et les identités réservées, en une seule transaction. Le schéma `published` et la source de lecture de l’API publique restent inchangés.

Relancez la commande pour vérifier l’édition. Elle renvoie `unchanged` et conserve les corrections éditoriales ultérieures. Tout changement de contenu d’une édition déjà importée est rejeté. Les UUID publics peuvent être partagés. Les opérations privées exigent une autorisation côté serveur et le suivi privé d’une contribution utilise un code distinct.

Une modification limitée aux sources ou aux preuves exige un nouveau `datasetVersion`. L’import enregistre ces preuves à côté de celles de la version précédente et préserve les unités existantes. Une révision qui renomme, déplace ou retire des unités existantes demande une réconciliation séparée avant publication.

Lancez `node --test database/reference.test.mjs` pour tester le moteur PostgreSQL embarqué. En CI, le même test utilise `DATABASE_URL` et une base jetable sur le serveur Compose.

## Points d’intérêt et observations géographiques

La migration 015 ajoute `hospital` et `post-office` aux catégories `market`, `clinic` et `restaurant`. Consignez chaque source dans `editorial.poi_evidence` par lieu, révision et fait attesté. La réutilisation reste suspendue par défaut (`withheld`). Une décision `approved` exige un crédit public. Conservez les notes privées séparément et ajoutez une révision à chaque changement de décision. Les preuves privées restent dans la base éditoriale.

Réservez un UUID dans `editorial.place_identity` avant de créer un point d’intérêt. Le lieu doit être rattaché à une unité administrative. L’adresse et la localisation peuvent rester inconnues. Un lieu approuvé doit avoir une catégorie principale et peut avoir des catégories secondaires. Utilisez la valeur courante de `primary_category_key` du lieu pour renseigner les catégories secondaires. PostgreSQL répercute les changements de catégorie principale et refuse un doublon entre cette catégorie et les catégories secondaires.

Conservez les preuves de localisation et de limite dans `editorial.geographic_observation`. Chaque observation concerne une unité administrative ou un point d’intérêt. Les points et polygones utilisent le SRID 4326. Pour remplacer une observation approuvée, marquez-la comme historique et insérez sa nouvelle révision active dans la même transaction. Le test d’intégration vérifie les contraintes, la conservation de l’historique et l’index spatial des points actifs.

Le service de contribution utilise un compte PostgreSQL dédié, membre uniquement de `places_intake`. Définissez son URL via `CONTRIBUTIONS_DATABASE_URL` et renseignez `CONTRIBUTIONS_RECEIPT_SECRET` avec 32 octets aléatoires encodés sur 64 caractères hexadécimaux. Conservez ces valeurs dans les variables d’environnement. La fonction reste désactivée sans ces deux valeurs. Les preuves restent dans le schéma éditorial et les reçus expirent au bout de 90 jours.

## Vérifier un pilote de lieux

Après initialisation du serveur de développement isolé, définissez `POI_PILOT_TEST_URL` avec l’URL de connexion administrateur locale sur 127.0.0.1. Lancez `node --test database/poi-pilot.test.mjs`. Le test crée puis supprime une base distincte. Il importe le référentiel administratif, fait valider un marché fictif, vérifie les positions retenues puis autorisées, corrige le nom et restaure l’édition précédente. Sans URL, le test est ignoré.

La migration 020 enregistre à l’approbation les adresses facultatives, les catégories secondaires et les positions WGS84 des lieux. Appliquez-la avant d’accepter ces données. Dans **Lieux**, modifiez une fiche approuvée pour proposer une révision complète. Le point précédent reste dans l’historique. Vérifiez à nouveau les preuves, avec des autorisations distinctes pour l’adresse et la position avant leur diffusion publique.

La saisie accepte les degrés décimaux ou un repère déplaçable. Ouvrir la carte charge les tuiles [OpenStreetMap](https://www.openstreetmap.org/copyright) et communique la zone consultée au fournisseur. Le cadrage initial sur Brazzaville ne sélectionne aucun point. La saisie manuelle fonctionne sans ouvrir la carte. Le formulaire accepte jusqu’à dix catégories secondaires distinctes.

La migration 017 importe les 478 [identifiants du tableau A de Google Places](https://developers.google.com/maps/documentation/places/web-service/place-types) avec des libellés locaux en français et en anglais. Les codes existants comme `clinic` et `post-office` sont conservés. Dans **Catégories de lieux**, les membres ayant le rôle `publisher` peuvent ajouter une catégorie bilingue. Elle est utilisable immédiatement en interne et devient disponible pour les contributions publiques à la publication d’une nouvelle édition.

La migration 023 applique directement au catalogue éditorial les localités créées ou modifiées avec le rôle de publication. Un autre membre de l’équipe doit approuver les propositions des relecteurs. Tout refus exige un motif. Seul un responsable de publication peut remplacer les corrections internes en attente après confirmation des révisions concernées. Les signalements publics restent séparés. L’édition publique reste inchangée. En attendant l’intégration des justificatifs au référentiel validé, la publication exclut les nouvelles localités et leurs lieux et conserve le nom de référence des localités renommées. Les autres écarts au référentiel bloquent toujours la publication.

La migration 026 empêche d’archiver une localité qui contient des lieux actifs. Son archivage libère son nom pour une localité du même type sous le même parent. Résolvez tout conflit de nom avant de la rétablir. Les remplacements et les approbations simultanés verrouillent le lieu avant la proposition.

La migration 016 applique une seule fois une proposition `new-poi` approuvée. Un brouillon interne peut utiliser `edit-poi` ou `withdraw-poi` avec `poiId` et `baseRevision`. Vérifiez séparément les sources et les crédits du nom, du parent et de la catégorie. La publication retient les faits autorisés qui correspondent à la révision validée. Gardez les sources incertaines en attente. Pour une position vérifiée, la preuve approuvée doit contenir dans `source_ref` l’UUID exact de l’observation active pour cette révision. Une entrée vérifiée prime sur le centre. Chaque nouvelle révision exige une nouvelle validation.

Appelez `poiGeoJson(edition)` du SDK compilé sur une édition publique téléchargée pour obtenir une collection GeoJSON hors ligne. Chaque point confirmé conserve l’identifiant d’édition, l’UUID parent, la catégorie, le rôle et les crédits. La longitude précède la latitude. L’édition complète conserve les lieux sans coordonnées.

## Publier une édition et revenir en arrière

Appliquez `database/migrate.sql` avant la première publication. Depuis une session de migration, indiquez l’édition active attendue.

```sh
node database/publish-edition.mjs publish EDITION EDITION_ACTIVE_ATTENDUE
node database/publish-edition.mjs rollback EDITION_PRECEDENTE EDITION_ACTIVE_ATTENDUE
```

Utilisez `none` comme édition attendue à la première publication. La commande vérifie le référentiel administratif approuvé et son empreinte, construit un sous-ensemble public avec tous ses parents, conserve son fichier JSON immuable et change le pointeur de façon atomique. Toute modification éditoriale attend une révision approuvée séparément. Les preuves privées et les géométries de tiers ne figurent pas dans le fichier.

Définissez `PUBLISHED_DATABASE_URL` sur le service combiné avec un compte PostgreSQL membre uniquement de `places_reader`. Le site utilise l’API interne. Vérifiez l’édition sur `/v1/dataset`, dans l’en-tête `X-242Places-Edition` et dans l’attribut `data-dataset-edition` de la page publique. Le fichier JSON immuable et son en-tête `X-Content-SHA256` sont accessibles à `/v1/editions/EDITION`. Sauvegardez et restaurez le schéma publié avec le schéma éditorial et le registre des migrations.

Le service combiné génère un jeton privé pour lire les éditions. Pour des déploiements séparés, définissez `PUBLISHED_EDITION_READS=1` sur le service web, dirigez `API_INTERNAL_ORIGIN` vers l’API des éditions via un réseau privé ou HTTPS, et renseignez le même jeton aléatoire de 32 octets en hexadécimal dans `PUBLISHED_EDITION_INTERNAL_TOKEN` sur les deux services. Le site revalide sa copie vérifiée par ETag auprès de la route authentifiée `/internal/edition`. La passerelle publique ne transmet pas cette route. La route publique `/v1/edition` applique le quota par IP habituel.
