import { describe, expect, it } from "vitest";
import type { Category, ClientMessage, HistoryEntry, Item, ListState } from "../../shared/types";
import { PRIORITY_LABELS, expectationFor, priorityOf } from "./expectation";

const item = (over: Partial<Item> = {}): Item => ({ id: "i1", name: "Pommes", quantity: "", categoryId: null, checked: false, order: 0, createdAt: 0, updatedAt: 0, ...over });
const category = (over: Partial<Category> = {}): Category => ({ id: "c1", name: "Fruits", order: 0, ...over });
const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({ key: "pommes", label: "Pommes", categoryId: null, useCount: 1, lastUsed: 0, ...over });
const state = (over: Partial<ListState> = {}): ListState => ({ code: "ABCDEF", name: "Courses", items: [], categories: [], history: [], createdAt: 0, updatedAt: 0, ...over });
const ok = (msg: ClientMessage, s: ListState, before: ListState | null = null) => expectationFor(msg, before)!.confirmed(s);
const exp = (msg: ClientMessage, before: ListState | null = null) => expectationFor(msg, before);

describe("priorityOf", () => {
  it("une priorité absente ou invalide vaut Normale", () => {
    expect(priorityOf(item())).toBe(1);
    expect(priorityOf(item({ priority: 0 }))).toBe(0);
    expect(priorityOf(item({ priority: 2 }))).toBe(2);
    expect(priorityOf(item({ priority: 7 as never }))).toBe(1);
    expect(PRIORITY_LABELS).toEqual(["Basse", "Normale", "Haute"]);
  });
});

