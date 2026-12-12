# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Priorité : Renaud et ses proches ; ensuite, toute personne qui arrive par un lien. L'application doit se comprendre sans explication de la part de Renaud.

Les membres d'un foyer qui remplissent la même liste de courses, à la maison comme en magasin, sur téléphone.

## Product Purpose

Une liste de courses partagée en temps réel, que toute la famille remplit en même temps.

## Positioning

Aucun compte : un code à 6 caractères, un lien ou un QR code suffit pour écrire dans la même liste, en direct.

## Operating Context

Ajout rapide à la maison, puis cochage en rayon, souvent d'une main, avec un réseau instable.

## Capabilities and Constraints

- Saisie libre avec quantité détectée (`2 kg pommes`, `yaourts x8`), catégories, glisser-déposer, suggestions tirées de l'historique, photo par article, import/export, annulation 5 s.
- PWA avec cache local et reconnexion. Cloudflare Workers, Durable Objects, R2 ; TypeScript sans framework.
- Qui a le code peut voir et modifier : l'interface le dit. Les photos ne sont pas chiffrées.

## Brand Commitments

- Nom : KoiKiManke.
- Fait partie d'une seule famille douzeEnsemble, reconnaissable d'un produit à l'autre.
- La référence est l'identité actuelle du site douzeensemble.fr (dépôt `Website`) : monogramme, orange de marque, police Bricolage Grotesque auto-hébergée. L'application s'aligne dessus au fil des chantiers ; son apparence actuelle n'est pas forcément conforme.
- Interface en français.

## Evidence on Hand

- Captures dans `Website/realisations/koikimanke/`, page de présentation sur douzeensemble.fr.
- Aucun témoignage, chiffre d'usage ou retour utilisateur disponible : ne pas en inventer.

## Product Principles

1. Ajouter et cocher doivent rester les gestes les plus rapides.
2. Partager sans compte ni installation.
3. Une erreur s'annule au lieu d'être confirmée à l'avance.
4. Dire clairement qui peut voir et modifier la liste.

## Accessibility & Inclusion

Cible : WCAG 2.2 AA. axe-core tourne dans les tests e2e.

Thème Auto / Clair / Sombre et réglages d'accessibilité (texte plus grand, contraste, animations réduites).
