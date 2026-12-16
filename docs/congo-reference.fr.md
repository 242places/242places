# Référentiel Congo : hiérarchie, couverture et provenance

[English](congo-reference.md) · [Générer les fichiers](generation.fr.md) · [Accueil](../README.fr.md)

## Périmètre et dates

Le référentiel intégré concerne exclusivement la **République du Congo, CG/COG**. Il contient des faits vérifiés sur des unités administratives réelles et des quartiers observés dans les sources, avec des IDs stables conservés. Ce n'est ni un exemple fictif, ni un répertoire mondial, ni un recensement exhaustif de chaque quartier/village en 2026.

Le catalogue combine plusieurs dates. Les tableaux électoraux publics et municipaux fournissent des noms de quartiers datés ; des lois ultérieures établissent les changements de rattachement ; un tableau national de 2025 corrobore les départements. Consultez le `README.txt` généré pour le résumé de couverture ; ajoutez `--audit` pour le détail `coverage.json` et `provenance.json`. Une date de publication logicielle ne devient pas la nouvelle date d'observation des lieux.

## Révision administrative actuelle `cg-reference-2026-11-14.2`

La révision `.2` ne modifie que les sources et les preuves : elle ajoute des sources officielles pour 3 districts et les 47 communautés urbaines, présentées dans les sources. Les entités, noms, parents, UUID et effectifs sont ceux de `cg-reference-2026-11-14.1`, décrite ci-dessous. `npm run data:update` conserve ce numéro de révision ; augmentez-le à la main pour chaque nouvelle révision limitée aux sources ou aux preuves.

La cascade reçue le 14 novembre 2026 provient d’un contact de l’administration publique, selon la confirmation du mainteneur. Elle enrichit le référentiel avec 4 353 entités, dont 782 quartiers et 3 285 villages. Les 398 UUID antérieurs sont tous conservés. Les noms canoniques existants conservent leurs accents ; les variantes et corrections reçues restent traçables dans les preuves.

Les 4 385 lignes sont toutes comptabilisées : 4 335 importées, 3 doublons identiques, 10 niveaux de collection portant le nom de leur commune, et 37 lignes non résolues (26 parents absents, 9 noms absents, 2 centres non typés). Les 35 collisions entre codes et noms distincts conservent des lieux séparés, avec des UUID différents. Dix-sept quartiers historiques absents ou non résolus dans la cascade restent disponibles. Le pays est conservé séparément.

Les libellés CU et CR sont transcrits comme communautés urbaines et rurales selon la source administrative fournie. Ses quartiers rattachés à une CR sont exposés via `ruralCommunityId`. Cela décrit les relations de cette source et ne constitue pas une certification juridique indépendante. Un niveau « Commune (Arrondissement) » n’entraîne pas la création automatique d’un arrondissement ; ses enfants restent rattachés à la commune.

La transcription géographique sans métadonnées personnelles se trouve dans [la source normalisée](../reference/sources/administrative-cascade.json). [L’audit](../reference/cascade-audit.json) conserve la décision par ligne. `npm run data:check` vérifie une reproduction exacte avec le registre persistant. `observedAt: null` distingue une date d’observation inconnue de `receivedAt`, la date de réception. Les conditions de réutilisation amont ne sont pas renseignées ; la licence MIT du code ne les remplace pas.

Pour une base SQL existante, ajoutez la colonne nullable `rural_community_id`, sa clé étrangère vers la table des communautés rurales et adaptez la contrainte « un seul parent » avant d’appliquer les nouvelles données. Les exports créent le schéma complet pour une nouvelle base et ne migrent pas silencieusement les tables existantes. Les anciens JSON sans ce champ restent lisibles.

La révision documentaire précédente ci-dessous reste l’historique des sources antérieures.

### Révision vérifiée `cg-reference-2026-11-12.2`

Cette révision contient **398 entités** : 1 pays, 15 départements, 16 communes, 23 arrondissements, 89 districts, 4 communautés urbaines et 250 quartiers nommés. Ce sont les effectifs du référentiel, **pas des totaux nationaux vérifiés** pour chaque type. Il conserve aussi 10 libellés juridictionnels non résolus et 29 observations historiques de quartiers codés restant sans nom après rapprochement avec 2024. Ces observations sont des lacunes, pas des entités nommées supplémentaires. Aucun inventaire exhaustif de villages nommés n'est annoncé.

