# Accès du personnel

L'API peut authentifier un personnel autorisé pour le travail éditorial. L'accès du personnel est **optionnel** : sans variable dédiée, l'API publique reste identique et aucune route privée n'existe. Une fois configuré, ces routes restent hors du document OpenAPI public et de la référence Scalar.

Deux rôles existent. Un **reviewer** peut relire les enregistrements du référentiel ; un **publisher** peut relire et publier. Un membre peut porter les deux rôles. Les rôles sont relus en base à chaque requête : un changement ou une révocation s'applique à la requête suivante, sans attendre l'expiration de la session.

## Configuration

| Variable | Requise | Signification |
| --- | --- | --- |
| `STAFF_OIDC_CLIENT_ID` | oui | Identifiant du client OpenID Connect. |
| `STAFF_OIDC_CLIENT_SECRET` | oui | Secret du client. Jamais journalisé ni renvoyé. |
| `STAFF_PUBLIC_ORIGIN` | oui | Origine publique du site, par exemple `https://places.example`. Le callback est `<origine>/staff/auth/callback`. |
| `EDITORIAL_DATABASE_URL` | oui | URL PostgreSQL du schéma éditorial privé. |
| `STAFF_OIDC_ISSUER` | non | Émetteur du fournisseur. Par défaut `https://accounts.google.com`. Un émetteur `http://` de boucle locale est accepté pour les tests locaux. |
| `STAFF_SESSION_TTL_SECONDS` | non | Durée de session, de 5 minutes à 1 jour. Par défaut 8 heures. |
| `STAFF_OIDC_ALLOWED_DOMAIN` | non | Domaine Google Workspace épinglé via la revendication `hd` du jeton d’identité, par exemple `example.com`. À définir seulement si les comptes du personnel appartiennent à ce domaine Workspace. |

Une configuration partielle ou invalide ne fait jamais tomber l’API publique : le serveur journalise la variable à corriger (jamais sa valeur) et `/staff` répond `503` avec `Cache-Control: no-store`, pendant que `/v1` continue de servir. Sans aucune variable staff, aucune route staff n’existe (`404`). Les valeurs invalides sont refusées sans afficher le secret ni l’URL de base de données.

L’application web ne transmet `/staff/*` à l’API que si `STAFF_GATEWAY=1` est défini pour le processus Next.js (`API_INTERNAL_ORIGIN` cible l’API) ; par défaut le chemin ne fait pas partie de la passerelle publique. Le contrôle s’exécute par requête dans le proxy, donc aucun rebuild n’est nécessaire pour le basculer.

## Type de compte Google et `hd`

