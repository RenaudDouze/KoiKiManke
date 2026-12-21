# Conventions de code

Le détail de la philosophie de test et de la CI est dans `CLAUDE.md` ; ce fichier fixe les conventions du quotidien.

## À faire

- Commits au format conventionnel `type(portée): sujet`, à l'impératif, qui disent le pourquoi (hook : `git config core.hooksPath .githooks`). La version se déduit des commits : ne jamais l'écrire à la main.
- Ajouter un test à côté du fichier modifié ; couverture et mutation restent à 100 %.
- Garder la logique dans des fonctions pures, la coque (DOM, réseau, stockage) la plus fine possible.
- Un nouveau module s'ajoute aux `targets` de `stryker.config.mjs`.
- Le serveur est garant de la donnée (DATA-01…03 du guide) : le client n'anticipe ni ne recalcule rien ; après un envoi, il contrôle l'état reçu, prévient l'utilisateur et lui permet de renvoyer (tout message d'écriture a son attente dans `src/lib/expectation.ts`, suivie par `ListConnection` dans `src/lib/ws.ts` ; l'alerte « Renvoyer » vient de `src/components/unconfirmedAlerts.ts`).

## À éviter

- Baisser un seuil (couverture, mutation) ou ajouter un `Stryker disable` sans raison écrite.
- Une mise à jour optimiste : l'écran ne change que lorsque le serveur renvoie l'état.
- Importer à rebours des couches (voir `doc/architecture.md`) : `npm run lint` échoue.
- Référencer une action GitHub par un tag : toujours par SHA.
