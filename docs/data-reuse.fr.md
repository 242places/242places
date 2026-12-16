# Réutilisation des données et attribution

[English](data-reuse.md) · [Sources et licences](data-sources.fr.md) · [Accueil](../README.fr.md)

Ce guide indique aux développeurs de cartes et d'applications sur quoi repose chaque partie du jeu de données, quels crédits doivent l'accompagner et quelles questions restent ouvertes. Il décrit l'édition `cg-reference-2026-11-14.1`. Il présente la compréhension des sources par le projet ; ce n'est pas un avis juridique.

Le logiciel et la documentation sont [sous licence MIT](../LICENSE). La licence MIT ne couvre pas les faits géographiques : chaque fait conserve les conditions de sa source.

## Inventaire des sources

L'édition cite huit sources. Un enregistrement peut citer plusieurs sources ; les chiffres ci-dessous comptent les enregistrements qui citent chaque source.

| Source | Ce qu'elle fournit | Enregistrements | Base des droits | Crédit à conserver |
|---|---|---|---|---|
| `cg-jo-2022-28` — Journal officiel n° 28 du 14 juillet 2022 | Départements, communes, arrondissements, districts, quartiers | 304 | Texte administratif officiel, exclu du droit d'auteur par la loi congolaise 24-82, article 14 | Secrétariat général du Gouvernement de la République du Congo |
| `arrete-1856-2025` — Arrêté 1856/2025 du ministère de l'Intérieur | Unités administratives et rattachements | 135 | Idem | Idem |
| `jo-2024-42` — Journal officiel du 8 octobre 2024 | Modifications territoriales | 46 | Idem | Idem |
| `jo-2024-51` — Journal officiel du 2 décembre 2024 | Modifications territoriales | 5 | Idem | Idem |
| `law-2003-03` — Loi 2003-03 | Base juridique de l'organisation administrative | 0 | Idem | Idem |
| `copyright-1982-24` — Loi 24-82 sur le droit d'auteur | Base juridique de la réutilisation des textes officiels | 0 | Idem | Idem |
| `cg-par-tsieme-2024-01` — Programme de drainage des eaux pluviales de Brazzaville, plan d'action de réinstallation | Noms et rattachements de quartiers observés par les mairies en janvier 2024 | 24 | `NOASSERTION` : seuls des libellés factuels sont repris ; ni texte, ni mise en page des tableaux, ni illustration ne sont reproduits | République du Congo — rapport de projet public, données municipales de janvier 2024 |
| `cg-administrative-cascade-2026-11-14` — Cascade administrative | Villages, communautés rurales et urbaines, quartiers, districts | 4 335 | `NOASSERTION` : fournie par le mainteneur le 14 novembre 2026, à partir d'un contact de l'administration publique ; aucune condition écrite de réutilisation n'est enregistrée | Contact de l'administration publique, confirmé par le mainteneur |

Chaque export généré liste ces sources avec leur URL, leurs conditions, leur crédit et leur révision dans `README.txt`. L'API renvoie les mêmes champs via `GET /v1/dataset`. Conservez cette liste, ou un lien vers elle, lorsque vous redistribuez les données.

### Questions ouvertes

- **Cascade administrative.** Aucune condition écrite de réutilisation n'est enregistrée. La cascade contient des enregistrements administratifs factuels. Selon la politique décrite plus bas, ses enregistrements seront retirés des sorties publiques. Si l'administration d'origine publie ou confirme des conditions, inscrivez-les dans l'entrée de la source et dans ce guide, et gardez ou rétablissez les enregistrements dans les sorties publiques.
- **Rapport du programme de drainage.** Le rapport n'indique aucune licence. Seuls les noms et rattachements factuels sont repris. Reproduire son texte, ses tableaux ou ses cartes demanderait une autorisation distincte.
- **Faits et base de données.** Un fait administratif isolé n'est en général pas protégé en tant que tel. L'extraction substantielle d'une liste compilée peut poser des questions distinctes de droit des bases de données dans certains pays. Un réutilisateur qui distribue l'ensemble du jeu de données hors de la République du Congo doit vérifier les règles qui s'appliquent à lui.

## Distribution par couche

L'édition `cg-reference-2026-11-14.1` contient encore les 4 353 enregistrements, y compris ceux dont toutes les sources sont `NOASSERTION`. La politique ci-dessous n'est pas encore appliquée : elle prend effet avec la version qui l'applique dans l'API, les exports et la CLI.