La liste d’e-mails autorisés est le contrôle principal. La revendication `hd` est un épinglage supplémentaire : Google ne la renseigne que pour les comptes Google Workspace ou d’organisation Cloud, et le domaine de la revendication `email` ne doit pas être utilisé à cette fin ([revendications OIDC Google](https://developers.google.com/identity/openid-connect/openid-connect)). Si les comptes du personnel appartiennent à un domaine Workspace, définissez `STAFF_OIDC_ALLOWED_DOMAIN` : la requête d’autorisation suggère alors `hd`, et le callback refuse un jeton dont le `hd` est absent ou différent. Pour des comptes Gmail grand public, laissez-la vide, car un compte grand public n’a pas de revendication `hd`.

Même avec `email_verified`, Google n’est autoritaire sur l’adresse que pour les comptes `@gmail.com`, ou pour les comptes Workspace portant `hd`. Pour un compte Google créé autour d’une adresse tierce sans `hd`, la propriété de cette adresse peut avoir changé depuis sa vérification : gardez l’allowlist stricte et préférez un domaine Workspace géré avec `STAFF_OIDC_ALLOWED_DOMAIN` quand les comptes du personnel en dépendent.

## Base de données

Exécutez `database/bootstrap.sql` puis `database/migrate.sql` sur la base éditoriale. Les migrations `002_staff_access.sql` et `003_staff_actions.sql` créent :

- `editorial.staff_member` : la liste d'autorisation (e-mail normalisé, rôles, sujet fournisseur épinglé, révocation) ;
- `editorial.staff_session` : les sessions serveur, qui ne stockent que le digest SHA-256 du cookie ;
- `editorial.staff_login_attempt` : les tentatives à usage unique (état et binding hachés, nonce, vérificateur PKCE, expiration) ;
- `editorial.staff_action` : l'audit en ajout seul des décisions de relecture et de publication.

Le login applicatif (`places_editor`) peut lire les membres, épingler un sujet, enregistrer tentatives et sessions, révoquer une session et ajouter des actions. Il ne peut ni ajouter ou modifier un membre, ni changer l'expiration d'une session, ni réécrire une tentative ou l'audit. Les membres sont gérés par un administrateur avec le rôle de migration. Le rôle lecteur public ne voit aucune de ces tables. Les sessions expirées ou révoquées sont conservées une semaine, puis supprimées par `editorial.purge_staff_sessions()`, une fonction definer que l'application peut exécuter mais qui ne supprime jamais une session vivante.

## Parcours de connexion

1. `GET /staff/auth/start` crée une tentative à usage unique (état, binding, nonce, vérificateur PKCE), n'en stocke que les digests, pose un cookie de binding HttpOnly sur `/staff/auth` et redirige vers le fournisseur avec `state`, `nonce` et un `code_challenge` S256.
2. Le fournisseur redirige vers `GET /staff/auth/callback?code=...&state=...`. Le callback consomme la tentative avec l'état et le cookie de binding (une relecture ou un autre navigateur échoue), échange le code avec le vérificateur PKCE et valide le jeton d'identité : signature des clés du fournisseur, émetteur, audience, nonce, expiration et e-mail vérifié.
3. L'e-mail doit correspondre à un membre actif de la liste. Le sujet du fournisseur est épinglé à la première connexion et ne peut jamais être remplacé ni partagé avec un autre membre.
4. Une session est ouverte, seul son digest est stocké, et un cookie de session HttpOnly est posé (`Secure` en HTTPS, `SameSite=Lax`, et en HTTPS le préfixe `__Host-` avec `Path=/` et sans `Domain`, pour qu'un sous-domaine voisin ne puisse pas poser un cookie du même nom). Le callback redirige vers l'origine publique.

`GET /staff/session` renvoie le membre courant, ses rôles, l'expiration et le jeton CSRF. `POST /staff/auth/sign-out` révoque la session et efface le cookie.

## Actions privées

`POST /staff/records/:resource/:id/:action` enregistre une décision `review` ou `publish` sur un enregistrement du référentiel. Le serveur vérifie l’action, la ressource et l’identifiant contre le référentiel, ainsi que le rôle courant : un reviewer ne peut pas publier. Le référentiel est l’édition éditoriale quand le déploiement la fournit, afin qu’un enregistrement retiré des sorties publiques reste relisible ; sinon c’est le catalogue public. Chaque mutation exige aussi :

- un en-tête `Origin` égal à `STAFF_PUBLIC_ORIGIN` ;
- l'en-tête `X-242Places-CSRF` égal au jeton CSRF de `GET /staff/session` ;
- un cookie de session vivant dont le membre n'est pas révoqué.

Toutes les réponses du personnel, succès ou erreur, utilisent `Cache-Control: no-store`. Les erreurs ne contiennent jamais de jeton, de vérificateur, de secret client ni d'URL de base de données.

## Installation locale

Utilisez le PostgreSQL jetable de `compose.yaml` et des valeurs fictives, jamais de vrais secrets :

```bash
docker compose up -d db
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/bootstrap.sql
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/migrate.sql
```

Exportez les variables avec votre propre client OIDC de test (un client Google accepte `http://localhost:3000/staff/auth/callback` comme redirection de boucle locale) :

```bash
export EDITORIAL_DATABASE_URL='postgres://georeference_test:local_test_only@127.0.0.1:55432/places_dev'
export STAFF_OIDC_CLIENT_ID='votre-client-id-de-test'
export STAFF_OIDC_CLIENT_SECRET='votre-secret-client-de-test'
export STAFF_PUBLIC_ORIGIN='http://localhost:3000'
npm run dev:api
```

Définissez `STAFF_GATEWAY=1` en lançant l’application web si vous voulez que le navigateur joigne `/staff/*` via le proxy du site :

```bash
STAFF_GATEWAY=1 npm run dev:web
```

Ajoutez un membre avec le rôle de migration, par exemple :

```sql
INSERT INTO editorial.staff_member (email, roles)
VALUES ('reviewer@example.test', ARRAY['reviewer']);
```

L'application web proxifie `/staff/*` vers l'API pour garder le navigateur sur une seule origine. Les tests automatisés utilisent des identités synthétiques et un faux fournisseur d'identité local : `apps/api/tests/staff-*.test.ts` ; le test d'intégration PostgreSQL s'exécute avec `DATABASE_URL`.

## Gérer les accès depuis le back-office

Appliquez la migration 010 et utilisez le rôle de migration pour créer le premier compte chargé des accès. Ajoutez le rôle de relecture si ce même compte doit aussi examiner les contributions.

```sql
INSERT INTO editorial.staff_member (email, roles)
VALUES ('admin@example.test', ARRAY['access-admin', 'reviewer']);
```

La page **Accès** permet d’autoriser les comptes de relecture et de publication, de modifier leur rôle et de révoquer leur accès. Les comptes chargés des accès se gèrent avec le rôle de migration. Une révocation met fin aux sessions actives. Un compte rétabli doit se reconnecter et conserve son identifiant déjà associé auprès du fournisseur. Les modifications sont consignées dans `editorial.staff_access_audit`.

Le fournisseur OpenID Connect vérifie l’adresse lors de la connexion. Pour Google, utilisez l’adresse vérifiée exacte du compte Google du membre.

## Archivage du catalogue

La migration 012 permet à un compte de publication d’archiver ou de rétablir une fiche administrative depuis Catalogue. La fiche et son UUID sont conservés. Une fiche avec des enfants actifs ne peut pas être archivée, et un enfant ne peut pas être rétabli tant que son parent est archivé. Les changements sont audités. Ils affectent la prochaine édition publiée et les éditions précédentes restent disponibles pour un retour arrière.
