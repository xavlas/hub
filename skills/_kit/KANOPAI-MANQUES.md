# KANOPAI-MANQUES : ce que le hub n'a pas su faire

Ce fichier note, jusqu'à la version 1.0, chaque cas où le hub KanopAI n'a pas permis de faire ce qu'une personne
voulait faire. Il sert à l'équipe produit : chaque entrée doit être assez précise pour qu'on puisse construire ce qui
manque sans avoir vu ce projet. Un agent qui rencontre un manque écrit une entrée ici ; l'agent du consultant les relit,
les anonymise si besoin et les rassemble dans un seul fichier, qui est ce que le consultant rapporte.

## Règle d'anonymisation (à relire avant chaque entrée)

**Autorisé** : la technologie et sa version (« application web Java 8 sous Struts 1.3 », « base Sybase ASE 15 »), la
forme du cas (« un fichier de routes en YAML, une route par bloc »), des ordres de grandeur (« environ 400 fichiers »,
« 120 routes »), un exemple de remplacement écrit à la main avec des noms neutres (Order, Customer).

**Interdit** : le nom du client, les noms de ses applications, de ses équipes et de ses personnes, ses termes métier
propres, les chemins réels de fichiers, tout extrait de code ou de document copié, tout identifiant réel d'un graphe, d'un
élément ou d'une clé.

Test avant de marquer une entrée « relu et anonymisé : oui » : quelqu'un qui n'a jamais travaillé chez ce client
pourrait-il en deviner le nom, ou retrouver une de ses applications, en lisant l'entrée ? Si oui, réécrire.

## Comment remplir une entrée

Une entrée par manque, en français, avec les termes techniques en anglais (reader, graph, ontology, view, evidence,
gap, delta). Copier le modèle ci-dessous à la suite de l'exemple, numéroter avec le préfixe `M-` et le numéro suivant.
Ne pas fusionner deux manques dans une entrée : si la solution est la même mais les cas sont deux, deux entrées qui se
renvoient l'une à l'autre.

Catégories : `ontology` (un type, un attribut ou un lien manque), `reader` (une source n'est pas lue ou mal lue),
`view` (une question qu'aucune vue stockée ne pose), `kernel` (un calcul, un statut, une règle du hub), `screen` (un
écran manque ou ne dit pas ce qu'il faut), `skill` (une instruction fausse, absente ou ambiguë), `operation` (installer,
démarrer, sauvegarder, déplacer le hub).

Priorité : `P1` bloque le travail de l'équipe, `P2` oblige à un contournement coûteux, `P3` gêne ou fait perdre du
temps.

## Modèle

```markdown
### M-000 Titre court du manque

- **Catégorie** : ontology | reader | view | kernel | screen | skill | operation
- **Besoin** : ce que la personne voulait faire, dans ses mots, sans terme du client.
- **Cas observé** : la forme technique (langage, framework, format, version) et des ordres de grandeur.
- **Ce que le hub fait aujourd'hui** : l'outil ou l'écran utilisé, la réponse reçue, le statut ou la raison de gap affichés.
- **Ce qui manque** : la différence entre cette réponse et le besoin.
- **Proposition** : ce qu'on ajouterait (un reader, un attribut, une vue, une règle), et où.
- **Test d'acceptation** : un exemple synthétique en noms neutres (Order, Customer) : l'entrée, et la sortie attendue.
- **Contournement utilisé sur site** : ce qu'on a fait en attendant, et ce que ça a coûté.
- **Priorité** : P1 | P2 | P3
- **Auteur (rôle)** : jamais un nom (agent d'une équipe, consultant, architecte, développeur…)
- **Date** : AAAA-MM-JJ
- **Relu et anonymisé** : non
```

## Exemple rempli (cas synthétique, noms neutres)

### M-001 Les routes déclarées dans un fichier YAML ne sont pas lues

- **Catégorie** : reader
- **Besoin** : un développeur veut savoir quelle fonction répond à l'adresse `GET /orders/{id}` de l'application, et
  quelles tables cette fonction lit.
- **Cas observé** : application web Python 3.11 avec un framework de routage qui déclare ses routes dans deux fichiers
  YAML (environ 120 routes, une route par bloc `path` / `method` / `handler`). Environ 400 fichiers de code au total,
  lus par CodeGraph.
- **Ce que le hub fait aujourd'hui** : le `technical` graph contient les fonctions, mais aucun `entry_point` n'existe pour
  ces routes : le reader `web-ui` ne connaît ni ce framework ni ce format. `view:unread_material` affiche les deux
  fichiers YAML avec la raison `unsupported_format`, et `list_pending_decisions` les classe `reader_to_add`. La
  question « quelle fonction répond à cette adresse ? » n'a pas de réponse.
- **Ce qui manque** : un reader qui lit ce fichier de routes et produit un `entry_point` par route, avec un lien vers la
  fonction qui répond, comme le reader fait pour les servlets et les routes Spring.
- **Proposition** : ajouter un profil au reader `web-ui` (variable `ROUTE_FILES`, liste de globs, et le nom des clés
  `path`, `method`, `handler`), qui écrit `entry_point:<MÉTHODE>:<chemin>` et `code_implements` vers la fonction
  trouvée dans le `technical` graph, ou un `unresolved_reference` si le nom du handler n'y est pas.
- **Test d'acceptation** : un bloc de routes avec `path: /orders/{id}`, `method: GET` et `handler: orders.show` donne
  `entry_point:GET:/orders/{id}`, lié à la fonction `orders.show` du `technical` graph. Un bloc dont le handler est
  `orders.missing`, absent du graph, donne un `unresolved_reference` avec la raison `unresolved_target`, et aucun lien
  inventé.
- **Contournement utilisé sur site** : un delta écrit à la main par l'agent, route par route (environ une demi-journée
  pour 120 routes), à refaire à chaque changement du fichier.
- **Priorité** : P2
- **Auteur (rôle)** : agent d'une équipe de développement
- **Date** : 2026-10-23
- **Relu et anonymisé** : oui

## Entrées

(Ajouter les entrées du projet ici, sous cette ligne.)
