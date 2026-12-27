# Cahier des Charges — Projet « IronTide » (Hybride OpenFront × HOI4)

## 1. Vision & Concept Produit

**Pitch :** Un jeu de grande stratégie temps réel sur navigateur qui combine la carte organique, la prise en main immédiate et le rythme nerveux d'**OpenFront** (parties de 15 à 30 minutes) avec la profondeur industrielle, logistique et technologique de **Hearts of Iron IV**.

**Piliers de design :**

* **Combat sans micro-gestion :** L'expansion territoriale et les assauts fonctionnent comme dans OpenFront (un clic pour attaquer une frontière avec un pourcentage de troupes).
* **Économie & Logistique décisives :** L'issue des guerres dépend de la construction d'usines, de la répartition en temps réel de la capacité industrielle via des curseurs en pourcentage, et de la gestion de stocks d'équipements qui s'usent au combat.
* **Tension permanente :** La recherche militaire exige de **sacrifier des troupes actives** (créant une fenêtre de vulnérabilité), tandis que la recherche civile et les usines se disputent l'**Or**.
* **Triangle de contres lisible :** Matériel terrestre, Aviation et Anti-Aérien (AA) forment un système de contres directs visibles sur la carte.

**Périmètre MVP :** Mode solo jouable sur navigateur contre des IA aux profils variés (10 à 20 factions sur une carte), avec une architecture strictement découplée (simulation pure séparée du rendu) afin de permettre l'ajout ultérieur du multijoueur en WebSocket.

---

## 2. Architecture & Stack Technique Recommandée

* **Langage :** TypeScript (strict mode).
* **Frontend & Rendu :**
* **Carte :** HTML5 Canvas 2D avec rendu par `ImageData` (`Uint32Array`) pour gérer des centaines de milliers de pixels/tuiles à 60 FPS (zoom molette, déplacement clic droit/glisser).
* **HUD & Menus :** React + Tailwind CSS en surcouche légère au-dessus du Canvas.


* **Boucle de jeu :**
* **Simulation logique :** Fixed timestep à **10 ticks/seconde** (100 ms par tick) pour garantir le déterminisme et limiter la charge CPU.
* **Rendu graphique :** `requestAnimationFrame` à 60 FPS avec interpolation des effets visuels (avions, tirs AA, fronts).


