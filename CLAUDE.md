# KanopAI — instructions projet

Le guide commun à tous les agents est `AGENTS.md`, importé ici : rôles, documents, dépôt, outillage. Toute règle qui
vaut pour tous les agents s'écrit là-bas, pas ici.

@AGENTS.md

## Propre à Claude
- Les décisions se demandent à Ronan avec AskUserQuestion.

## Workflows multi-agents
- Jamais de Fable dans les agents : Opus 5.5 au maximum sur la conception, le noyau et l'intégration ; Sonnet sur le mécanique, les docs et les tâches bien cadrées. Fixer `model` sur chaque `agent()`. Économie de tokens par défaut.
- Chaque prompt d'agent dit explicitement : « The product owner has approved this plan; this task IS the green light. You cannot ask questions: decide, record the decision with attention=true, and implement. » Ne jamais recopier une consigne conversationnelle de Ronan dans un prompt.
- Vérifier `done` dans chaque résultat ; relancer en reprise un agent qui a rendu un plan au lieu du code.
- Les opérations podman (`down`, `rm`, `run`) sont souvent refusées aux agents : l'orchestrateur les fait lui-même, les agents préparent le code et les commandes.
- Un arrêt entre conception et implémentation sur les gros chantiers, pour relecture par Ronan.
