import { test, expect } from "@playwright/test";

test("le thème choisi persiste après un rechargement", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);

  await page.click("[data-preferences]");
  await page.getByRole("radio", { name: "Clair" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.click("[data-preferences]");
  await expect(page.getByRole("radio", { name: "Clair" })).toBeChecked();
  await page.getByRole("radio", { name: "Sombre" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("supprimer un article demande un second clic au même endroit, puis reste annulable", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await expect(page.locator(".item .item-name")).toHaveText("Pommes");

  // Premier clic : arme le bouton, ne supprime rien encore.
  await page.click(".item-delete");
  await expect(page.locator(".item-delete")).toHaveClass(/confirm-armed/);
  await expect(page.locator(".item")).toHaveCount(1);

  // Second clic au même endroit : confirme la suppression.
  await page.click(".item-delete");
  await expect(page.locator(".item")).toHaveCount(0);
  await expect(page.locator("#undo-toast")).toContainText("« Pommes » supprimé");

  await page.click("#undo-toast button");
  await expect(page.locator(".item .item-name")).toHaveText("Pommes");
});

test("la recherche filtre les articles et se referme proprement", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  for (const name of ["Pommes", "Poires", "Lait"]) {
    await page.fill("#add-input", name);
    await page.click(".add-submit");
  }
  await expect(page.locator(".item")).toHaveCount(3);

  await page.click("#btn-search");
  await page.fill("#search-input", "po");
  await expect(page.locator(".item-name")).toHaveText(["Pommes", "Poires"]);

  await page.fill("#search-input", "introuvable");
  await expect(page.locator(".empty-state")).toContainText("Aucun article ne correspond");

  await page.click("#search-close");
  await expect(page.locator(".item")).toHaveCount(3);
  await expect(page.locator("#search-bar")).toBeHidden();
});

test("cocher le dernier article déclenche une célébration, mais pas au rechargement d'une liste déjà terminée", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await expect(page.locator(".item")).toHaveCount(1);

  await page.locator(".item-check").check();
  await expect(page.locator(".celebration-toast")).toBeVisible();

  await page.reload();
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });
  await page.waitForTimeout(1000);
  await expect(page.locator(".celebration-toast")).toHaveCount(0);
});

test("les listes favorites sont épinglées au-dessus des autres, sans code affiché", async ({ page }) => {
  await page.goto("/");
  await page.fill("#create-name", "Liste A");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await page.click("#btn-home");

  await page.fill("#create-name", "Liste B");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await page.click("#btn-home");

  await expect(page.locator(".recent-item")).toHaveCount(2);
  await expect(page.locator(".recent-code")).toHaveCount(0);
  await expect(page.locator(".recent-name").first()).toHaveText("Liste B");

  await page.locator(".recent-item", { hasText: "Liste A" }).locator(".recent-favorite").click();

  await expect(page.locator(".recent-subheading").first()).toHaveText("Favoris");
  await expect(page.locator(".recent-subheading").nth(1)).toHaveText("Autres");
  await expect(page.locator(".recent-name").first()).toHaveText("Liste A");

  // « Listes récentes » passe avant « Nouvelle liste », elle-même avant
  // « Rejoindre une liste » (l'utilisateur revient plus souvent sur une
  // liste existante qu'il n'en crée ou n'en rejoint une nouvelle).
  await expect(page.locator(".card h2")).toHaveText(["Listes récentes", "Nouvelle liste", "Rejoindre une liste"]);
});

test("les suggestions ne s'enregistrent qu'à la coche, pas au simple ajout", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  // Ajoutée puis supprimée sans jamais être cochée : ne doit laisser aucune
  // trace dans les suggestions.
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await page.click(".item-delete");
  await page.click(".item-delete");
  await expect(page.locator("#quick-add .chip")).toHaveCount(0);

  // Cochée : devient une suggestion (même sans être supprimée/vidée).
  await page.fill("#add-input", "Poires");
  await page.click(".add-submit");
  await page.locator(".item-check").check();
  await expect(page.locator("#quick-add .chip")).toHaveText(["+ Poires"]);
});