## Sources

| Preuve | Date et source primaire exacte | Usage et limites |
|---|---|---|
| Tableaux électoraux publics | Arrêté 4981 du 30 juin 2022 ; publication le 14 juillet dans le [Journal officiel 28-2022](https://www.sgg.cg/JO/2022/congo-jo-2022-28.pdf), début de l'acte p.1000 imprimée/p.64 PDF | Observations de quartiers/villages nommés et en-têtes explicites de commune/arrondissement. Lire la colonne géographique, pas les lieux de vote d'une autre colonne. Les codes seuls ne prouvent pas un nom. |
| Tableaux municipaux de quartiers | Observations des mairies en janvier 2024, reproduites dans le [plan de réinstallation du programme de drainage de Brazzaville](https://www.finances.gouv.cg/sites/default/files/documents/DIFFUSION_MINEF_PLAN_D%E2%80%99ACTION_DE_REINSTALLATION.pdf), rapport daté du 19 juin 2024, tableaux 11–12, pp.37–40 imprimées | Noms/codes datés d'Ouenzé et Talangaï ; le mois d'observation municipale diffère de la publication. La légende incohérente du tableau 12 reste signalée ; section/source identifient Talangaï. Seules les cellules factuelles sont transcrites. |
| Réorganisation territoriale | Lois 24–34 du 8 octobre 2024, publication le 17 octobre dans le [Journal officiel 42-2024](https://www.sgg.cg/JO/2024/congo-jo-2024-42.pdf), pp.1304–1308 imprimées/pp.4–8 PDF | Nouveaux départements/district et changements de rattachement, dont Djoué-Léfini, Nkéni-Alima, Congo-Oubangui et rattachement de Kintélé au département de Brazzaville. |
| District et communautés urbaines | Lois 39–42 du 2 décembre 2024, publication le 19 décembre dans le [Journal officiel 51-2024](https://sgg.cg/JO/2024/congo-jo-2024-51.pdf), pp.1554–1557 imprimées/pp.16–19 PDF | Bouemba relève des Plateaux ; statut de communauté urbaine de Mpouya, Ngouha II et Ngombé. Ces actes n'énumèrent pas tous les quartiers intérieurs. |
| Registre national | Arrêté 1856 du 10 juillet 2025, publication le 17 juillet dans [l'extrait officiel SGG](https://www.sgg.cg/textes-officiels/arretes/2025/congo-arrete-2025-1856.pdf), annexe pp.929–931 imprimées/pp.2–4 PDF | Groupes départementaux et juridictions nommées. Les en-têtes mixtes et graphies différentes exigent un rapprochement juridique/municipal, sans correction silencieuse. |
| Rattachement de district | Loi 18-2011 du 17 mai 2011, publication le 26 mai au [Journal officiel 21-2011](https://www.sgg.cg/JO/2011/congo-jo-2011-21.pdf), p.589 imprimée/p.9 PDF | L'article premier rattache le district de Tchiamba-Nzassi au département de Pointe-Noire. |
| Nominations de district | Décret 2025-183 du 20 mai 2025 (sous-préfets), publication le 22 mai dans [l'extrait officiel SGG](https://www.sgg.cg/textes-officiels/decrets/2025/congo-decret-2025-183.pdf), pp.717–718 imprimées/pp.1–2 PDF ; arrêté 1415 du 6 juin 2025 (secrétaires généraux de district), publication le 19 juin dans [l'extrait officiel SGG](https://www.sgg.cg/textes-officiels/arretes/2025/congo-arrete-2025-1415.pdf), p.743 imprimée/p.1 PDF | Nominations listées par district sous des en-têtes de département. Elles confirment l'existence et la nature de district de Mouyondzi, Okoyo et Tchiamba-Nzassi, ce qui résout leurs libellés de l'arrêté 1856. Une nomination seule n'établit pas un parent que le texte n'énonce pas. |
| Nominations de communauté urbaine | Décret 2025-184 du 21 mai 2025 (administrateurs-maires de communauté urbaine), publication le 29 mai au [Journal officiel 22-2025](https://www.sgg.cg/JO/2025/congo-jo-2025-22.pdf), pp.669–670 imprimées/pp.5–6 PDF | Nomme les 47 communautés urbaines sous la forme « Communauté urbaine de … », ce qui confirme leur existence et leur nature. La liste n'énonce pas leur district parent. |

Dates de signature/loi et de publication sont distinctes. Elles ne prouvent pas automatiquement une date d'entrée en vigueur établie séparément. Les localisateurs et révisions d'octets disponibles restent attachés aux preuves.

## Sens administratif et bons parents

Le catalogue interne conserve les types administratifs. Les ressources publiques ont des collections/tables séparées et des relations nommées ; les listes montrent les noms des parents. Un nom d'affichage seul ne détermine pas le statut juridique. Les observations non classées restent des lacunes d'audit, pas des catégories publiques affirmées.

La [loi primaire 3-2003 du 17 janvier 2003](https://www.sgg.cg/textes-officiels/lois/2003/congo-loi-2003-03.pdf), pages 2–4, établit une hiérarchie variable :

- Articles 9 et 20 : un département regroupe des districts et parfois des communes ; un district peut contenir des communautés urbaines/rurales.
- Articles 13, 15 et 16 : une commune peut se subdiviser en arrondissements et quartiers ; l'arrondissement est une subdivision de commune contenant des quartiers.
- Article 27 : un quartier peut relever **d'une commune, d'un arrondissement ou d'une communauté urbaine**. L'arrondissement n'est pas un passage obligé partout.

Département et commune de Brazzaville ont des identités distinctes. La commune de Kintélé dépend du **département de Brazzaville**, pas automatiquement de sa commune. District et chef-lieu/communauté urbaine homonymes nécessitent aussi des identités distinctes. Le parent vient d'une preuve, pas du point géographique le plus proche.

## Résumé de couverture et audit facultatif

| Fichier | Signification |
|---|---|
| `README.txt` | Résumé humain des catégories sélectionnées, dates et limites connues. |
| `coverage.json` (`--audit`) | Effectifs du référentiel/de l'export, état de couverture géographique, dates, manques par commune, observations codées/non classées et conflits connus. |
| `provenance.json` (`--audit`) | Preuves des entités sélectionnées : URLs, dates, articles/pages et révisions sources disponibles. |
| `manifest.json` | Intégrité des fichiers, requête d'export, versions du jeu/générateur et rôles des métadonnées. |

Le catalogue déclare explicitement une couverture géographique **partielle**. `scope.complete` indique si l'export couvre le périmètre sélectionné de son instantané ; cela n'en fait pas un recensement exhaustif du territoire. Les ancêtres inclus pour l'intégrité sont du contexte et peuvent augmenter le nombre de lignes.

Un résultat vide signale l'absence d'observation, pas l'absence de quartiers dans une commune. Codes seuls, graphies non résolues, observations actuelles manquantes et géométries absentes restent des lacunes visibles. Un nom source n'est pas remplacé par un nom plus familier sans preuve ; les alias doivent être étayés. Les identités publiques sont des UUID attribués une fois et conservés dans `reference/identities.json`, qui préserve la correspondance avec les anciennes identités sources. Un changement de nom conserve son UUID. Ces UUID ne constituent pas de nouveaux codes administratifs officiels.

Couverture/provenance sont des métadonnées du manifeste, pas des entités à injecter en base. Conservez les fichiers d’audit demandés avec les exports partagés/téléchargés. Un export filtré ne prouve pas qu'une entité omise doit être supprimée d'une base applicative.

## Géométries et actualisation

Aucune coordonnée, frontière, nom de quartier ou relation ne sont inventés pour combler les manques. Les sources par défaut sont documentaires ; les options géométriques n'incluent que des géométries fournies et validées. Aucun rafraîchissement réseau automatique ne modifie les données intégrées entre deux exécutions.

Une mise à jour exige des preuves relues, le maintien des IDs et une nouvelle révision des données. Une nouvelle version logicielle ne rend pas actuelles les observations anciennes. Voir [les licences](data-sources.fr.md), [l'amorçage](seeding.fr.md) et [la contribution](../CONTRIBUTING.fr.md).

Pour toute nouvelle source portant la mention `Official`, vérifiez ses conditions de réutilisation puis inscrivez la décision, autorisée ou exclue, dans [le script de publication](../database/publish-edition.mjs). Si la décision manque, la publication et son test CI s’arrêtent en indiquant l’identifiant de la source. Les sources autorisées doivent aussi permettre la transcription des faits.