describe("expectationFor", () => {
  it("n'attend rien de sync ni de l'import", () => {
    expect(exp({ type: "sync" })).toBeNull();
    expect(exp({ type: "importState", mode: "merge", data: { name: "x", items: [], categories: [], history: [] } })).toBeNull();
  });

  it("renameList : nom rogné et borné ; vide ignoré", () => {
    expect(ok({ type: "renameList", name: " Semaine " }, state({ name: "Semaine" }))).toBe(true);
    expect(ok({ type: "renameList", name: "Semaine" }, state())).toBe(false);
    expect(ok({ type: "renameList", name: "n".repeat(120) }, state({ name: "n".repeat(100) }))).toBe(true);
    expect(exp({ type: "renameList", name: " " })).toBeNull();
    expect(exp({ type: "renameList", name: "x" })).toMatchObject({ key: "renameList", label: "Le nom de la liste n'a pas été enregistré." });
  });

  describe("addItem", () => {
    const msg: ClientMessage = { type: "addItem", id: "i1", rawText: "2 pommes", categoryId: "c1" };
    const good = item({ name: "pommes", quantity: "2", categoryId: "c1" });
    it("l'article existe avec son nom, sa quantité et sa catégorie", () => {
      expect(ok(msg, state({ items: [good], categories: [category()] }))).toBe(true);
      expect(ok(msg, state({ items: [{ ...good, name: "poires" }], categories: [category()] }))).toBe(false);
      expect(ok(msg, state({ items: [{ ...good, quantity: "3" }], categories: [category()] }))).toBe(false);
      expect(ok(msg, state({ items: [{ ...good, categoryId: null }], categories: [category()] }))).toBe(false);
      expect(ok(msg, state({ items: [{ ...good, id: "i2" }], categories: [category()] }))).toBe(false);
      expect(ok(msg, state({ categories: [category()] }))).toBe(false);
    });
    it("une catégorie supprimée entre-temps laisse l'article sans catégorie", () => {
      expect(ok(msg, state({ items: [{ ...good, categoryId: null }] }))).toBe(true);
    });
    it("bornes de nom et de quantité ; clé et libellé ; texte sans nom ignoré", () => {
      const long: ClientMessage = { type: "addItem", id: "i1", rawText: "x".repeat(250), categoryId: null };
      expect(ok(long, state({ items: [item({ name: "x".repeat(200) })] }))).toBe(true);
      const qty: ClientMessage = { type: "addItem", id: "i1", rawText: `${"9".repeat(50)} pommes`, categoryId: null };
      expect(ok(qty, state({ items: [item({ name: "pommes", quantity: "9".repeat(40) })] }))).toBe(true);
      expect(exp(msg)).toMatchObject({ key: "addItem:i1", label: "L'article « pommes » n'a pas été ajouté." });
      expect(exp({ type: "addItem", id: "i1", rawText: "  ", categoryId: null })).toBeNull();
    });
  });

  describe("updateItem", () => {
    const upd = (fields: object): ClientMessage => ({ type: "updateItem", id: "i1", ...fields }) as ClientMessage;
    it("nom et quantité, bornés", () => {
      expect(ok(upd({ name: "Poires" }), state({ items: [item({ name: "Poires" })] }))).toBe(true);
      expect(ok(upd({ name: "Poires" }), state({ items: [item()] }))).toBe(false);
      expect(ok(upd({ name: "n".repeat(201) }), state({ items: [item({ name: "n".repeat(200) })] }))).toBe(true);
      expect(ok(upd({ quantity: "2" }), state({ items: [item({ quantity: "2" })] }))).toBe(true);
      expect(ok(upd({ quantity: "2" }), state({ items: [item()] }))).toBe(false);
      expect(ok(upd({ quantity: "9".repeat(41) }), state({ items: [item({ quantity: "9".repeat(40) })] }))).toBe(true);
    });
    it("catégorie : celle demandée, ou aucune si elle n'existe plus", () => {
      expect(ok(upd({ categoryId: "c1" }), state({ items: [item({ categoryId: "c1" })], categories: [category()] }))).toBe(true);
      expect(ok(upd({ categoryId: "c1" }), state({ items: [item()], categories: [category()] }))).toBe(false);
      expect(ok(upd({ categoryId: "c1" }), state({ items: [item()] }))).toBe(true);
      expect(ok(upd({ categoryId: "c1" }), state({ items: [item()], categories: [category({ id: "c2" })] }))).toBe(true);
      expect(ok(upd({ categoryId: null }), state({ items: [item({ categoryId: "c1" })], categories: [category()] }))).toBe(false);
      expect(ok(upd({ categoryId: null }), state({ items: [item()], categories: [category()] }))).toBe(true);
    });
    it("priorité ; une priorité absente vaut Normale", () => {
      expect(ok(upd({ priority: 2 }), state({ items: [item({ priority: 2 })] }))).toBe(true);
      expect(ok(upd({ priority: 2 }), state({ items: [item()] }))).toBe(false);
      expect(ok(upd({ priority: 1 }), state({ items: [item()] }))).toBe(true);
      expect(ok(upd({ priority: 0 }), state({ items: [item({ priority: 0 })] }))).toBe(true);
    });
    it("photo : l'id envoyé, ou aucun pour null", () => {
      expect(ok(upd({ photoId: "p1" }), state({ items: [item({ photoId: "p1" })] }))).toBe(true);
      expect(ok(upd({ photoId: "p1" }), state({ items: [item({ photoId: "p2" })] }))).toBe(false);
      expect(ok(upd({ photoId: "p1" }), state({ items: [item()] }))).toBe(false);
      expect(ok(upd({ photoId: null }), state({ items: [item()] }))).toBe(true);
      expect(ok(upd({ photoId: null }), state({ items: [item({ photoId: "p1" })] }))).toBe(false);
    });
    it("plusieurs champs : tous doivent être retenus", () => {
      const msg = upd({ name: "Poires", quantity: "2" });
      expect(ok(msg, state({ items: [item({ name: "Poires", quantity: "2" })] }))).toBe(true);
      expect(ok(msg, state({ items: [item({ name: "Poires" })] }))).toBe(false);
      expect(ok(msg, state({ items: [item({ quantity: "2" })] }))).toBe(false);
    });
    it("un article supprimé entre-temps n'a plus rien à enregistrer ; le bon article est regardé", () => {
      expect(ok(upd({ name: "Poires" }), state())).toBe(true);
      expect(ok(upd({ name: "Poires" }), state({ items: [item({ id: "i0" }), item({ name: "Poires" })] }))).toBe(true);
      expect(ok(upd({ name: "Poires" }), state({ items: [item({ id: "i0", name: "Poires" }), item()] }))).toBe(false);
    });
    it("sans champ, rien à attendre ; clés et libellés", () => {
      expect(exp(upd({}))).toBeNull();
      expect(exp(upd({ priority: 2 }))).toMatchObject({ key: "updateItem:i1:priority", label: "La priorité « Haute » n'a pas été enregistrée." });
      expect(exp(upd({ name: "a", quantity: "b" }))).toMatchObject({ key: "updateItem:i1:name+quantity", label: "La modification de l'article n'a pas été enregistrée." });
      expect(exp(upd({ priority: 2, name: "a" }))!.label).toBe("La modification de l'article n'a pas été enregistrée.");
      expect(exp(upd({ name: "a" }))!.label).toBe("La modification de l'article n'a pas été enregistrée.");
      expect(exp(upd({ categoryId: null }))!.key).toBe("updateItem:i1:categoryId");
      expect(exp(upd({ photoId: null }))!.key).toBe("updateItem:i1:photoId");
    });
  });

  it("toggleItem : l'état coché, un article supprimé = confirmé", () => {
    const on: ClientMessage = { type: "toggleItem", id: "i1", checked: true };
    expect(ok(on, state({ items: [item({ checked: true })] }))).toBe(true);
    expect(ok(on, state({ items: [item()] }))).toBe(false);
    expect(ok({ type: "toggleItem", id: "i1", checked: false }, state({ items: [item({ checked: true })] }))).toBe(false);
    expect(ok({ type: "toggleItem", id: "i1", checked: false }, state({ items: [item()] }))).toBe(true);
    expect(ok(on, state())).toBe(true);
    expect(exp(on)).toMatchObject({ key: "toggleItem:i1", label: "La coche de l'article n'a pas été enregistrée." });
    expect(exp({ type: "toggleItem", id: "i1", checked: false })!.label).toBe("Le décochage de l'article n'a pas été enregistré.");
  });

  it("deleteItem et clearChecked", () => {
    expect(ok({ type: "deleteItem", id: "i1" }, state())).toBe(true);
    expect(ok({ type: "deleteItem", id: "i1" }, state({ items: [item()] }))).toBe(false);
    expect(ok({ type: "deleteItem", id: "i1" }, state({ items: [item({ id: "i2" })] }))).toBe(true);
    expect(ok({ type: "clearChecked" }, state({ items: [item()] }))).toBe(true);
    expect(ok({ type: "clearChecked" }, state({ items: [item(), item({ id: "i2", checked: true })] }))).toBe(false);
    expect(exp({ type: "deleteItem", id: "i1" })).toMatchObject({ key: "deleteItem:i1", label: "La suppression de l'article n'a pas été enregistrée." });
    expect(exp({ type: "clearChecked" })).toMatchObject({ key: "clearChecked", label: "Le vidage des articles cochés n'a pas été enregistré." });
  });

  it("reorderItems et reorderCategories : chaque élément cité a la position envoyée", () => {
    const msg: ClientMessage = { type: "reorderItems", orderedIds: ["b", "a"] };
    expect(ok(msg, state({ items: [item({ id: "b", order: 0 }), item({ id: "a", order: 1 })] }))).toBe(true);
    expect(ok(msg, state({ items: [item({ id: "a", order: 0 }), item({ id: "b", order: 1 })] }))).toBe(false);
    expect(ok(msg, state({ items: [item({ id: "b", order: 0 }), item({ id: "z", order: 9 }), item({ id: "a", order: 1 })] }))).toBe(true);
    expect(ok(msg, state({ items: [item({ id: "b", order: 0 }), item({ id: "a", order: 5 })] }))).toBe(false);
    const cmsg: ClientMessage = { type: "reorderCategories", orderedIds: ["b", "a"] };
    expect(ok(cmsg, state({ categories: [category({ id: "b", order: 0 }), category({ id: "a", order: 5 })] }))).toBe(false);
    expect(ok(cmsg, state({ categories: [category({ id: "b", order: 0 }), category({ id: "a", order: 1 })] }))).toBe(true);
    expect(ok(cmsg, state({ categories: [category({ id: "a", order: 0 }), category({ id: "b", order: 1 })] }))).toBe(false);
    expect(exp(msg)).toMatchObject({ key: "reorderItems", label: "Le nouvel ordre des articles n'a pas été enregistré." });
    expect(exp(cmsg)).toMatchObject({ key: "reorderCategories", label: "Le nouvel ordre des catégories n'a pas été enregistré." });
  });

  it("addCategory : la catégorie existe avec son nom ; vide ignoré", () => {
    const msg: ClientMessage = { type: "addCategory", id: "c1", name: " Fruits " };
    expect(ok(msg, state({ categories: [category()] }))).toBe(true);
    expect(ok(msg, state({ categories: [category({ name: "Légumes" })] }))).toBe(false);
    expect(ok(msg, state({ categories: [category({ id: "c2" })] }))).toBe(false);
    expect(ok(msg, state())).toBe(false);
    expect(ok({ type: "addCategory", id: "c1", name: "n".repeat(250) }, state({ categories: [category({ name: "n".repeat(200) })] }))).toBe(true);
    expect(exp({ type: "addCategory", id: "c1", name: " " })).toBeNull();
    expect(exp(msg)).toMatchObject({ key: "addCategory:c1", label: "La catégorie « Fruits » n'a pas été ajoutée." });
  });

  it("renameCategory : nom rogné ; vide ignoré ; supprimée = confirmé", () => {
    const msg: ClientMessage = { type: "renameCategory", id: "c1", name: " Légumes " };
    expect(ok(msg, state({ categories: [category({ name: "Légumes" })] }))).toBe(true);
    expect(ok(msg, state({ categories: [category()] }))).toBe(false);
    expect(ok(msg, state())).toBe(true);
    expect(ok(msg, state({ categories: [category({ id: "c0" }), category({ name: "Légumes" })] }))).toBe(true);
    expect(ok(msg, state({ categories: [category({ id: "c0", name: "Légumes" }), category()] }))).toBe(false);
    expect(ok({ type: "renameCategory", id: "c1", name: "n".repeat(250) }, state({ categories: [category({ name: "n".repeat(200) })] }))).toBe(true);
    expect(exp({ type: "renameCategory", id: "c1", name: " " })).toBeNull();
    expect(exp(msg)).toMatchObject({ key: "renameCategory:c1", label: "Le nom de la catégorie n'a pas été enregistré." });
  });

  it("deleteCategory", () => {
    expect(ok({ type: "deleteCategory", id: "c1" }, state())).toBe(true);
    expect(ok({ type: "deleteCategory", id: "c1" }, state({ categories: [category()] }))).toBe(false);
    expect(ok({ type: "deleteCategory", id: "c1" }, state({ categories: [category({ id: "c2" })] }))).toBe(true);
    expect(exp({ type: "deleteCategory", id: "c1" })).toMatchObject({ key: "deleteCategory:c1", label: "La suppression de la catégorie n'a pas été enregistrée." });
  });

  it("setCategoryColor : la teinte, ou aucune pour « auto »", () => {
    expect(ok({ type: "setCategoryColor", id: "c1", color: 120 }, state({ categories: [category({ color: 120 })] }))).toBe(true);
    expect(ok({ type: "setCategoryColor", id: "c1", color: 120 }, state({ categories: [category()] }))).toBe(false);
    expect(ok({ type: "setCategoryColor", id: "c1", color: null }, state({ categories: [category()] }))).toBe(true);
    expect(ok({ type: "setCategoryColor", id: "c1", color: null }, state({ categories: [category({ color: 5 })] }))).toBe(false);
    expect(ok({ type: "setCategoryColor", id: "c1", color: 0 }, state())).toBe(true);
    expect(ok({ type: "setCategoryColor", id: "c1", color: 120 }, state({ categories: [category({ id: "c0" }), category({ color: 120 })] }))).toBe(true);
    expect(ok({ type: "setCategoryColor", id: "c1", color: 120 }, state({ categories: [category({ id: "c0", color: 120 }), category()] }))).toBe(false);
    expect(exp({ type: "setCategoryColor", id: "c1", color: 1 })).toMatchObject({ key: "setCategoryColor:c1", label: "La couleur de la catégorie n'a pas été enregistrée." });
  });

  it("deleteHistoryEntry", () => {
    expect(ok({ type: "deleteHistoryEntry", key: "pommes" }, state())).toBe(true);
    expect(ok({ type: "deleteHistoryEntry", key: "pommes" }, state({ history: [entry()] }))).toBe(false);
    expect(ok({ type: "deleteHistoryEntry", key: "pommes" }, state({ history: [entry({ key: "poires" })] }))).toBe(true);
    expect(exp({ type: "deleteHistoryEntry", key: "pommes" })).toMatchObject({ key: "deleteHistoryEntry:pommes", label: "La suppression de la suggestion n'a pas été enregistrée." });
  });

  describe("updateHistoryEntry", () => {
    const upd = (fields: object): ClientMessage => ({ type: "updateHistoryEntry", key: "pommes", ...fields }) as ClientMessage;
    it("renommage : la nouvelle clé existe et l'ancienne a disparu", () => {
      expect(ok(upd({ label: " Poires " }), state({ history: [entry({ key: "poires", label: "Poires" })] }))).toBe(true);
      expect(ok(upd({ label: "Poires" }), state({ history: [entry()] }))).toBe(false);
      expect(ok(upd({ label: "Poires" }), state({ history: [entry(), entry({ key: "poires" })] }))).toBe(false);
      expect(ok(upd({ label: "Poires" }), state({ history: [entry({ key: "poires" }), entry({ key: "kiwi" })] }))).toBe(true);
      expect(ok(upd({ label: "Poires" }), state({ history: [entry({ key: "kiwi" })] }))).toBe(false);
    });
    it("même clé (changement de casse) : la suggestion existe toujours", () => {
      expect(ok(upd({ label: "POMMES" }), state({ history: [entry()] }))).toBe(true);
      expect(ok(upd({ label: "POMMES" }), state())).toBe(false);
    });
    it("catégorie : celle demandée (ou aucune si supprimée), sur l'ancienne ou la nouvelle clé", () => {
      expect(ok(upd({ categoryId: "c1" }), state({ history: [entry({ categoryId: "c1" })], categories: [category()] }))).toBe(true);
      expect(ok(upd({ categoryId: "c1" }), state({ history: [entry()], categories: [category()] }))).toBe(false);
      expect(ok(upd({ categoryId: "c1" }), state({ history: [entry()] }))).toBe(true);
      expect(ok(upd({ categoryId: null }), state({ history: [entry({ categoryId: "c1" })], categories: [category()] }))).toBe(false);
      expect(ok(upd({ categoryId: "c1" }), state())).toBe(true);
      expect(ok(upd({ categoryId: "c1" }), state({ history: [entry({ key: "", categoryId: "c1" }), entry()], categories: [category()] }))).toBe(false);
      expect(ok(upd({ categoryId: "c1" }), state({ history: [entry({ key: "kiwi" }), entry({ categoryId: "c1" })], categories: [category()] }))).toBe(true);
      expect(ok(upd({ label: "Poires", categoryId: "c1" }), state({ history: [entry({ key: "poires", categoryId: "c1" })], categories: [category()] }))).toBe(true);
      expect(ok(upd({ label: "Poires", categoryId: "c1" }), state({ history: [entry({ key: "poires" })], categories: [category()] }))).toBe(false);
    });
    it("sans champ ni libellé, rien à attendre ; clés et libellés", () => {
      expect(exp(upd({}))).toBeNull();
      expect(exp(upd({ label: "  " }))).toBeNull();
      expect(exp(upd({ label: "Poires" }))).toMatchObject({ key: "updateHistoryEntry:pommes:label", label: "« Poires » n'a pas été enregistré comme nom de la suggestion." });
      expect(exp(upd({ categoryId: null }))).toMatchObject({ key: "updateHistoryEntry:pommes:categoryId", label: "La modification de la suggestion n'a pas été enregistrée." });
      expect(exp(upd({ label: "Poires", categoryId: null }))).toMatchObject({ key: "updateHistoryEntry:pommes:label+categoryId", label: "La modification de la suggestion n'a pas été enregistrée." });
    });
  });

  describe("toggleFavoriteHistoryEntry", () => {
    const msg: ClientMessage = { type: "toggleFavoriteHistoryEntry", key: "pommes" };
    it("le favori a basculé par rapport à l'état de départ", () => {
      const before = state({ history: [entry()] });
      expect(ok(msg, state({ history: [entry({ favorite: true })] }), before)).toBe(true);
      expect(ok(msg, state({ history: [entry()] }), before)).toBe(false);
      const fav = state({ history: [entry({ favorite: true })] });
      expect(ok(msg, state({ history: [entry({ favorite: false })] }), fav)).toBe(true);
      expect(ok(msg, state({ history: [entry()] }), fav)).toBe(true);
      expect(ok(msg, fav, fav)).toBe(false);
    });
    it("une suggestion supprimée entre-temps = confirmé ; sans état de départ ou suggestion inconnue, rien à attendre", () => {
      expect(ok(msg, state(), state({ history: [entry()] }))).toBe(true);
      expect(ok(msg, state({ history: [entry({ key: "kiwi", favorite: true }), entry()] }), state({ history: [entry({ key: "kiwi", favorite: true }), entry()] }))).toBe(false);
      expect(exp(msg, null)).toBeNull();
      expect(exp(msg, state())).toBeNull();
      expect(exp(msg, state({ history: [entry()] }))).toMatchObject({ key: "toggleFavoriteHistoryEntry:pommes", label: "Le favori n'a pas été enregistré." });
    });
  });

  it("restoreItems, restoreCategory et restoreHistoryEntry : revenus", () => {
    const msg: ClientMessage = { type: "restoreItems", items: [item(), item({ id: "i2" })] };
    expect(ok(msg, state({ items: [item(), item({ id: "i2" })] }))).toBe(true);
    expect(ok(msg, state({ items: [item()] }))).toBe(false);
    expect(ok(msg, state({ items: [item({ id: "i2" })] }))).toBe(false);
    expect(ok(msg, state({ items: [item({ id: "i3" })] }))).toBe(false);
    const cmsg: ClientMessage = { type: "restoreCategory", category: category(), itemIds: ["i1"] };
    expect(ok(cmsg, state({ categories: [category()] }))).toBe(true);
    expect(ok(cmsg, state({ categories: [category({ id: "c2" })] }))).toBe(false);
    expect(ok(cmsg, state())).toBe(false);
    const hmsg: ClientMessage = { type: "restoreHistoryEntry", entry: entry() };
    expect(ok(hmsg, state({ history: [entry()] }))).toBe(true);
    expect(ok(hmsg, state({ history: [entry({ key: "kiwi" })] }))).toBe(false);
    expect(ok(hmsg, state())).toBe(false);
    const label = "L'annulation de la suppression n'a pas été enregistrée.";
    expect(exp(msg)).toMatchObject({ key: "restoreItems:i1,i2", label });
    expect(exp(cmsg)).toMatchObject({ key: "restoreCategory:c1", label });
    expect(exp(hmsg)).toMatchObject({ key: "restoreHistoryEntry:pommes", label });
  });
});