test("ajouter un article depuis une suggestion dont la catégorie a été supprimée ne le rend pas invisible", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await page.keyboard.press("Escape");

  await page.selectOption("#add-category", { label: "Bricolage" });
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await page.locator(".item-check").check();
  await page.click(".item-delete");
  await page.click(".item-delete");

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  const bricolageRow = page.locator(".manage-category-list li", { hasText: "Bricolage" });
  await bricolageRow.locator('[data-action="del"]').click();
  await bricolageRow.locator('[data-action="del"]').click();
  await page.keyboard.press("Escape");

  // La suggestion "Pommes" pointe encore vers la catégorie supprimée : sans
  // le nettoyage/la validation côté serveur, l'article réapparaîtrait avec
  // un categoryId fantôme et resterait invisible (régression).
  await expect(page.locator("#quick-add .chip")).toHaveText(["+ Pommes"]);
  await page.click("#quick-add .chip");

  await expect(page.locator(".item-name")).toHaveText("Pommes");
  await expect(page.locator(".empty-state")).toHaveCount(0);
});

test("gérer les suggestions : renommer, changer de catégorie, supprimer puis annuler", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await page.keyboard.press("Escape");

  // Crée une suggestion "Pommes" (sans catégorie) en cochant l'article.
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await page.locator(".item-check").check();

  await page.click("#btn-menu");
  await page.click('[data-action="manage-suggestions"]');
  await expect(page.locator(".suggestion-name")).toHaveText("Pommes");

  // Renomme "Pommes" en "Poires" et lui assigne la catégorie "Bricolage".
  await page.locator(".suggestion-name").click();
  await page.locator(".modal .inline-edit").fill("Poires");
  await page.keyboard.press("Enter");
  await expect(page.locator(".suggestion-name")).toHaveText("Poires");
  await page.selectOption(".suggestion-category", { label: "Bricolage" });
  // Laisse le changement de catégorie faire l'aller-retour serveur : la
  // puce de suggestion lit l'état local (non optimiste) au clic, donc un
  // clic trop rapide après la sélection risquerait d'ajouter l'article
  // avec l'ancienne catégorie (encore non confirmée côté client).
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");

  // La suggestion mise à jour se retrouve dans les chips, catégorisée.
  await expect(page.locator("#quick-add .chip")).toHaveText(["+ Poires"]);
  await page.click("#quick-add .chip");
  await expect(page.locator(".category-section.has-color .item-name")).toHaveText("Poires");

  // Supprimer la suggestion (deux clics : armement puis confirmation) puis
  // annuler la restaure.
  await page.click("#btn-menu");
  await page.click('[data-action="manage-suggestions"]');
  await page.click('[data-action="del"]');
  await page.click('[data-action="del"]');
  await expect(page.locator(".manage-suggestion-list li")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await expect(page.locator("#undo-toast")).toContainText("« Poires » supprimée");
  await page.click("#undo-toast button");

  await page.click("#btn-menu");
  await page.click('[data-action="manage-suggestions"]');
  await expect(page.locator(".suggestion-name")).toHaveText("Poires");
});