Le mainteneur a fixé cette politique dans #49 (30 novembre 2026). À partir de cette version, les sorties publiques ne contiendront que des enregistrements appuyés par des conditions ouvertes documentées. Un enregistrement dont toutes les sources sont `NOASSERTION` sera retiré :

- des réponses publiques de l'API ;
- des éditions téléchargeables ;
- des données livrées avec la CLI ;
- de toute sortie présentée comme ouverte ou réutilisable.

Les enregistrements retirés resteront dans l'historique éditorial et de relecture, avec leur provenance et leur statut. Ils ne reviendront dans la distribution publique qu'après confirmation de conditions de réutilisation documentées. Les utilisateurs recevront un sous-ensemble ouvert explicite ; ils n'auront pas à filtrer eux-mêmes les enregistrements.

Cette revue classe chaque couche de l'édition `cg-reference-2026-11-14.1` selon la source la plus solide derrière ses enregistrements, et montre ce que la politique gardera public ou retirera.

| Couche | Enregistrements | Resteront publics : texte officiel | Seront retirés : rapport de drainage + cascade | Seront retirés : cascade seule |
|---|---|---|---|---|
| Pays | 1 | 1 | 0 | 0 |
| Départements | 15 | 15 | 0 | 0 |
| Communes | 16 | 16 | 0 | 0 |
| Arrondissements | 23 | 23 | 0 | 0 |
| Districts | 92 | 89 | 0 | 3 |
| Communautés urbaines | 47 | 4 | 0 | 43 |
| Communautés rurales | 92 | 0 | 0 | 92 |
| Quartiers | 782 | 228 | 22 | 532 |
| Villages | 3 285 | 0 | 0 | 3 285 |

- **Resteront publics (376 enregistrements) :** tous les enregistrements appuyés par un texte officiel, distribués avec le crédit indiqué. Ils forment une arborescence fermée : le parent de chacun est aussi public, donc le sous-ensemble n'a pas d'orphelin.
- **Seront retirés (3 977 enregistrements) :** tous les villages, toutes les communautés rurales, 43 des 47 communautés urbaines et 554 des 782 quartiers. Les 22 quartiers de la colonne du rapport de drainage citent aussi la cascade ; aucun enregistrement ne repose sur le rapport seul. Les trois districts connus seulement par la cascade (Mouyondzi, Okoyo, Tchiamba-Nzassi) seront retirés avec leurs descendants.

### Projection publique du référentiel `cg-reference-2026-11-14.2`

