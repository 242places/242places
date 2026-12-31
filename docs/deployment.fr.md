# Déployer le site, l’API et la documentation

[English](deployment.md) · [Accueil](../README.fr.md)

Le site public, la [documentation](https://242places.com/docs) et l’API partagent une origine publique. La passerelle Next.js sert le site à la racine ; les données utilisent `/v1/...` ; Fastify conserve `/docs` et `/openapi.json`. Le paquet npm reste le CLI autonome et le SDK optionnel, pas la distribution du serveur.

## Docker et Dokploy

Le `Dockerfile` à la racine compile le site Next.js et l’API Fastify combinés avec Node.js `24.18.0` et le fichier de verrouillage npm. Il exécute le superviseur existant sans privilèges root et expose le port `3000`. Fastify reste interne et le conteneur contrôle `/health/ready`.

Pour un test de disponibilité local, compilez et démarrez l’image à la racine du dépôt.

```sh
docker build --build-arg PUBLIC_SITE_URL=http://127.0.0.1:3000 -t 242places:local .
docker run --rm -p 127.0.0.1:3000:3000 242places:local
```

Pour la livraison continue, Dokploy utilise l’image GHCR sélectionnée par son empreinte dans le workflow. Réservez le mode Dockerfile avec le contexte racine aux compilations manuelles hors de ce circuit. Dirigez le trafic HTTPS vers le port `3000` du conteneur. Configurez `PUBLIC_SITE_URL=https://242places.com` comme argument de compilation et gardez la même valeur à l’exécution. L’image applique `API_RATE_LIMIT_MAX=600` par défaut. Les paramètres de base de données et d’authentification du personnel sont des variables d’environnement d’exécution. Pour utiliser les données publiées sous PostGIS et les outils du personnel, configurez les rôles et secrets nécessaires à l’exécution. Voir [l’accès du personnel](staff-access.fr.md). Conservez les contrôles CI et le circuit de livraison revu du dépôt lors de la configuration des déploiements automatiques.

### Livraison continue avec GitHub Actions

Le workflow CI publie une image dans GitHub Container Registry après la réussite du contrôle des branches, des vérifications Linux et Windows et de l’intégration PostgreSQL sur un push vers `dev` ou `main`. Un test de disponibilité précède la publication et l’image est identifiée par son digest immuable. Lorsque le déploiement est activé, GitHub configure l’application Dokploy correspondante avec ce digest, déclenche le déploiement et attend sa réussite. Un commit de branche plus récent rend les exécutions anciennes obsolètes.

| Environnement GitHub | Branche protégée | Origine de compilation et d’exécution | Interrupteur de déploiement du dépôt |
|---|---|---|---|
| `dev` | `dev` | `https://dev.242places.com` | `DOKPLOY_DEV_ENABLED` |
| `production` | `main` | `https://242places.com` | `DOKPLOY_PRODUCTION_ENABLED` |

Restreignez chaque environnement GitHub à sa branche. Configurez les variables d’environnement `DOKPLOY_URL` (adresse HTTPS autorisée de Dokploy), `DOKPLOY_APPLICATION_ID` et `DOKPLOY_ENVIRONMENT_ID`. Utilisez un secret `DOKPLOY_API_KEY` distinct par environnement avec les droits d’accès au service et à l’API. Gardez le port direct du panneau fermé et configurez un accès HTTPS authentifié. Le paquet du registre doit permettre au serveur Dokploy de récupérer l’image publiée. Le workflow utilise une image publique issue de ce dépôt public.

Les deux interrupteurs doivent rester à `false` pendant la configuration de HTTPS, de l’accès au registre et des identifiants de service. Passez l’interrupteur concerné à `true` après avoir vérifié ces conditions. Les identifiants de base de données et la configuration OAuth Google restent dans les variables d’exécution de chaque application Dokploy. Désactivez les déploiements sur push dans Dokploy afin que le workflow GitHub validé déclenche les déploiements. Gardez les applications de développement et de production distinctes et conservez le digest de l’image précédente pour un retour en arrière.

## Configuration Render

Utilisez la racine du dépôt comme dossier de compilation, un service web Node et Node.js `24.18.0` :

| Réglage | Valeur |
|---|---|
| Compilation | `npm ci --include=dev && npm run build:site` |
| Démarrage | `npm run start:site` |
| Sonde de disponibilité | `/health/ready` |
| `NODE_VERSION` | `24.18.0` |
| `NODE_ENV` | `production` |
| `PUBLIC_SITE_URL` | `https://242places.com` |
| `PORT` | Fourni par Render |
| `API_RATE_LIMIT_MAX` | `600` (voir [Limite de débit](#limite-de-débit)) |

L’origine de production est `https://242places.com`, et `www.242places.com` redirige vers elle. Faites pointer la racine vers Render avec un enregistrement `A` vers `216.24.57.1` et `www` avec un `CNAME` vers le sous-domaine `onrender.com` du service, puis supprimez tout enregistrement `AAAA`. Ajoutez le domaine dans Render et vérifiez-le une fois le DNS propagé. Gardez `PUBLIC_SITE_URL` identique à la compilation et au démarrage pour que les URL canoniques, les métadonnées Open Graph et le sitemap utilisent le domaine personnalisé.

Le référentiel est inclus dans Git : aucune base, disque, récupération à l’exécution ou variable secrète privée n’est nécessaire. Les dépendances de développement servent à compiler le cœur, l’API et le web. Le superviseur expose Next.js sur `0.0.0.0`, garde Fastify en boucle locale et transmet les signaux d’arrêt aux deux processus.

Le service de production suit `main` et se déploie automatiquement uniquement après le succès des contrôles CI. Les PR de tâche ciblent `dev` ; les livraisons revues vont de `dev` à `main`. Appliquer les commandes du site combiné est un changement distinct de configuration de livraison. Conservez les protections du dépôt. Un service web gratuit peut se mettre en veille ; la première requête peut prendre plus de temps.

Vérifiez un déploiement terminé à l’état `live`, les redirections de racine/langue, une vraie réponse `/v1/congo`, `/v1/dataset`, les deux langues de documentation, `/health/ready` et `npm run deployment:check -- https://two42places.onrender.com`. La création du service ou l’acceptation du déclenchement ne prouve pas sa disponibilité.

Ces réglages sont ceux de la production combinée. Voir [le guide du site](website.fr.md) pour le port interne, l’arrêt coordonné, l’origine du proxy à la compilation, le SEO et la limite de débit agrégée. La racine ouvre le frontend public ; `/docs` et `/v1` restent accessibles. Vérifiez également `/robots.txt`, `/sitemap.xml` et `/fr/opengraph-image` après déploiement.

## Limite de débit

Réglez `API_RATE_LIMIT_MAX=600` sur le service de production : 600 requêtes par minute, pour qu’un client à 10 requêtes par seconde ne soit pas limité. Sans cette variable, Fastify revient à la valeur de développement, 60, que la production renvoie encore tant que la variable n’est pas appliquée.

- **Portée : agrégée.** Fastify ne voit que la passerelle en boucle locale : tous les visiteurs et clients de l’API partagent les mêmes 600 requêtes par minute. Un client qui en envoie davantage bloque encore les autres jusqu’à la fin de la fenêtre. Une limite par client demande une adresse transmise et vérifiée par la passerelle ; elle n’est pas encore activée ([#85](https://github.com/242places/242places/issues/85)).
- **Justification : un test de charge local.** `npm run build:site && npm run test:load` démarre le site compilé en boucle locale avec `API_RATE_LIMIT_MAX=600` et envoie 10 requêtes par seconde pendant 60 secondes sur des routes `/v1`. Il échoue à la moindre réponse `429`, à la moindre requête en échec, ou si la latence p95 atteint 300 ms. Ne lancez jamais de test de charge contre le service de production partagé.
- **Procédure de changement.** Un mainteneur ayant accès au service Render modifie `API_RATE_LIMIT_MAX` dans Environment, redéploie, puis lance `npm run deployment:check -- https://two42places.onrender.com`. Le contrôle envoie une requête à `/v1/communes` et échoue si `X-RateLimit-Limit` est absent, vaut 60 ou est inférieur à 600. Pour monter la valeur, refaites un test de charge au nouveau budget et mettez cette section à jour.
- **Limites.** Le compteur est en mémoire et par processus : chaque instance Render ou redémarrage a son propre budget.

## Images GHCR privées

Gardez le paquet privé. Dans chaque environnement GitHub, définissez GHCR_READ_USER avec le nom d’un compte dédié ayant accès en lecture à ce seul paquet. Enregistrez un jeton classique limité à read:packages dans le secret GHCR_READ_TOKEN de l’environnement. Ne réutilisez jamais le jeton de publication. Dokploy conserve les identifiants pour les téléchargements ultérieurs.

Avant activation, vérifiez le téléchargement par empreinte sur une machine vierge. Le workflow teste le téléchargement et contrôle le compte et les droits du jeton avant de modifier Dokploy. En cas d’échec, gardez le déploiement désactivé, vérifiez les accès, renouvelez le jeton dans GitHub et Dokploy puis répétez le test. Ne journalisez jamais le jeton.