test("gestion des suggestions : recherche et favoris", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  for (const name of ["Pommes", "Poires", "Lait"]) {
    await page.fill("#add-input", name);
    await page.click(".add-submit");
  }
  // Coche un article à la fois via ":not(:checked)" plutôt que par index :
  // cocher réordonne la liste (les cochés passent en fin), donc des index
  // fixes ("nth(1)", "nth(2)") finiraient par cibler le mauvais article.
  for (let i = 0; i < 3; i++) {
    await page.locator(".item-check:not(:checked)").first().check();
  }

  await page.click("#btn-menu");
  await page.click('[data-action="manage-suggestions"]');
  await expect(page.locator("#suggestion-list li")).toHaveCount(3);

  // Marque "Lait" comme favori : bascule dans une sous-section dédiée.
  await page.locator("#suggestion-list li", { hasText: "Lait" }).locator(".suggestion-favorite").click();
  await expect(page.locator(".recent-subheading")).toHaveText(["Favoris", "Autres"]);
  await expect(page.locator("#suggestion-list ul").first().locator(".suggestion-name")).toHaveText("Lait");

  // La recherche filtre par nom (suggestions toujours triées par ordre
  // alphanumérique : "Poires" avant "Pommes").
  await page.fill("#suggestion-search", "po");
  await expect(page.locator(".suggestion-name")).toHaveText(["Poires", "Pommes"]);

  await page.fill("#suggestion-search", "introuvable");
  await expect(page.locator("#suggestion-list .hint")).toContainText("Aucune suggestion ne correspond");

  await page.fill("#suggestion-search", "");
  await expect(page.locator("#suggestion-list li")).toHaveCount(3);
});

test("une catégorie sans article dans la liste reste gérable mais ne s'affiche pas", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Bricolage" })).toHaveCount(1);
  await page.fill("#new-category-name", "Papeterie");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Papeterie" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Un seul article, dans "Bricolage" : "Papeterie" (encore vide) n'a rien
  // à montrer et ne doit pas encombrer la liste avec un en-tête vide.
  await page.selectOption("#add-category", { label: "Bricolage" });
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");

  await expect(page.locator(".category-name")).toHaveText(["Bricolage"]);
  await expect(page.locator(".category-section")).toHaveCount(1);

  // Les deux catégories restent proposables/gérables ailleurs.
  await expect(page.locator("#add-category option")).toHaveText(["Sans catégorie", "Bricolage", "Papeterie"]);
  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await expect(page.locator(".cat-name", { hasText: "Bricolage" })).toHaveCount(1);
  await expect(page.locator(".cat-name", { hasText: "Papeterie" })).toHaveCount(1);
});

test("changer la catégorie d'un article déjà ajouté, même vers une catégorie sans article affiché", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Bricolage" })).toHaveCount(1);
  await page.fill("#new-category-name", "Papeterie");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Papeterie" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await page.selectOption("#add-category", { label: "Bricolage" });
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");

  // "Papeterie" est vide : pas de section, donc pas de cible de
  // glisser-déposer — seul le sélecteur natif de la ligne permet d'y
  // déplacer l'article.
  await expect(page.locator(".category-section")).toHaveCount(1);
  const itemRow = page.locator(".item", { has: page.locator(".item-name", { hasText: "Pommes" }) });
  await itemRow.locator(".item-category").selectOption({ label: "Papeterie" });

  await expect(page.locator(".category-name")).toHaveText(["Papeterie"]);
  await expect(page.locator(".category-section")).toHaveCount(1);
  await expect(page.locator(".item-name", { hasText: "Pommes" })).toBeVisible();
});

test("l'ordre manuel des catégories s'affiche dans la liste mais pas dans le menu déroulant", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  // Créées dans un ordre volontairement non alphabétique : "Zoo" avant
  // "Abricot" fixe l'ordre manuel des catégories (par défaut, l'ordre de
  // création).
  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Zoo");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Zoo" })).toHaveCount(1);
  await page.fill("#new-category-name", "Abricot");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Abricot" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Le menu déroulant (ajout d'article) reste alphabétique, quel que soit
  // l'ordre manuel des catégories.
  await expect(page.locator("#add-category option")).toHaveText(["Sans catégorie", "Abricot", "Zoo"]);

  await page.selectOption("#add-category", { label: "Zoo" });
  await page.fill("#add-input", "Lion");
  await page.click(".add-submit");
  await page.selectOption("#add-category", { label: "Abricot" });
  await page.fill("#add-input", "Compote");
  await page.click(".add-submit");

  // La liste principale, elle, respecte l'ordre manuel : "Zoo" avant
  // "Abricot", pas l'ordre alphabétique.
  await expect(page.locator(".category-name")).toHaveText(["Zoo", "Abricot"]);
});

