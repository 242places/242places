# Photographies des lieux

[English](README.md)

`photos.json` associe chaque photo à des UUID stables explicites, avec légendes FR/EN, auteur, source et licence. Les éventuels `relatedPlaceIds` sont des rattachements examinés, jamais une correspondance sur le seul nom ni un héritage automatique. Une photo de ville n’illustre pas arbitrairement tous ses quartiers.

Le premier lot comprend trois photographies de villes déjà publiées et huit nouvelles **candidates**, pour Bacongo, Talangaï et Poto-Poto. La couverture photographique reste partielle. Les photos de personnes sans rapport avec le lieu, captures de téléphone et vues redondantes ont été écartées.

Un deuxième lot ajoute seize **candidates** Wikimedia Commons pour des communes, communautés urbaines, arrondissements, districts et quartiers sans photo : Djambala, Kinkala, Kintélé, Madingou, Ouesso, Owando, Île Mbamou, Loango, Loukoléla, Makoua, Mindouli, Mfilou, Ngoyo, Djéno, Marché Total et Stade municipal. Chaque photo est rattachée à une seule fiche, sans `relatedPlaceIds` : le district homonyme d’une ville n’hérite pas de sa photo avant revue. Deux images ont été écartées : une vue générale de Brazzaville proposée pour Makélékélé et une résidence privée à Oyo. Les gravures et photographies anciennes (Loango, Mindouli) sont légendées avec leur date.

## Validation

Le serveur normal affiche uniquement les entrées `reviewStatus: "approved"`. Pour examiner les candidates en local, définir `PLACE_PHOTO_REVIEW=1` **avant de démarrer le serveur**. Ne pas activer ce réglage en production. L’aperçu utilise les véritables photos candidates, sans badge de démonstration ni photographie générée présentée comme documentaire.

Vérifier source, rattachement géographique, légende, auteur et licence avant de passer les entrées acceptées à `approved` dans un commit relu. Retirer les photos rejetées du manifeste et du site. En l’absence de photo, afficher un visuel neutre compact, pas une photo d’un autre lieu.

## Stockage et diffusion

Le bucket Cloudflare R2 privé `242places-media` conserve les variantes optimisées sous les clés `candidates/<photo-id>/...` du manifeste. Cette modification n’active aucun accès public au bucket, domaine personnalisé ou déploiement en production. La publication des photos validées reste une étape distincte.

Pour la revue et la CI sans identifiants R2, cette branche sert les WebP versionnés depuis `/media/`. Les téléchargements originaux de recherche restent hors du dépôt. Le manifeste conserve URL source et SHA-256 pour la reproductibilité. Les variantes utilisent au maximum 384/768/1280px sans agrandissement ; les métadonnées sont retirées et aucun élément de la scène n’est modifié. La galerie plein écran conserve le cadrage intégral ; les vignettes peuvent être recadrées en CSS. Les photographies de villes existantes restent dans `/images/`.

La galerie affiche auteur, source et licence de chaque image. Les licences CC BY/CC BY-SA des photographies et de leurs variantes restent applicables, indépendamment de la licence MIT du code. Les images CC0 conservent également leur provenance.

## Photos proposées par les contributeurs

Le formulaire conserve les fichiers dans le navigateur jusqu’à l’envoi final. Une proposition de photos demande la fiche concernée et le consentement de la personne. Elle accepte jusqu’à trois photos fixes JPEG, PNG ou WebP, de 12 Mio maximum par fichier et 24 Mio au total. L’API enregistre la proposition et les originaux dans une seule opération PostgreSQL.

Appliquez la migration 014 avant de déployer l’API et le back-office. Le processus de traitement de l’API prépare les variantes WebP privées, sans agrandissement, puis efface les originaux. Le reçu reste utilisable pendant le traitement. En cas d’échec, les fichiers sont supprimés et le suivi ainsi que le dossier affichent le résultat. Après un redémarrage, le traitement peut reprendre une fois la réservation du travail expirée. Les originaux et les variantes de revue restent dans PostgreSQL.

Un retrait reste réversible tant que le dossier est en attente ou que des précisions sont demandées. Un refus définitif efface immédiatement les originaux et les variantes privées. Le script de maintenance `database/purge-contribution-photos.sql` traite encore les anciens dossiers refusés et les variantes retirées individuellement depuis au moins 30 jours.

Pour retirer une photo déjà publique, marquez-la dans « Modifier la fiche », puis soumettez la proposition à la revue. Une nouvelle édition publiée exclut les photos dont le retrait a été approuvé, uniquement pour les localités concernées. Le retour à une édition antérieure restaure leurs associations. Les fichiers WebP restent disponibles pour ces éditions et les autres fiches qui les utilisent. Le transfert automatique des nouvelles photos validées vers R2 reste à intégrer.
