# Idées pour le frontend KanopAI

Fichier d'idées, en vrac, tenu pour le jour où le packaging en frontend complet sera lancé. Rien ici n'est décidé ni planifié ; c'est la matière du futur brief. Le frontend reste une porte d'accès au contexte (VISION.md 11.3) : il ne porte aucune capacité que le noyau n'expose déjà par le MCP et le read layer.

## État au 15/10/2026, soir

Les idées ci-dessous ont été tranchées pendant la ronde 1 du design (`docs/FRONTEND-BRIEF.md`, `docs/DECISIONS.md` partie 10) et le chantier qui les rend possibles est proposé dans `docs/FOUNDATIONS-BRIEF.md`. Ce fichier reste le dépôt des idées non tranchées.

## Notées par Ronan, 2026-10-15, en lançant le chantier processus

- **La file de validation.** Le consultant voit, en un endroit, tout ce qui nécessite une validation humaine : les soumissions en attente de revue, les éléments en `hypothesis` qu'une preuve code n'a pas pu monter, les `contradiction` non arbitrées, les manques `gap` qui bloquent une chaîne, les propositions d'ontologie à instruire ou à décider. Triée par ce qui débloque le plus, comme le chapitre 4.5 de la vision le promet.
- **Lancer un atelier depuis le frontend.** Depuis la file, le consultant ouvre un atelier sur un ou plusieurs éléments. Le frontend présente l'élément à valider sous une forme cohérente avec l'atelier : un processus en BPMN avec ses preuves, une exigence avec ses colonnes et le code atteint, une contradiction avec les deux versions côte à côte et la ligne de code citée.
- **Valider ou donner du contexte en séance.** Pendant l'atelier, le consultant valide (ce qui devient une preuve `human`, la plus forte, avec son nom et la date) ou bien donne du contexte : une explication, une correction, un renvoi vers un document ou une personne. Ce contexte est sauvegardé dans un endroit lisible par les skills et les agents, pour que les modifications soient faites puis représentées à la revalidation.
- **Le cycle qui en découle.** Élément → file de validation → atelier → validation ou contexte → modification par un agent → revalidation. C'est la boucle du pilote (hypothèse, preuve code, contradiction, arbitrage), outillée pour un consultant qui n'écrit pas de JSON.

## Pistes techniques à ne pas trancher maintenant

- Le contexte d'atelier est probablement un graphe (ontologie `workshop` du catalogue, déjà prévue dans la vision) : une séance, ses participants, ses décisions et ses notes, reliées par `concerns` et `decides` aux éléments. Les agents le lisent par le MCP comme le reste.
- Le BPMN produit pour le chantier processus (export 2.0 et page HTML autonome avec panneau de preuves) est le premier composant de vue réutilisable ; le viewer bpmn-js est déjà le bon choix pour le frontend.
- Le read layer sert les vues à la demande (VISION 11.3) ; la file de validation est une vue calculée, pas un état stocké.
- Les droits de lecture par ancre, prévus mais non construits (VISION 5.4), deviennent nécessaires dès que le frontend est partagé.