test("on peut réordonner les catégories par glisser-déposer dans le gestionnaire de catégories", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Zoo");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Zoo" })).toHaveCount(1);
  await page.fill("#new-category-name", "Abricot");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Abricot" })).toHaveCount(1);

  // Ordre initial : ordre de création (Zoo avant Abricot).
  await expect(page.locator(".manage-category-list .cat-name")).toHaveText(["Zoo", "Abricot"]);

  const zooRow = page.locator(".manage-category-list li", { hasText: "Zoo" });
  const abricotHandle = page.locator(".manage-category-list li", { hasText: "Abricot" }).locator(".category-manage-drag-handle");
  const zooBox = await zooRow.boundingBox();
  const handleBox = await abricotHandle.boundingBox();
  if (!zooBox || !handleBox) throw new Error("lignes introuvables");
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const targetX = zooBox.x + zooBox.width / 2;
  const targetY = zooBox.y + 4; // moitié haute de la ligne "Zoo" : insertion avant elle

  await abricotHandle.dispatchEvent("pointerdown", { pointerType: "mouse", pointerId: 1, clientX: startX, clientY: startY, bubbles: true });
  await abricotHandle.dispatchEvent("pointermove", {
    pointerType: "mouse",
    pointerId: 1,
    clientX: targetX,
    clientY: targetY,
    bubbles: true,
    cancelable: true,
  });
  await abricotHandle.dispatchEvent("pointerup", { pointerType: "mouse", pointerId: 1, clientX: targetX, clientY: targetY, bubbles: true });

  // Glisser "Abricot" au-dessus de "Zoo" inverse l'ordre manuel, et c'est
  // envoyé au serveur (reorderCategories), pas juste un effet visuel local.
  await expect(page.locator(".manage-category-list .cat-name")).toHaveText(["Abricot", "Zoo"]);
  await page.keyboard.press("Escape");
  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await expect(page.locator(".manage-category-list .cat-name")).toHaveText(["Abricot", "Zoo"]);
  await page.keyboard.press("Escape");

  // ... et se répercute sur l'ordre affiché dans la liste de courses.
  await page.selectOption("#add-category", { label: "Zoo" });
  await page.fill("#add-input", "Lion");
  await page.click(".add-submit");
  await page.selectOption("#add-category", { label: "Abricot" });
  await page.fill("#add-input", "Compote");
  await page.click(".add-submit");
  await expect(page.locator(".category-name")).toHaveText(["Abricot", "Zoo"]);
});

test("une catégorie entièrement cochée passe après les catégories non complétées", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Bricolage" })).toHaveCount(1);
  await page.fill("#new-category-name", "Papeterie");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Papeterie" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await page.selectOption("#add-category", { label: "Bricolage" });
  await page.fill("#add-input", "Marteau");
  await page.click(".add-submit");
  await page.selectOption("#add-category", { label: "Papeterie" });
  await page.fill("#add-input", "Stylo");
  await page.click(".add-submit");

  await expect(page.locator(".category-name")).toHaveText(["Bricolage", "Papeterie"]);

  // Cocher le seul article de "Bricolage" la fait passer après "Papeterie",
  // encore incomplète.
  await page.locator(".item", { has: page.locator(".item-name", { hasText: "Marteau" }) }).locator(".item-check").check();
  await expect(page.locator(".category-name")).toHaveText(["Papeterie", "Bricolage"]);

  // La décocher restaure l'ordre d'origine.
  await page.locator(".item", { has: page.locator(".item-name", { hasText: "Marteau" }) }).locator(".item-check").uncheck();
  await expect(page.locator(".category-name")).toHaveText(["Bricolage", "Papeterie"]);
});