La [décision par source dans la #49](https://github.com/242places/242places/issues/49) applique la politique de preuve de la #83 à quatre sources officielles supplémentaires. La [loi de 2011](https://www.sgg.cg/JO/2011/congo-jo-2011-21.pdf), le [décret 2025-183](https://www.sgg.cg/textes-officiels/decrets/2025/congo-decret-2025-183.pdf) et l’[arrêté 1415/2025](https://www.sgg.cg/textes-officiels/arretes/2025/congo-arrete-2025-1415.pdf) documentent les districts de Mouyondzi, d’Okoyo et de Tchiamba-Nzassi. Le [Journal officiel n° 22 de 2025](https://www.sgg.cg/JO/2025/congo-jo-2025-22.pdf) documente les 47 communautés urbaines par le décret 2025-184.

La projection du site et de l’API compte 422 fiches admissibles contre 376 dans la première revue, avec 3 districts et 43 communautés urbaines supplémentaires. Elle publie les faits géographiques avec le crédit de leur source. Les nominations officielles établissent le nom et le type d’une localité, ainsi que son rattachement lorsque le texte l’indique. Les fiches uniquement appuyées par des sources `NOASSERTION` restent dans le référentiel éditorial. Le paquet et la CLI hors ligne livrent toujours le référentiel embarqué.

## Contributions des habitants

Les propositions publiques (corrections, nouveaux lieux, observations) sont prévues. Ces règles s'appliqueront à leur ouverture.

**Ce que le contributeur accepte.** En envoyant une proposition, il confirme qu'elle vient de sa propre observation ou d'une source qu'il a le droit de partager. Les faits, observations et coordonnées originaux acceptés sont versés dans le domaine public sous [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/deed.fr). Cela ne couvre que ce que le contributeur a le droit d'envoyer. Les contenus tiers (photos, documents, cartes, captures d'écran, jeux de données importés) gardent leurs propres conditions et ne passent jamais automatiquement sous CC0. Les coordonnées ne doivent pas être copiées depuis une carte ou un service dont les conditions l'interdisent, comme les applications de cartographie commerciales.

**Ce qui peut être publié :**

- le fait accepté (nom, rattachement, catégorie, point) ;
- le lien vers la source, la date d'observation et les conditions de réutilisation, s'ils sont fournis ;
- un crédit public, seulement si le contributeur le demande.

**Ce qui reste privé :**

- les coordonnées personnelles (e-mail, téléphone) ;
- le code de suivi privé ;
- les preuves envoyées, comme les photos, reçus ou documents ;
- les notes des relecteurs qui mentionnent une personne.

Le formulaire public de correction géographique (#46) applique la même règle : il ne demande ni coordonnées personnelles ni documents privés.

## OpenStreetMap et l'ODbL

Cette édition ne contient aucune donnée OpenStreetMap. Des géométries OpenStreetMap sont prévues (#55, #56, #57). À leur arrivée, la [licence ODbL (Open Database License)](https://opendatacommons.org/licenses/odbl/1-0/) s'appliquera à elles, comme l'explique la [page des droits d'OpenStreetMap](https://www.openstreetmap.org/copyright/fr).

L'ODbL demande deux choses :

1. **L'attribution.** Créditer « © les contributeurs d'OpenStreetMap » avec un lien vers `https://www.openstreetmap.org/copyright`, et indiquer clairement que les données sont disponibles sous ODbL.
2. **Le partage à l'identique pour les bases de données.** Une base dérivée d'OpenStreetMap distribuée ou utilisée publiquement doit être proposée sous ODbL.

La [recommandation sur les bases collectives](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline) de la Fondation OpenStreetMap précise quand des données OpenStreetMap et d'autres données réunies dans une même base restent indépendantes, et forment une base collective plutôt qu'une base dérivée : "so long as the data used for a particular data type is either all OSM or all non-OSM within the same regional cut" (tant que les données d'un même type viennent toutes d'OpenStreetMap, ou toutes d'ailleurs, sur une même zone). Le projet suit cette règle :

- les géométries d'une couche et d'une zone viennent soit entièrement d'OpenStreetMap, soit entièrement d'autres sources ;
- les noms, rattachements et identifiants ne viennent jamais d'OpenStreetMap ;
- une réponse de l'API qui renvoie les deux garde chaque type de donnée d'une seule origine.

Compléter les noms du projet avec ceux d'OpenStreetMap, ou fusionner et dédoublonner les deux jeux de données, sort de cette recommandation et pourrait placer l'ensemble sous ODbL. Un tel changement demande sa propre revue des licences.

Comment le projet respectera ces obligations :

| Sortie | Obligation | Comment |
|---|---|---|
| Réponses de l'API | Attribution et partage à l'identique | Toute réponse contenant des géométries OpenStreetMap porte le crédit et un lien vers l'ODbL ; les mêmes géométries sont téléchargeables dans un fichier sous ODbL |
| Cartes affichées | Attribution | La carte affiche le crédit dans un coin visible, avec un lien vers la page des droits |
| Téléchargements | Attribution et partage à l'identique | Les couches OpenStreetMap sont livrées dans des fichiers séparés sous ODbL, avec le crédit, la date d'extraction et les versions des objets dans le manifeste |

### Exemples

Crédit sur une carte :

> © les contributeurs d'OpenStreetMap

Mention dans un téléchargement (`README.txt` d'un export GeoJSON) :

> Les limites et points des fichiers `osm-*.geojson` proviennent d'OpenStreetMap (extraction du 18 novembre 2026). © les contributeurs d'OpenStreetMap. Disponibles sous licence ODbL : https://opendatacommons.org/licenses/odbl/1-0/. Les autres fichiers conservent les conditions indiquées dans « Sources et conditions ».

Champ de réponse de l'API, comme forme cible des futurs points d'accès cartographiques :

```json
{
  "attribution": "© les contributeurs d'OpenStreetMap",
  "license": "ODbL-1.0",
  "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/"
}
```

Les équivalents anglais se trouvent dans le [guide anglais](data-reuse.md#examples).
