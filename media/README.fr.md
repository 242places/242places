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

La migration 018 ouvre le même circuit aux propositions d’établissements du back-office. Chaque envoi accepte jusqu’à trois images JPEG, PNG ou WebP de 12 Mio maximum chacune et 24 Mio au total. Vérifiez chaque photo et ses droits avant d’inscrire le WebP approuvé dans le manifeste avec l’UUID du lieu publié. La galerie affiche jusqu’à trois photos approuvées pour cet UUID. Le lieu n’hérite pas automatiquement des images de sa localité.

Pour retirer une photo déjà publique, marquez-la dans « Modifier la fiche », puis soumettez la proposition à la revue. Une nouvelle édition publiée exclut les photos dont le retrait a été approuvé, uniquement pour les localités concernées. Le retour à une édition antérieure restaure leurs associations. Les fichiers WebP restent disponibles pour ces éditions et les autres fiches qui les utilisent. Le retrait d’une association publique ne supprime pas l’objet privé.

## Transfert automatique vers R2 privé

Appliquez les migrations jusqu’à la 024 avant activation. Configurez les accès du back-office et les quatre paramètres serveur (`R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) avec des [identifiants S3 Cloudflare](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/) limités au bucket média privé. Sans ces quatre paramètres le transfert est désactivé. Si la configuration est partielle ou si les accès du back-office sont mal configurés, le serveur désactive les transferts et journalise une erreur. L’API publique reste disponible.

Au démarrage, l’API synchronise les WebP approuvés du manifeste du catalogue. L’approbation d’une contribution publique ou d’un brouillon interne, y compris un lieu, inscrit les variantes conservées dans la même transaction. La migration reprend les approbations antérieures documentées. Le traitement vérifie la file toutes les cinq secondes, réserve chaque variante pendant une minute et réessaie après un échec avec un délai croissant plafonné à 64 minutes. La clé `approved/<sha256-du-webp>.webp` et l’écriture conditionnelle évitent l’écrasement. Surveillez les lignes en attente (`uploaded_at IS NULL`), les tentatives et les clés dans `editorial.photo_transfer`. Un changement de bucket nécessite une reprise des transferts terminés.

La galerie publique reste alimentée par le manifeste vérifié. Le transfert ne publie aucune fiche.

Chaque variante est limitée à huit tentatives de transfert. Consultez failed_at et last_error. Après correction, remettez attempts à zéro, failed_at et last_error à NULL et available_at à now() uniquement sur les lignes concernées en échec. La synchronisation du manifeste s’arrête après huit passages en échec et reprend au redémarrage.
