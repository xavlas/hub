# JOURNAL-TERRAIN : ce qui a été adapté sur place

Ce fichier note, jusqu'à la version 1.0, chaque adaptation du hub KanopAI faite sur un projet : un réglage de reader, un
skill projet, une vue, un petit reader, une ontology proposée, un outil repris. Il sert à l'équipe produit : il dit ce
qui a marché sur un vrai code, et ce qui doit devenir commun à toutes les missions au lieu d'être refait à chacune. Il
va avec `KANOPAI-MANQUES.md` : ce que le hub n'a pas permis de faire va dans le fichier des manques, ce qu'on a réussi à
lui faire faire va ici. Le consultant rapporte les deux.

## Règle d'anonymisation (à relire avant chaque entrée)

Ce fichier est rapporté : **il s'écrit anonymisé dès la première entrée**, avec la règle du fichier des manques.

**Autorisé** : la technologie et sa version, la forme du cas, des ordres de grandeur, le nom des variables d'un reader et
la forme de leur valeur (« deux dossiers de pages hors du dossier par défaut »), un exemple écrit à la main avec des noms
neutres (Order, Customer).

**Interdit** : le nom du client, les noms de ses applications, de ses équipes et de ses personnes, ses termes métier
propres, les chemins réels de fichiers, tout extrait de code ou de document copié, tout identifiant réel d'un graphe, d'un
élément ou d'une clé. Les valeurs réelles restent dans les scripts et dans le projet, sur le poste.

## Comment remplir une entrée

Une entrée par adaptation, qu'elle ait marché ou qu'on l'ait abandonnée, écrite le jour même. Copier le modèle à la
suite de l'exemple, numéroter avec le préfixe `J-`. L'échelon est celui de l'échelle de `kanopai-read` (section 2) : 1 réglage d'un
reader, 2 petit reader ou delta, 3 pont, 4 outil du client ; une vue stockée relève de `kanopai-view`, une proposition
d'ontology de `kanopai-ontology`. Les mesures sont celles de `kanopai-read` (section 7), prises avant et après.

## Modèle

```markdown
### J-000 Titre court de l'adaptation

- **Date** : AAAA-MM-JJ
- **Besoin** : ce que le hub ne lisait pas, lisait mal ou ne savait pas répondre, dans les mots de la personne.
- **Échelon** : 1 | 2 | 3 | 4 | vue | ontologie
- **Ce qui a été fait** : la variable, le skill, la vue, le script, l'ontology : sa forme, jamais son contenu client.
- **Mesure avant / après** : ce qui n'est pas lu, les comptes du graph, les gaps par raison, les lots de la file.
- **Contrôle** : combien d'éléments ou de liens relus à la main dans le code, combien de faux.
- **Temps passé** : en heures
- **Pour revenir en arrière** : ce qu'il faut défaire, et comment.
- **Leçon pour le produit** : ce qui devrait devenir un réglage par défaut, un reader, une vue, une ontology du
  catalogue ou une phrase d'un skill. « Rien » si l'adaptation ne vaut que pour ce client.
- **Manque lié** : M-… si une entrée du fichier des manques dit la même chose, sinon « aucun ».
- **Relu et anonymisé** : non
```

## Exemple rempli (cas synthétique, noms neutres)

### J-001 Les pages sont dans deux dossiers que le reader ne regardait pas

- **Date** : 2026-12-02
- **Besoin** : un développeur veut partir d'un écran et arriver aux tables qu'il lit.
- **Échelon** : 1
- **Ce qui a été fait** : la variable `WEBAPP_DIRS` du reader `web-ui`, réglée sur deux dossiers de pages hors du dossier
  par défaut, puis le reader relancé.
- **Mesure avant / après** : environ 300 pages non lues avant, 12 après (un format de gabarit que le reader ne connaît
  pas) ; 290 `template` de plus dans le graph ; les gaps `unresolved_target` passent de 80 à 25.
- **Contrôle** : 20 liens page vers méthode relus dans le code, 0 faux.
- **Temps passé** : 0,5
- **Pour revenir en arrière** : retirer la variable de `config/kanopai.env` et relancer le reader.
- **Leçon pour le produit** : cette disposition de dossiers est celle du framework, pas celle du client : le reader
  devrait la reconnaître sans réglage.
- **Manque lié** : M-002 (catégorie `reader`)
- **Relu et anonymisé** : oui

## Entrées

(Ajouter les entrées du projet ici, sous cette ligne.)

## Bilan de fin de mission : ce qui reste chez le client, ce qui revient au produit

À remplir avant de quitter le site, ou à la fin d'un essai. Une ligne par chose ajoutée ou modifiée sur place. Ne pas
le refaire de mémoire : le relire sur le site.

| Quoi | Où le relire |
|---|---|
| Réglages des readers | les variables de reader posées dans `config/kanopai.env` : leur nom et la forme de leur valeur. Ne jamais copier ce fichier, il contient les clés |
| Skills projet | `.claude/skills` du projet, moins les skills du zip |
| Vues | `find_elements {graph_id: "views", type: "view"}` : celles soumises sur place |
| Petits readers, deltas, scripts de correction | le dossier de la mission |
| Ontologies | `find_elements {graph_id: "governance", type: "proposal"}` : chaque proposition approuvée est un fichier `app/catalog/<nom>/<version>.yaml` écrit sur place |
| Outil repris | le plan approuvé (`kanopai-read`, section 6) |

Classer chaque ligne :

- **Propre au client** : cela tient à son vocabulaire, à ses règles métier, à la disposition de son code, à ses gabarits
  de documents, ou corrige des éléments un par un. Cela reste sur place.
- **À remonter** : cela servirait tel quel à un autre client qui a la même technologie (un framework, un format, un
  dialecte, une façon de construire), ou décrit un type d'objet qui ne dépend pas du métier de ce client.

Pour une ligne à remonter, rapporter **la pièce elle-même**, pas seulement sa description, dans un dossier
`kanopai-retour/` à côté de ce journal :

| Nature | La pièce à rapporter |
|---|---|
| Réglage d'un reader | le nom de la variable, la forme de la valeur, et si elle devrait être la valeur par défaut |
| Vue | sa requête, si elle ne nomme que des types du catalogue ; sinon sa forme |
| Petit reader ou delta | la règle de lecture, écrite comme un test : une entrée synthétique, les éléments et les liens attendus. Le script reste chez le client |
| Ontology | le fichier `.yaml`, relu : un type ou un attribut qui porte un terme métier du client est renommé en nom neutre dans la copie rapportée, et la ligne le dit |
| Skill projet | rien du skill ; la phrase qui manquait au skill générique |
| Correction posée dans un graph | le nombre par nature, et la règle de reader qui la rendrait inutile (une entrée `reader` du fichier des manques) |

Chaque pièce passe la règle d'anonymisation du haut de ce fichier avant d'entrer dans `kanopai-retour/`.

| N° | Ce qui a été ajouté ou modifié | Nature | Propre au client ou à remonter | Pourquoi | Pièce rapportée | Entrées liées |
|---|---|---|---|---|---|---|
| 1 | | | | | | J-…, M-… |

- **Bilan relu et anonymisé** : non