test("la priorité d'un article se cycle par clic, sans changer l'ordre des articles ni des catégories", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Bricolage" })).toHaveCount(1);
  await page.fill("#new-category-name", "Papeterie");
  await page.click("#new-category-form button[type=submit]");
  await expect(page.locator(".manage-category-list li", { hasText: "Papeterie" })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await page.selectOption("#add-category", { label: "Bricolage" });
  for (const name of ["Marteau", "Pommes", "Poires"]) {
    await page.fill("#add-input", name);
    await page.click(".add-submit");
  }
  await page.selectOption("#add-category", { label: "Papeterie" });
  await page.fill("#add-input", "Stylo");
  await page.click(".add-submit");

  // Par défaut, tous les articles sont en priorité Normale.
  await expect(page.locator(".category-name")).toHaveText(["Bricolage", "Papeterie"]);
  await expect(page.locator(".item-name")).toHaveText(["Marteau", "Pommes", "Poires", "Stylo"]);
  const poiresItem = page.locator(".item", { has: page.locator(".item-name", { hasText: "Poires" }) });
  const poiresPriority = poiresItem.locator(".item-priority");
  await expect(poiresItem).toHaveAttribute("data-priority", "1");
  await expect(poiresPriority).toHaveAttribute("aria-label", /Normale/);

  // Un clic fait passer Normale -> Haute : ni l'article ni sa catégorie ne
  // bougent, seule son apparence change (voir aussi "priorité plus visible").
  await poiresPriority.click();
  await expect(poiresItem).toHaveAttribute("data-priority", "2");
  await expect(poiresPriority).toHaveAttribute("aria-label", /Haute/);
  await expect(page.locator(".item-name")).toHaveText(["Marteau", "Pommes", "Poires", "Stylo"]);
  await expect(page.locator(".category-name")).toHaveText(["Bricolage", "Papeterie"]);

  // Deux clics font passer Normale -> Haute -> Basse. Chaque clic attend la
  // confirmation serveur avant le suivant : sinon, le second clic partirait
  // de l'état encore local du premier (aller-retour WebSocket asynchrone),
  // et les deux enverraient "Haute" au lieu d'avancer le cycle.
  await poiresPriority.click();
  await expect(poiresItem).toHaveAttribute("data-priority", "0");
  await expect(poiresPriority).toHaveAttribute("aria-label", /Basse/);
  await expect(page.locator(".item-name")).toHaveText(["Marteau", "Pommes", "Poires", "Stylo"]);
  await expect(page.locator(".category-name")).toHaveText(["Bricolage", "Papeterie"]);

  // Persiste après rechargement (aller-retour serveur, pas juste local).
  await page.reload();
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });
  await expect(poiresItem).toHaveAttribute("data-priority", "0");
});

test("changer la priorité n'est affichée qu'une fois confirmée par le serveur", async ({ page }) => {
  // Retarde artificiellement tous les messages entrants (serveur -> page) le
  // temps du test, mais laisse circuler ceux sortants (page -> serveur) : le
  // client n'anticipe rien, le badge de priorité ne change que lorsque le serveur renvoie
  // l'état (DATA-01).
  await page.routeWebSocket(
    (url) => url.pathname.endsWith("/ws"),
    (ws) => {
      const server = ws.connectToServer();
      server.onMessage((message) => {
        setTimeout(() => ws.send(message), 1500);
      });
    },
  );

  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.fill("#add-input", "Lait");
  await page.click(".add-submit");
  await expect(page.locator(".item")).toHaveCount(1, { timeout: 10_000 });

  const priorityBtn = page.locator(".item-priority");
  await expect(priorityBtn).toHaveAttribute("data-priority", "1");
  await priorityBtn.click();
  await page.waitForTimeout(500);
  await expect(priorityBtn).toHaveAttribute("data-priority", "1");
  await expect(priorityBtn).toHaveAttribute("data-priority", "2", { timeout: 10_000 });
});