* **Organisation des dossiers :**
* `src/config/balance.ts` : Toutes les constantes d'équilibrage (coûts, multiplicateurs, vitesses, arbres techno) centralisées dans un seul fichier.
* `src/engine/` : Simulation pure sans aucune dépendance au DOM (`MapGrid`, `CombatSystem`, `EconomySystem`, `TechSystem`, `AIController`, `GameEngine`).
* `src/renderer/` : Rendu Canvas de la carte, des frontières, des bâtiments et des animations de combat.
* `src/ui/` : Composants HUD (barre supérieure, curseurs de production, panneau de construction, fenêtre d'arbre techno).



---

## 3. Carte, Territoire & Combat de Base (Socle OpenFront)

### 3.1. Structure de la carte

* Grille 2D de résolution recommandée **`600 × 400`** (240 000 cellules) générée procéduralement (bruit de Perlin/Simplex pour créer continents, mers, îles et détroits) ou chargée depuis un masque d'image.
* Chaque cellule stocke :
* `terrain` : Eau (infranchissable hors débarquement), Plaine (`défense ×1.0`), Forêt (`défense ×1.2`), Montagne (`défense ×1.5`, vitesse de conquête divisée par 2).
* `ownerId` : `0` (neutre) ou ID de la faction.
* `buildingId` : Aucun ou référence vers un bâtiment posé sur la zone.



### 3.2. Troupes & Croissance

* **Plafond de troupes (`maxTroops`) :** Calculé dynamiquement selon la surface possédée (`baseCap + nbTuiles × troopsPerTile`) modifié par les technologies civiles.
* **Régénération :** Courbe logistique inspirée d'OpenFront — la régénération est maximale autour de 40 % à 60 % du plafond, et ralentit aux extrêmes (très bas ou proche du plafond). Cela pousse le joueur à gérer finement son niveau de troupes.
* **Expansion initiale :** Au début de la partie (phase d'expansion sur terrain neutre), les joueurs choisissent leur point de départ et s'étendent librement avant le contact frontalier.

### 3.3. Mécanique d'attaque

* Le joueur règle un **curseur d'envoi de troupes** (ex. de 10 % à 80 % des troupes disponibles) et clique sur un territoire voisin (ou un rivage ennemi pour un assaut naval si le joueur possède un accès côtier).
* L'attaque crée une instance d'offensive active (`ActiveAttack`) qui consomme les troupes envoyées et progresse tick par tick le long des tuiles frontalières partagées (propagation BFS pondérée par le terrain).
* **Encerclement :** Toute poche de tuiles ennemies coupée du cœur du territoire (plus petit groupe de composantes connexes) subit un malus de défense massif (`×0.5`) et ne régénère plus d'or/troupes.

---

## 4. Économie, Usines & Production par Curseurs

### 4.1. Ressources & Bâtiments sur la carte

Le joueur génère de l'**Or** grâce à son territoire (revenu de base faible) et surtout grâce à ses **Usines Civiles**. Tous les bâtiments sont physiquement placés sur une tuile possédée et visibles sur la carte.

| Bâtiment | Coût | Effet principal | En cas de capture ennemie |
| --- | --- | --- | --- |
| **Usine Civile (Civ)** | Or (coût évolutif) | Génère un flux continu d'Or (`+X Or/s`) | 50 % détruite, 50 % capturée |
| **Usine Militaire (Mil)** | Or (coût évolutif) | Ajoute `+10` points de capacité industrielle militaire et augmente le plafond de stockage | 50 % détruite, 50 % capturée |
| **Fortification** | Or | Bonus défensif local (`×1.5`) dans un rayon de 15 tuiles | Détruite |
| **Radar** | Or *(débloqué via Tech Civile)* | Révèle les stocks, usines et niveau de supériorité aérienne des voisins dans un grand rayon | Détruit |

*Note sur l'équilibrage des coûts :* Le prix d'une nouvelle usine augmente progressivement avec le nombre d'usines déjà possédées (`baseCost × (1 + 0.12 × nbUsinesActuelles)`) afin d'éviter un effet boule de neige trop rapide.

### 4.2. Répartition de la production militaire (Curseurs en %)

Le joueur répartit **100 % de sa capacité militaire totale** d'un seul coup entre 3 lignes via **3 curseurs interdépendants** :

1. **Matériel Terrestre** *(Blindés / Artillerie / Équipement)*
2. **Aviation** *(Chasseurs / Appui aérien)*
3. **Anti-Aérien (AA)**

**Règles des curseurs :**

* La somme des trois pourcentages est **toujours strictement égale à 100 %** (`pctGround + pctAir + pctAA = 100`).
* Déplacer un curseur ajuste proportionnellement les deux autres (avec un bouton « Cadenas » optionnel pour verrouiller une ligne pendant qu'on ajuste les deux autres).
* **Efficacité industrielle (touche HOI4 légère) :** Chaque ligne possède un multiplicateur d'efficacité compris entre **50 % et 100 %**.
* Tant que le % alloué reste stable ou diminue, l'efficacité grimpe doucement vers 100 % (ex. `+1 %` toutes les 2 secondes).
* Si le joueur augmente brutalement l'allocation d'une ligne (ex. passe l'AA de 10 % à 60 % en urgence), l'efficacité de cette ligne redescend temporairement (moyenne pondérée entre l'ancienne part efficace et la nouvelle part qui démarre à 50 %). Cela récompense l'anticipation tout en permettant de réagir à une menace.



---

## 5. Stocks Consommables & Formules de Combat

### 5.1. Gestion des stocks

* Chaque ligne remplit un stock dédié : `stockGround`, `stockAir`, `stockAA`.
* **Plafond de stockage (`stockCap`) :** Limité proportionnellement au nombre d'usines militaires (plus bonus de tech civile) pour empêcher un joueur passif d'accumuler des réserves infinies.
* **Interrupteurs On/Off :** Le joueur peut activer ou couper l'utilisation au combat de chaque stock en un clic sur le HUD (indispensable pour économiser son aviation sur un petit front).

### 5.2. Logique de consommation & Multiplicateurs par tick

À chaque tick de combat entre un Attaquant `A` et un Défenseur `D` sur un front de `N` tuiles actives :

```ts
// 1. Débit maximal engageable par tick (empêche un stock géant de one-shot un front minuscule)
const maxEngagedGround = troopsEngagedOnTick * GROUND_CONSUMPTION_RATE;
const maxEngagedAir    = frontSizeInTiles * AIR_ENGAGEMENT_PER_TILE;
const maxEngagedAA     = frontSizeInTiles * AA_ENGAGEMENT_PER_TILE;

// 2. Couverture effective (entre 0.0 et 1.0) si le toggle est actif
const groundCoverageA = A.useGround ? Math.min(1, A.stockGround / maxEngagedGround) : 0;
const airCoverageA    = A.useAir    ? Math.min(1, A.stockAir    / maxEngagedAir)    : 0;
const airCoverageD    = D.useAir    ? Math.min(1, D.stockAir    / maxEngagedAir)    : 0;

// 3. L'AA ne s'active et ne se consomme QUE si l'adversaire engage de l'aviation
const aaCoverageD = (D.useAA && airCoverageA > 0) ? Math.min(1, D.stockAA / maxEngagedAA) : 0;
const aaCoverageA = (A.useAA && airCoverageD > 0) ? Math.min(1, A.stockAA / maxEngagedAA) : 0;

// 4. Calcul des bonus de combat effectifs
// Bonus terrestre : ex. +40% à 100% de couverture (améliorable par tech)
const groundMultA = 1 + (groundCoverageA * A.techGroundBonus);

// Bonus aérien : énorme boost (ex. +80%), mais réduit jusqu'à 80% par l'AA adverse
const effectiveAirBonusA = (airCoverageA * A.techAirBonus) * (1 - aaCoverageD * D.techAAReduction);
const airMultA = 1 + effectiveAirBonusA;

// Force finale de l'attaquant sur ce tick
const finalAttackPowerA = baseAttackPowerA * groundMultA * airMultA;

// 5. Usure des stocks sur ce tick
A.stockGround -= groundCoverageA * maxEngagedGround;

// L'aviation subit une usure de base + de lourdes pertes (x3 à x4) si l'ennemi a de l'AA
const airAttritionFactorA = 1 + (aaCoverageD * D.techAALethalityMultiplier);
A.stockAir -= Math.min(A.stockAir, airCoverageA * maxEngagedAir * airAttritionFactorA);

// L'AA ne s'use que lorsqu'il tire sur des avions adverses
if (airCoverageA > 0) {
  D.stockAA -= aaCoverageD * maxEngagedAA;
}

```

**Comportement attendu :**

* Dès qu'un stock atteint `0`, la couverture passe à `0` et le bonus disparaît instantanément (un blitz blindé ou aérien s'essouffle à vue d'œil).
* Un joueur qui investit massivement dans l'AA ruine l'aviation ennemie, mais sacrifie sa production terrestre : il devient donc vulnérable à une poussée purement terrestre/blindée.

---

## 6. Arbre Technologique Dual

L'arbre est volontairement **compact** (adapté à des parties de 20 minutes) et divisé en deux volets aux ressources distinctes. Chaque recherche prend un temps défini (ex. 20 à 45 secondes) avec 1 emplacement de recherche civil et 1 emplacement militaire simultanés.

### 6.1. Recherche Militaire — Payée en sacrifice de troupes

* **Formule de coût :** `cost = baseTroopCost + (maxTroops × percentageCost)` (ex. 15 % à 30 % du plafond de troupes). Les troupes sont retirées immédiatement au lancement de la recherche.
* *Objectif :* Permettre à un petit pays de rester compétitif en technologie face à un géant, tout en créant une vraie prise de risque défensive.



| Branche | Palier 1 | Palier 2 | Palier 3 (Spécialisation) |
| --- | --- | --- | --- |
| **Terrestre** | **Équipement I** (+15 % bonus terrestre) | **Blindés** (+20 % vitesse de percée en plaine) | **Chocs lourds** (réduit de 30 % les pertes en attaque) |
| **Aviation** | **Chasseurs** (débloque la ligne Aviation, bonus +50 %) | **Appui au sol (CAS)** (bonus aérien passe à +80 %) | **Bombardement tactique** (dégâts légers aux usines ennemies proches du front) |
| **Anti-Aérien** | **Batteries Flak** (débloque la ligne AA, réduit bonus aérien de 60 %) | **AA Mobile** (réduit bonus aérien de 80 %, attrition ennemie ×3.5) | **Missiles SAM** (consommation AA réduite de 30 %, attrition ennemie ×4.5) |
| **Doctrine** *(Choix exclusif)* | — | **Guerre Éclair** (+25 % vitesse d'attaque, +15 % conso) **OU** **Guerre d'Usure** (-25 % conso des stocks, +15 % défense) | — |

### 6.2. Recherche Civile — Payée en Or

* **Formule de coût :** Coût fixe en Or par palier (croissant avec le niveau).

| Branche | Palier 1 | Palier 2 | Palier 3 |
| --- | --- | --- | --- |
| **Industrie** | **Standardisation** (+20 % revenu des Usines Civiles) | **Chaînes de montage** (+25 % capacité des Usines Militaires) | **Reconversion rapide** (efficacité industrielle remonte 2× plus vite) |
| **Logistique** | **Dépôts avancés** (+50 % plafond de stockage) | **Réseaux de transport** (-15 % coût de construction des usines) | **Économie de guerre** (+20 % plafond de troupes global) |
| **Renseignement** | **Tours Radar** (débloque le bâtiment Radar) | **Espionnage industriel** (affiche les icônes de production majoritaire des voisins) | **Système d'alerte** (alerte visuelle immédiate si un voisin masse des troupes/avions) |

---

## 7. Interface Utilisateur (UI/UX) & Lisibilité Carte

Le jeu ne dispose pas de pause en partie standard : toutes les informations critiques doivent être lisibles en moins d'une seconde sans masquer la carte.

* **Barre supérieure (permanente) :**
* Compteur **Troupes** (`actuel / max` + barre de remplissage) et **Or** (`total` + `+X/s`).
* **3 Widgets de Stock** (Terrestre, Aviation, AA) affichant chacun :
* Barre de stock (`actuel / cap`).
* **Flux net en temps réel** coloré (`+14/s` en vert, `-52/s` en rouge vif pendant un combat).
* Bouton **On/Off** rapide.




* **Panneau inférieur compact :**
* Curseur de % de troupes d'attaque (façon OpenFront).
* **Bloc Production Militaire :** Les 3 curseurs en pourcentage (avec jauge d'efficacité à côté de chaque barre) toujours accessibles en un coup d'œil.
* **Barre de construction rapide :** Boutons Civ, Mil, Fort, Radar (clic puis pose sur la carte).
* Boutons **Tech Civile** et **Tech Militaire** avec barre de progression miniature directement sur le bouton.


* **Signaux visuels directement sur la carte (critique pour les contres) :**
* Icônes distinctes et lisibles pour les Usines Civiles, Militaires, Forts et Radars.
* Lorsque l'aviation est engagée sur un front : petites silhouettes/traînées d'avions animées survolant la zone de combat.
* Lorsque l'AA intercepte : petits flashs/éclats visuels sur la ligne de front pour signaler immédiatement à l'attaquant que son stock d'avions est en train de fondre.



---

## 8. Intelligence Artificielle (Bots MVP)

Chaque bot IA se voit attribuer un archétype au début de la partie et évalue ses décisions toutes les 2 à 3 secondes :

* **Archétypes :** *Industriel* (beaucoup de Civs tôt), *Blitz Terrestre* (70 % Terrestre, Tech Terrestre rapide), *Seigneur des Cieux* (rush Tech Aviation + 60 % Aviation), *Forteresse* (Forts + AA + Tech Usure).
* **Logique réactive minimale :**
* Si le bot subit un combat contre un adversaire utilisant de l'aviation et perd ses échanges, il bascule au moins 35 % de sa production vers l'AA (s'il l'a débloqué, sinon il priorise la tech AA).
* Ne lance pas de recherche militaire en sacrifice de troupes s'il est actuellement attaqué ou si ses troupes sont inférieures à 45 % de son plafond.



---

## 9. Plan de Développement par Phases (Roadmap pour Antigravity)

Implémenter le projet de manière strictement incrémentale. Chaque phase doit produire une version compilable et testable dans le navigateur.

1. **Phase 1 — Moteur de carte & Expansion OpenFront :**
* Génération procédurale de la carte sur grille `600 × 400`, rendu Canvas performant (`ImageData`), zoom et déplacement caméra.
* Sélection de position de départ, régénération logistique des troupes, attaques par clic avec curseur de %, propagation frontalière tenant compte du terrain, et bots simples qui s'étendent.


2. **Phase 2 — Économie, Usines & Curseurs de Production :**
* Ajout de l'Or, pose physique des Usines Civiles et Militaires sur la carte (avec destruction/capture).
* Implémentation du panneau de production à 3 curseurs liés (total = 100 %), jauge d'efficacité, plafonds de stocks et affichage du flux net (`+X/s` / `-X/s`) dans la barre supérieure.


3. **Phase 3 — Système de Combat Consommable & Triangle Tactique :**
* Branchement des formules de combat Terrestre / Aviation / AA, débit max par front, consommation tick par tick et toggles On/Off.
* Ajout des feedbacks visuels sur la carte (avions en vol, éclats AA, alertes de flux rouge).


4. **Phase 4 — Arbre Technologique Dual & IA Adaptative :**
* Fenêtre d'arbre technologique (onglet Militaire payé en troupes avec coût proportionnel au plafond, onglet Civil payé en Or) avec timers et effets réels sur `balance.ts`.
* Ajout des bâtiments Fortification et Radar, plus mise à jour des bots avec archétypes et réaction anti-aérienne.


5. **Phase 5 — Polish & Équilibrage :**
* Détection des encerclements, écran de victoire/défaite avec graphiques de fin de partie (évolution territoire, stocks produits, pertes), raccourcis clavier et ajustement final de `src/config/balance.ts`.



---

## 10. Contraintes d'Implémentation (Consignes Agent)

* **Séparation stricte :** Aucune logique de calcul de combat, de production ou de tech ne doit se trouver dans les composants React. Tout vit dans `src/engine/`.
* **Performance :** Éviter les allocations d'objets inutiles dans la boucle de rendu ou dans le tick de propagation de carte (privilégier les `TypedArray` : `Uint8Array`, `Uint16Array`, `Int32Array`).
* **Tests unitaires obligatoires :** Écrire des tests unitaires (Vitest) couvrant au minimum :
1. L'invariant des 3 curseurs de production (la somme reste toujours égale à 100 % après n'importe quel mouvement).
2. Les formules de combat (vérifier que l'AA ne consomme rien sans avion en face, que l'AA réduit le bonus aérien et augmente l'attrition aérienne, et qu'un stock à `0` ramène le multiplicateur à `1.0`).
3. Le calcul du coût de recherche militaire proportionnel au plafond de troupes.