test("on peut choisir manuellement la couleur d'une catégorie, puis revenir à l'automatique", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await page.fill("#new-category-name", "Bricolage");
  await page.click("#new-category-form button[type=submit]");
  const row = page.locator(".manage-category-list li", { hasText: "Bricolage" });
  await row.waitFor();
  const autoHue = await row.locator(".cat-row").evaluate((el) => getComputedStyle(el).getPropertyValue("--cat-hue").trim());

  // La palette est fermée par défaut ; cliquer sur le point ouvre le choix,
  // avec "Auto" déjà marqué comme sélectionné.
  await expect(row.locator(".color-palette")).toHaveCount(0);
  await row.locator(".color-swatch-toggle").click();
  await expect(row.locator(".color-swatch-auto")).toHaveClass(/selected/);

  // Choisir "Bleu" (teinte 240) applique la couleur, ferme la palette, et se
  // reflète aussi dans la liste principale (article de cette catégorie).
  await row.locator('.color-swatch[data-color="240"]').click();
  await expect(row.locator(".color-palette")).toHaveCount(0);
  await expect(row.locator(".cat-row")).toHaveCSS("--cat-hue", "240");
  await page.keyboard.press("Escape");

  await page.selectOption("#add-category", { label: "Bricolage" });
  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await expect(page.locator(".category-section.has-color")).toHaveCSS("--cat-hue", "240");

  // Revenir à "Auto" retire la couleur manuelle.
  await page.click("#btn-menu");
  await page.click('[data-action="manage-categories"]');
  await row.locator(".color-swatch-toggle").click();
  await row.locator(".color-swatch-auto").click();
  await expect(row.locator(".cat-row")).toHaveCSS("--cat-hue", autoHue);
});

test("« Vider les articles cochés » demande aussi un second clic au même endroit", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await page.locator(".item-check").check();

  const clearBtn = page.locator('[data-action="clear-checked"]');

  // Premier clic : arme le bouton (texte de confirmation), ne vide rien.
  await page.click("#btn-menu");
  await clearBtn.click();
  await expect(clearBtn).toHaveText("Confirmer : tout vider ?");
  await expect(page.locator(".item")).toHaveCount(1);

  // Second clic au même endroit : confirme, et referme le menu.
  await clearBtn.click();
  await expect(page.locator(".item")).toHaveCount(0);
  await expect(page.locator("#menu-panel")).toBeHidden();
  await expect(page.locator("#undo-toast")).toContainText("1 article(s) coché(s) vidé(s)");

  await page.click("#undo-toast button");
  await expect(page.locator(".item .item-name")).toHaveText("Pommes");
});

test("le tri alphabétique des articles est optionnel et persiste après un rechargement", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  for (const name of ["Yaourts", "Bananes", "Chocolat"]) {
    await page.fill("#add-input", name);
    await page.click(".add-submit");
  }
  // Par défaut (tri manuel) : ordre d'ajout.
  await expect(page.locator(".item-name")).toHaveText(["Yaourts", "Bananes", "Chocolat"]);

  await page.click("#btn-menu");
  const sortBtn = page.locator('[data-action="item-sort"]');
  await expect(sortBtn).toHaveText("Tri des articles : Manuel");
  await sortBtn.click();
  await expect(sortBtn).toHaveText("Tri des articles : Alphabétique");
  await page.keyboard.press("Escape");

  await expect(page.locator(".item-name")).toHaveText(["Bananes", "Chocolat", "Yaourts"]);

  // La préférence (personnelle, par appareil) survit à un rechargement.
  await page.reload();
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });
  await expect(page.locator(".item-name")).toHaveText(["Bananes", "Chocolat", "Yaourts"]);
  await page.click("#btn-menu");
  await expect(page.locator('[data-action="item-sort"]')).toHaveText("Tri des articles : Alphabétique");
});

test("masquer les articles cochés est optionnel et persiste après un rechargement", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  for (const name of ["Pommes", "Poires"]) {
    await page.fill("#add-input", name);
    await page.click(".add-submit");
  }
  await page.locator(".item", { has: page.locator(".item-name", { hasText: "Poires" }) }).locator(".item-check").check();
  await expect(page.locator(".item-name")).toHaveText(["Pommes", "Poires"]);

  // "Poires" est cochée : elle apparaît normalement en suggestion.
  await expect(page.locator("#quick-add .chip")).toHaveText(["+ Poires"]);

  const hideBtn = page.locator("#btn-hide-checked");
  await expect(hideBtn).toHaveAttribute("aria-pressed", "false");
  await hideBtn.click();
  await expect(hideBtn).toHaveAttribute("aria-pressed", "true");

  await expect(page.locator(".item-name")).toHaveText(["Pommes"]);
  // Masquer les cochés masque aussi les suggestions, sans attendre de rechargement.
  await expect(page.locator("#quick-add .chip")).toHaveCount(0);

  // La préférence (personnelle, par appareil) survit à un rechargement.
  await page.reload();
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });
  await expect(page.locator(".item-name")).toHaveText(["Pommes"]);
  await expect(page.locator("#btn-hide-checked")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#quick-add .chip")).toHaveCount(0);

  // Cocher le dernier article visible le fait disparaître aussitôt, avec un
  // message dédié plutôt que le message générique de liste vide.
  await page.locator(".item", { has: page.locator(".item-name", { hasText: "Pommes" }) }).locator(".item-check").check();
  await expect(page.locator(".empty-state")).toHaveText("Tous les articles sont cochés (et masqués).");

  await page.locator("#btn-hide-checked").click();
  await expect(page.locator("#btn-hide-checked")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".item-name")).toHaveText(["Pommes", "Poires"]);
  // Les suggestions réapparaissent aussitôt qu'on réaffiche les cochés (triées alphabétiquement).
  await expect(page.locator("#quick-add .chip")).toHaveText(["+ Poires", "+ Pommes"]);
});

test("glisser un article vers la gauche le supprime (mobile), avec annulation possible", async ({ page }) => {
  await page.goto("/");
  await page.click("#create-form button[type=submit]");
  await page.waitForURL(/\/l\//);
  await expect(page.locator(".conn-dot")).toHaveClass(/online/, { timeout: 10_000 });

  await page.fill("#add-input", "Pommes");
  await page.click(".add-submit");
  await expect(page.locator(".item")).toHaveCount(1);

  const item = page.locator(".item", { hasText: "Pommes" });
  const box = await item.boundingBox();
  if (!box) throw new Error("article introuvable");
  const y = box.y + box.height / 2;
  const startX = box.x + box.width / 2;

  // Un glissement trop court revient en place, ne supprime rien.
  await item.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 1, clientX: startX, clientY: y, bubbles: true });
  await item.dispatchEvent("pointermove", {
    pointerType: "touch",
    pointerId: 1,
    clientX: startX - 30,
    clientY: y,
    bubbles: true,
    cancelable: true,
  });
  await item.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 1, clientX: startX - 30, clientY: y, bubbles: true });
  await expect(page.locator(".item")).toHaveCount(1);

  // Un glissement suffisant supprime l'article, avec annulation possible.
  await item.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 1, clientX: startX, clientY: y, bubbles: true });
  await item.dispatchEvent("pointermove", {
    pointerType: "touch",
    pointerId: 1,
    clientX: startX - 100,
    clientY: y,
    bubbles: true,
    cancelable: true,
  });
  await item.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 1, clientX: startX - 100, clientY: y, bubbles: true });

  await expect(page.locator(".item")).toHaveCount(0);
  await expect(page.locator("#undo-toast")).toContainText("« Pommes » supprimé");
  await page.click("#undo-toast button");
  await expect(page.locator(".item .item-name")).toHaveText("Pommes");
});

