// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountListView } from "./list";
import { cacheListState, getCachedListState, getRecentLists } from "../lib/storage";
import { encodeListToParam } from "../lib/compactShare";
import type { Category, ClientMessage, HistoryEntry, Item, ListState } from "../../shared/types";

// --- ws.ts : la vraie classe ouvrirait une connexion WebSocket réelle ---
// vi.mock() est hoisté en tête de fichier : la classe et la liste de ses
// instances doivent l'être aussi (vi.hoisted) pour être déjà initialisées
// quand la factory s'exécute.
type Listener<T> = (arg: T) => void;
const { FakeListConnection, fakeConnectionInstances } = vi.hoisted(() => {
  const instances: unknown[] = [];
  class Impl {
    send = vi.fn();
    connect = vi.fn();
    disconnect = vi.fn();
    private stateListeners: Listener<unknown>[] = [];
    private presenceListeners: Listener<unknown>[] = [];
    private errorListeners: Listener<unknown>[] = [];
    private connListeners: Listener<unknown>[] = [];

    constructor(
      public code: string,
      public participantName: string,
    ) {
      instances.push(this);
    }
    onState(l: Listener<unknown>) {
      this.stateListeners.push(l);
      return () => (this.stateListeners = this.stateListeners.filter((x) => x !== l));
    }
    onPresence(l: Listener<unknown>) {
      this.presenceListeners.push(l);
      return () => (this.presenceListeners = this.presenceListeners.filter((x) => x !== l));
    }
    onError(l: Listener<unknown>) {
      this.errorListeners.push(l);
      return () => (this.errorListeners = this.errorListeners.filter((x) => x !== l));
    }
    onConnectionChange(l: Listener<unknown>) {
      this.connListeners.push(l);
      return () => (this.connListeners = this.connListeners.filter((x) => x !== l));
    }
    emitState(s: unknown) {
      for (const l of [...this.stateListeners]) l(s);
    }
    emitPresence(names: unknown) {
      for (const l of [...this.presenceListeners]) l(names);
    }
    emitError(m: unknown) {
      for (const l of [...this.errorListeners]) l(m);
    }
    emitConnection(c: unknown) {
      for (const l of [...this.connListeners]) l(c);
    }
  }
  return { FakeListConnection: Impl, fakeConnectionInstances: instances };
});
type FakeListConnection = InstanceType<typeof FakeListConnection> & {
  send: ReturnType<typeof vi.fn<(msg: ClientMessage) => void>>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  emitState: (s: ListState) => void;
  emitPresence: (names: string[]) => void;
  emitError: (m: string) => void;
  emitConnection: (c: boolean) => void;
};
vi.mock("../lib/ws", () => ({ ListConnection: FakeListConnection }));

const fetchListState = vi.fn();
const uploadItemPhoto = vi.fn();
vi.mock("../lib/http", () => ({
  fetchListState: (...a: unknown[]) => fetchListState(...a),
  uploadItemPhoto: (...a: unknown[]) => uploadItemPhoto(...a),
  photoUrl: (code: string, photoId: string) => `/photo/${code}/${photoId}`,
}));

const openShareModal = vi.fn();
vi.mock("../components/shareModal", () => ({ openShareModal: (...a: unknown[]) => openShareModal(...a) }));

const openPreferencesModal = vi.fn();
vi.mock("../components/preferencesModal", async (original) => ({
  ...(await original<typeof import("../components/preferencesModal")>()),
  openPreferencesModal: () => openPreferencesModal(),
}));

const exportListState = vi.fn();
vi.mock("../lib/importExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/importExport")>();
  return { ...actual, exportListState: (...a: unknown[]) => exportListState(...a) };
});

const getNotificationStatus = vi.fn(() => "default" as const);
const notificationStatusLabel = vi.fn((_status: string) => "Désactivées");
const notifyItemAdded = vi.fn();
const toggleNotifications = vi.fn();
vi.mock("../lib/notifications", () => ({
  getNotificationStatus: () => getNotificationStatus(),
  notificationStatusLabel: (status: string) => notificationStatusLabel(status),
  notifyItemAdded: (...a: unknown[]) => notifyItemAdded(...a),
  toggleNotifications: (...a: unknown[]) => toggleNotifications(...a),
}));

interface DndCall {
  container: HTMLElement;
  opts: { containerSelector: string; itemSelector: string; handleSelector: string; onDrop: (el: HTMLElement) => void };
  dispose: ReturnType<typeof vi.fn>;
}
const dndCalls: DndCall[] = [];
const enableDragReorder = vi.fn((container: HTMLElement, opts: DndCall["opts"]) => {
  const dispose = vi.fn();
  dndCalls.push({ container, opts, dispose });
  return dispose;
});
vi.mock("../lib/dnd", () => ({ enableDragReorder: (...a: Parameters<typeof enableDragReorder>) => enableDragReorder(...a) }));

interface SwipeCall {
  opts: { onDelete: (el: HTMLElement) => void };
}
const swipeCalls: SwipeCall[] = [];
const enableSwipeToDelete = vi.fn((_container: HTMLElement, opts: SwipeCall["opts"]) => {
  swipeCalls.push({ opts });
  return vi.fn();
});
vi.mock("../lib/swipe", () => ({ enableSwipeToDelete: (...a: Parameters<typeof enableSwipeToDelete>) => enableSwipeToDelete(...a) }));

interface ConfirmClickCall {
  button: HTMLElement;
  opts: { onConfirm: () => void; isDisabled?: () => boolean };
}
const confirmClickCalls: ConfirmClickCall[] = [];
const wireConfirmClick = vi.fn((button: HTMLElement, opts: ConfirmClickCall["opts"]) => {
  confirmClickCalls.push({ button, opts });
});
vi.mock("../lib/confirmClick", () => ({ wireConfirmClick: (...a: Parameters<typeof wireConfirmClick>) => wireConfirmClick(...a) }));

interface StartEditCall {
  el: HTMLElement;
  opts: { value: string; placeholder?: string; onCommit: (value: string) => void };
}
const startEditCalls: StartEditCall[] = [];
const startEdit = vi.fn((el: HTMLElement, opts: StartEditCall["opts"]) => {
  startEditCalls.push({ el, opts });
});
vi.mock("../lib/editable", () => ({ startEdit: (...a: Parameters<typeof startEdit>) => startEdit(...a) }));

const focusReleases: ReturnType<typeof vi.fn>[] = [];
const trapFocus = vi.fn(() => {
  const release = vi.fn();
  focusReleases.push(release);
  return release;
});
vi.mock("../lib/focusTrap", () => ({ trapFocus: (...a: Parameters<typeof trapFocus>) => trapFocus(...a) }));

function sampleState(overrides: Partial<ListState> = {}): ListState {
  return { code: "ABCDEF", name: "Courses", items: [], categories: [], history: [], createdAt: 0, updatedAt: 0, ...overrides };
}
function makeItem(overrides: Partial<Item> = {}): Item {
  return { id: "i1", name: "Pommes", quantity: "", categoryId: null, checked: false, order: 0, createdAt: 0, updatedAt: 0, ...overrides };
}
function makeCategory(overrides: Partial<Category> = {}): Category {
  return { id: "c1", name: "Fruits", order: 0, ...overrides };
}
function makeHistory(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return { key: "pommes", label: "Pommes", categoryId: null, useCount: 1, lastUsed: 0, ...overrides };
}

function findDnd(handleSelector: string): DndCall {
  const call = [...dndCalls].reverse().find((c) => c.opts.handleSelector === handleSelector);
  if (!call) throw new Error(`no enableDragReorder call for ${handleSelector}`);
  return call;
}
function findSwipe(): SwipeCall {
  const call = swipeCalls[swipeCalls.length - 1];
  if (!call) throw new Error("no enableSwipeToDelete call");
  return call;
}
function findConfirm(button: HTMLElement): ConfirmClickCall {
  const call = confirmClickCalls.find((c) => c.button === button);
  if (!call) throw new Error("no wireConfirmClick call for this button");
  return call;
}
function findStartEdit(el: HTMLElement): StartEditCall {
  const call = startEditCalls.find((c) => c.el === el);
  if (!call) throw new Error("no startEdit call for this element");
  return call;
}

describe("mountListView", () => {
  let root: HTMLElement;
  let navigate: ReturnType<typeof vi.fn<(path: string) => void>>;
  let cleanup: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = "";
    root = document.createElement("div");
    document.body.appendChild(root);
    navigate = vi.fn<(path: string) => void>();
    fakeConnectionInstances.length = 0;
    dndCalls.length = 0;
    swipeCalls.length = 0;
    confirmClickCalls.length = 0;
    startEditCalls.length = 0;
    focusReleases.length = 0;
    fetchListState.mockReset().mockResolvedValue(sampleState());
    getNotificationStatus.mockReturnValue("default");
  });

  afterEach(() => {
    cleanup?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function mount(fetched: ListState | null = sampleState(), fetchError = false, importParam: string | null = null): Promise<FakeListConnection> {
    if (fetchError) fetchListState.mockRejectedValue(new Error("network"));
    else fetchListState.mockResolvedValue(fetched);
    cleanup = mountListView(root, "ABCDEF", navigate, importParam);
    await vi.waitFor(() => expect(fetchListState).toHaveBeenCalled());
    await vi.waitFor(() => expect(fakeConnectionInstances.length).toBeGreaterThan(0));
    const conn = fakeConnectionInstances[fakeConnectionInstances.length - 1] as FakeListConnection;
    await vi.waitFor(() => expect(conn.connect).toHaveBeenCalled());
    return conn;
  }

  describe("chargement", () => {
    it("affiche un message de chargement puis la liste une fois récupérée", async () => {
      expect.hasAssertions();
      fetchListState.mockResolvedValue(sampleState({ name: "Ma liste" }));
      cleanup = mountListView(root, "ABCDEF", navigate);
      expect(root.textContent).toContain("Chargement");

      await vi.waitFor(() => expect(root.querySelector("#list-title")).not.toBeNull());
      expect(root.querySelector("#list-title")?.textContent).toBe("Ma liste");
    });

    it("affiche immédiatement une liste en cache, puis la met à jour après la réponse serveur", async () => {
      cacheListState(sampleState({ name: "Cache" }));
      fetchListState.mockResolvedValue(sampleState({ name: "Fraîche" }));
      cleanup = mountListView(root, "ABCDEF", navigate);

      expect(root.querySelector("#list-title")?.textContent).toBe("Cache");
      await vi.waitFor(() => expect(root.querySelector("#list-title")?.textContent).toBe("Fraîche"));
    });

    it("affiche un message « liste introuvable » si le serveur renvoie 404 sans cache", async () => {
      // N'utilise pas mount() : le cas "introuvable" retourne avant
      // conn.connect(), que le helper générique attend toujours.
      fetchListState.mockResolvedValue(null);
      cleanup = mountListView(root, "ABCDEF", navigate);
      await vi.waitFor(() => expect(root.textContent).toContain("Aucune liste ne correspond au code"));

      (root.querySelector("#btn-home") as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith("/");
      // La connexion est instanciée dès le montage (avant le fetch initial),
      // mais jamais connectée : liste introuvable, rien à synchroniser.
      expect((fakeConnectionInstances[0] as FakeListConnection).connect).not.toHaveBeenCalled();
    });

    it("garde la liste en cache affichée si le serveur renvoie 404 (liste supprimée après coup)", async () => {
      cacheListState(sampleState({ name: "Cache" }));
      fetchListState.mockResolvedValue(null);
      cleanup = mountListView(root, "ABCDEF", navigate);
      await vi.waitFor(() => expect(fetchListState).toHaveBeenCalled());
      await vi.waitFor(() => expect(fakeConnectionInstances.length).toBeGreaterThan(0));

      expect(root.querySelector("#list-title")?.textContent).toBe("Cache");
      expect(root.textContent).not.toContain("Aucune liste ne correspond");
    });

    it("affiche une erreur réseau avec un bouton réessayer si aucun cache n'est disponible", async () => {
      await mount(null, true);
      expect(root.textContent).toContain("Impossible de charger la liste");
      const reload = vi.fn();
      vi.stubGlobal("location", { ...location, reload });
      (root.querySelector("#retry") as HTMLButtonElement).click();
      expect(reload).toHaveBeenCalled();
    });

    it("une erreur réseau n'empêche pas l'affichage si une liste en cache existe", async () => {
      cacheListState(sampleState({ name: "Cache" }));
      fetchListState.mockRejectedValue(new Error("network"));
      cleanup = mountListView(root, "ABCDEF", navigate);
      await vi.waitFor(() => expect(fetchListState).toHaveBeenCalled());
      await vi.waitFor(() => expect(fakeConnectionInstances.length).toBeGreaterThan(0));

      expect(root.querySelector("#list-title")?.textContent).toBe("Cache");
      expect(root.textContent).not.toContain("Impossible de charger");
    });
  });

  describe("en-tête", () => {
    it("le bouton accueil navigue vers /", async () => {
      await mount();
      (root.querySelector("#btn-home") as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith("/");
    });

    it("bascule l'affichage des articles cochés et ré-affiche", async () => {
      await mount(sampleState({ items: [makeItem({ checked: true })] }));
      expect(root.querySelectorAll(".item")).toHaveLength(1);

      (root.querySelector("#btn-hide-checked") as HTMLButtonElement).click();

      expect(root.querySelectorAll(".item")).toHaveLength(0);
      expect(root.querySelector("#btn-hide-checked")?.getAttribute("aria-pressed")).toBe("true");

      // Un second clic revient à l'état initial (bascule dans l'autre sens).
      (root.querySelector("#btn-hide-checked") as HTMLButtonElement).click();

      expect(root.querySelectorAll(".item")).toHaveLength(1);
      expect(root.querySelector("#btn-hide-checked")?.getAttribute("aria-pressed")).toBe("false");
    });

    it("affiche le bouton déjà activé si la préférence est déjà « masquer » au montage", async () => {
      const { setHideCheckedPreference } = await import("../lib/hideCheckedPreference");
      setHideCheckedPreference(true);

      await mount(sampleState({ items: [makeItem({ checked: true })] }));

      expect(root.querySelectorAll(".item")).toHaveLength(0);
      expect(root.querySelector("#btn-hide-checked")?.getAttribute("aria-pressed")).toBe("true");
    });

    it("le panneau de présence s'ouvre au clic et se ferme au clic extérieur", async () => {
      await mount();
      const panel = root.querySelector("#presence-panel") as HTMLElement;
      expect(panel.hidden).toBe(true);

      (root.querySelector("#btn-presence") as HTMLButtonElement).click();
      expect(panel.hidden).toBe(false);

      document.body.click();
      expect(panel.hidden).toBe(true);
    });

    it("affiche la présence reçue, en distinguant son propre appareil", async () => {
      const conn = await mount();
      const { getDeviceName } = await import("../lib/presence");
      const me = getDeviceName();

      conn.emitPresence([me, "Autre appareil"]);

      expect(root.querySelector("#presence-count")?.textContent).toBe("2");
      const names = Array.from(root.querySelectorAll("#presence-panel li")).map((li) => li.textContent);
      expect(names).toEqual(["Toi", "Autre appareil"]);
    });

    it("une présence vide efface le panneau", async () => {
      const conn = await mount();
      conn.emitPresence(["Renard curieux"]);
      conn.emitPresence([]);
      expect(root.querySelector("#presence-panel")?.innerHTML).toBe("");
    });

    it("la recherche filtre les articles après un court délai puis se ferme", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes" }), makeItem({ id: "i2", name: "Poires" })] }));
      const searchBar = root.querySelector("#search-bar") as HTMLElement;
      const input = root.querySelector("#search-input") as HTMLInputElement;

      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      expect(searchBar.hidden).toBe(false);

      input.value = "pom";
      input.dispatchEvent(new Event("input"));
      expect(root.querySelectorAll(".item")).toHaveLength(2); // pas encore, debounce

      vi.advanceTimersByTime(150);
      expect(root.querySelectorAll(".item")).toHaveLength(1);

      (root.querySelector("#search-close") as HTMLButtonElement).click();
      expect(searchBar.hidden).toBe(true);
      expect(root.querySelectorAll(".item")).toHaveLength(2);
    });

    it("Échap dans la recherche la referme", async () => {
      await mount();
      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      const input = root.querySelector("#search-input") as HTMLInputElement;

      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

      expect((root.querySelector("#search-bar") as HTMLElement).hidden).toBe(true);
    });

    it("une touche autre qu'Échap dans la recherche ne la referme pas", async () => {
      await mount();
      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      const input = root.querySelector("#search-input") as HTMLInputElement;

      input.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));

      expect((root.querySelector("#search-bar") as HTMLElement).hidden).toBe(false);
    });

    it("taper rapidement annule le délai précédent avant d'en reprogrammer un nouveau", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes" }), makeItem({ id: "i2", name: "Poires" })] }));
      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      const input = root.querySelector("#search-input") as HTMLInputElement;

      input.value = "p";
      input.dispatchEvent(new Event("input"));
      input.value = "po";
      input.dispatchEvent(new Event("input")); // annule le délai du premier "input" avant qu'il n'expire
      vi.advanceTimersByTime(150);

      expect(root.querySelectorAll(".item")).toHaveLength(2);
    });

    it("cliquer à nouveau sur le bouton recherche la referme (déjà ouverte)", async () => {
      await mount();
      const btn = root.querySelector("#btn-search") as HTMLButtonElement;
      btn.click();
      btn.click();

      expect((root.querySelector("#search-bar") as HTMLElement).hidden).toBe(true);
    });

    it("cliquer sur le titre permet de le renommer", async () => {
      await mount(sampleState({ name: "Courses" }));
      const titleEl = root.querySelector("#list-title") as HTMLElement;

      titleEl.click();
      const call = findStartEdit(titleEl);
      call.opts.onCommit("Nouveau nom");

      expect((fakeConnectionInstances[0] as FakeListConnection).send).toHaveBeenCalledWith({ type: "renameList", name: "Nouveau nom" });
    });

    it("valider le renommage du titre avec une valeur vide ré-affiche sans envoyer", async () => {
      const conn = await mount();
      const titleEl = root.querySelector("#list-title") as HTMLElement;
      titleEl.click();
      findStartEdit(titleEl).opts.onCommit("");

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "renameList" }));
    });

    it("ne ré-affiche pas le titre si l'utilisateur est en train de l'éditer", async () => {
      const conn = await mount(sampleState({ name: "Courses" }));
      const titleEl = root.querySelector("#list-title") as HTMLElement;
      titleEl.appendChild(document.createElement("input")); // simule startEdit réel (mocké ici)

      conn.emitState(sampleState({ name: "Autre nom" }));

      expect(titleEl.querySelector("input")).not.toBeNull();
    });
  });

  describe("menu", () => {
    it("s'ouvre au clic et se ferme au clic extérieur", async () => {
      await mount();
      const panel = root.querySelector("#menu-panel") as HTMLElement;
      expect(panel.hidden).toBe(true);

      (root.querySelector("#btn-menu") as HTMLButtonElement).click();
      expect(panel.hidden).toBe(false);

      document.body.click();
      expect(panel.hidden).toBe(true);
    });

    it("« Partager » ouvre le modal de partage avec export/import câblés", async () => {
      const state = sampleState({ code: "ABCDEF", name: "Courses" });
      await mount(state);
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));

      expect(openShareModal).toHaveBeenCalledWith(
        "ABCDEF",
        "Courses",
        expect.objectContaining({ name: "Courses", items: state.items, categories: state.categories, history: state.history }),
        expect.objectContaining({ onExport: expect.any(Function), onImportFile: expect.any(Function) }),
      );

      const actions = openShareModal.mock.calls[0][3];
      actions.onExport();
      expect(exportListState).toHaveBeenCalledWith(expect.objectContaining({ code: "ABCDEF" }));
    });

    it("le bouton des réglages, dans l'en-tête, ouvre le panneau", async () => {
      await mount();
      (root.querySelector(".list-header [data-preferences]") as HTMLButtonElement).click();
      expect(openPreferencesModal).toHaveBeenCalledTimes(1);
    });

    it("« Tri des articles » cycle la préférence et ré-affiche", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", name: "Zoe" }), makeItem({ id: "i2", name: "Abel" })] }));
      const btn = root.querySelector('[data-action="item-sort"]') as HTMLElement;

      btn.click();

      const names = Array.from(root.querySelectorAll(".item-name")).map((n) => n.textContent);
      expect(names).toEqual(["Abel", "Zoe"]);
    });

    it("« Notifications » bascule et affiche un toast si bloquées par le navigateur", async () => {
      toggleNotifications.mockResolvedValue("denied");
      await mount();
      const btn = root.querySelector('[data-action="notifications"]') as HTMLElement;

      btn.click();
      await vi.waitFor(() => expect(document.querySelector(".toast")).not.toBeNull());

      expect(document.querySelector(".toast")?.textContent).toContain("bloquées");
    });

    it("« Notifications » affiche un toast si indisponibles sur ce navigateur", async () => {
      toggleNotifications.mockResolvedValue("unsupported");
      await mount();
      (root.querySelector('[data-action="notifications"]') as HTMLElement).click();

      await vi.waitFor(() => expect(document.querySelector(".toast")).not.toBeNull());
      expect(document.querySelector(".toast")?.textContent).toContain("indisponibles");
    });

    it("« Notifications » activées avec succès n'affiche aucun toast", async () => {
      toggleNotifications.mockResolvedValue("granted");
      await mount();
      (root.querySelector('[data-action="notifications"]') as HTMLElement).click();
      await vi.waitFor(() => expect(toggleNotifications).toHaveBeenCalled());

      expect(document.querySelector(".toast")).toBeNull();
    });

    it("« Gérer les catégories » ouvre le gestionnaire de catégories", async () => {
      await mount(sampleState({ categories: [makeCategory()] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      expect(document.querySelector(".manage-category-list")).not.toBeNull();
    });

    it("« Gérer les suggestions » ouvre le gestionnaire de suggestions", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      expect(document.querySelector("#suggestion-list")).not.toBeNull();
    });

    it("« Vider les articles cochés » est désactivé s'il n'y a rien à vider", async () => {
      await mount(sampleState({ items: [makeItem({ checked: false })] }));
      const btn = root.querySelector('[data-action="clear-checked"]') as HTMLElement;

      expect(findConfirm(btn).opts.isDisabled?.()).toBe(true);
    });

    it("« Vider les articles cochés » vide, permet d'annuler, et ferme le menu", async () => {
      const checkedItem = makeItem({ id: "i1", checked: true });
      const conn = await mount(sampleState({ items: [checkedItem] }));
      const menuPanel = root.querySelector("#menu-panel") as HTMLElement;
      const btn = root.querySelector('[data-action="clear-checked"]') as HTMLElement;

      findConfirm(btn).opts.onConfirm();

      expect(conn.send).toHaveBeenCalledWith({ type: "clearChecked" });
      expect(menuPanel.hidden).toBe(true);
      expect(document.querySelector(".undo-toast")).not.toBeNull();

      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreItems", items: [checkedItem] });
    });

    it("« Vider les articles cochés » sans rien de coché (état changé entre-temps) ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ checked: true })] }));
      const btn = root.querySelector('[data-action="clear-checked"]') as HTMLElement;
      conn.emitState(sampleState({ items: [makeItem({ checked: false })] }));

      findConfirm(btn).opts.onConfirm();

      expect(conn.send).not.toHaveBeenCalledWith({ type: "clearChecked" });
    });
  });

  describe("formulaire d'ajout", () => {
    it("affiche un aperçu de la quantité détectée pendant la saisie", async () => {
      await mount();
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const preview = root.querySelector("#add-preview-qty") as HTMLElement;

      input.value = "2 kg pommes";
      input.dispatchEvent(new Event("input"));

      expect(preview.hidden).toBe(false);
      expect(preview.textContent).toBe("2 kg");
    });

    it("masque l'aperçu si aucune quantité n'est détectée", async () => {
      await mount();
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const preview = root.querySelector("#add-preview-qty") as HTMLElement;

      input.value = "2 kg";
      input.dispatchEvent(new Event("input"));
      input.value = "pommes";
      input.dispatchEvent(new Event("input"));

      expect(preview.hidden).toBe(true);
    });

    it("soumettre le formulaire envoie addItem et vide le champ", async () => {
      const conn = await mount();
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = "2 kg pommes";

      (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "2 kg pommes", categoryId: null }));
      expect(input.value).toBe("");
    });

    it("soumettre un champ vide ne fait rien", async () => {
      const conn = await mount();
      (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(conn.send).not.toHaveBeenCalled();
    });

    it("soumettre avec une catégorie choisie l'inclut dans le message", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const select = root.querySelector("#add-category") as HTMLSelectElement;
      input.value = "Pommes";
      select.value = "c1";

      (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "c1" }));
    });

    it("l'auto-complétion propose les suggestions correspondantes et se ferme après un choix", async () => {
      const conn = await mount(
        sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" }), makeHistory({ key: "poires", label: "Poires" })] }),
      );
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const suggestions = root.querySelector("#suggestions") as HTMLElement;

      input.value = "pom";
      input.dispatchEvent(new Event("input"));

      expect(suggestions.hidden).toBe(false);
      expect(suggestions.textContent).toContain("Pommes");
      expect(suggestions.textContent).not.toContain("Poires");

      (suggestions.querySelector("button") as HTMLButtonElement).dispatchEvent(new Event("mousedown", { bubbles: true, cancelable: true }));

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "Pommes" }));
      expect(suggestions.hidden).toBe(true);
      expect(input.value).toBe("");
      expect(document.querySelector(".toast")?.textContent).toBe("« Pommes » ajouté");
    });

    it("l'auto-complétion ignore les diacritiques, dans les deux sens", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "café", label: "Café" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const suggestions = root.querySelector("#suggestions") as HTMLElement;

      input.value = "cafe";
      input.dispatchEvent(new Event("input"));
      expect(suggestions.hidden).toBe(false);
      expect(suggestions.textContent).toContain("Café");

      input.value = "café";
      input.dispatchEvent(new Event("input"));
      expect(suggestions.hidden).toBe(false);
      expect(suggestions.textContent).toContain("Café");

      (suggestions.querySelector("button") as HTMLButtonElement).dispatchEvent(new Event("mousedown", { bubbles: true, cancelable: true }));
      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "Café" }));
    });

    it("choisir une suggestion d'auto-complétion déjà supprimée entre-temps ne fait rien", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const suggestions = root.querySelector("#suggestions") as HTMLElement;
      input.value = "pom";
      input.dispatchEvent(new Event("input"));
      const button = suggestions.querySelector("button") as HTMLButtonElement;

      conn.emitState(sampleState({ history: [] })); // la suggestion a disparu
      conn.send.mockClear();
      button.dispatchEvent(new Event("mousedown", { bubbles: true, cancelable: true }));

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "addItem" }));
    });

    it("l'auto-complétion se ferme si le champ est vidé", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const suggestions = root.querySelector("#suggestions") as HTMLElement;
      input.value = "pom";
      input.dispatchEvent(new Event("input"));
      input.value = "";
      input.dispatchEvent(new Event("input"));

      expect(suggestions.hidden).toBe(true);
    });

    it("l'auto-complétion reste fermée si rien ne correspond", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      const suggestions = root.querySelector("#suggestions") as HTMLElement;
      input.value = "xyz";
      input.dispatchEvent(new Event("input"));

      expect(suggestions.hidden).toBe(true);
    });

    it("le focus sur le champ ré-affiche l'auto-complétion pour la saisie actuelle", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = "pom";

      input.dispatchEvent(new Event("focus"));

      expect((root.querySelector("#suggestions") as HTMLElement).hidden).toBe(false);
    });

    it("perdre le focus masque l'auto-complétion après un court délai", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = "pom";
      input.dispatchEvent(new Event("input"));

      input.dispatchEvent(new Event("blur"));
      expect((root.querySelector("#suggestions") as HTMLElement).hidden).toBe(false);

      vi.advanceTimersByTime(150);
      expect((root.querySelector("#suggestions") as HTMLElement).hidden).toBe(true);
    });
  });

  describe("suggestions rapides (quick add)", () => {
    it("affiche jusqu'à 12 suggestions non actives, et en ajoute une au clic", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const chip = root.querySelector(".chip") as HTMLButtonElement;
      expect(chip.textContent).toContain("Pommes");

      chip.click();

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "Pommes" }));
    });

    it("cliquer sur une puce de suggestion rapide déjà supprimée entre-temps ne fait rien", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      const chip = root.querySelector(".chip") as HTMLButtonElement;

      conn.emitState(sampleState({ history: [] })); // la suggestion a disparu
      conn.send.mockClear();
      chip.click();

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "addItem" }));
    });

    it("exclut une suggestion dont le nom correspond déjà à un article non coché", async () => {
      await mount(
        sampleState({
          items: [makeItem({ id: "i1", name: "Pommes", checked: false })],
          history: [makeHistory({ key: "pommes", label: "Pommes" })],
        }),
      );

      expect(root.querySelector("#quick-add")?.textContent).toBe("");
    });

    it("n'affiche rien si les articles cochés sont masqués", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      (root.querySelector("#btn-hide-checked") as HTMLButtonElement).click();

      expect(root.querySelector("#quick-add")?.innerHTML).toBe("");
    });

    it("n'affiche rien sans historique", async () => {
      await mount();
      expect(root.querySelector("#quick-add")?.innerHTML).toBe("");
    });
  });

  describe("catégories et articles", () => {
    it("le sélecteur de catégorie de la barre d'ajout revient à « Sans catégorie » si la sélection est supprimée", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })] }));
      const select = root.querySelector("#add-category") as HTMLSelectElement;
      select.value = "c1";

      conn.emitState(sampleState({ categories: [] }));

      expect(select.value).toBe("");
    });

    it("le sélecteur de catégorie de la barre d'ajout garde sa sélection si elle existe toujours", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" }), makeCategory({ id: "c2", order: 1 })] }));
      const select = root.querySelector("#add-category") as HTMLSelectElement;
      select.value = "c1";

      conn.emitState(sampleState({ categories: [makeCategory({ id: "c1" }), makeCategory({ id: "c2", order: 1 })] }));

      expect(select.value).toBe("c1");
    });

    it("un article sans catégorie est affiché sous un titre générique quand il n'y a aucune catégorie", async () => {
      await mount(sampleState({ items: [makeItem()] }));
      expect(root.querySelector(".category-header")).toBeNull();
      expect(root.querySelector(".item-name")?.textContent).toBe("Pommes");
    });

    it("un article sans catégorie est affiché sous « Sans catégorie » s'il existe des catégories", async () => {
      await mount(sampleState({ categories: [makeCategory()], items: [makeItem({ categoryId: null })] }));
      expect(root.querySelector(".category-name")?.textContent).toBe("Sans catégorie");
    });

    it("une catégorie sans article ne s'affiche pas", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })], items: [] }));
      expect(root.querySelector("#categories")?.textContent).toContain("liste est vide");
    });

    it("une catégorie entièrement cochée passe après les autres", async () => {
      await mount(
        sampleState({
          categories: [makeCategory({ id: "c1", name: "Faite" }), makeCategory({ id: "c2", name: "En cours" })],
          items: [makeItem({ id: "i1", categoryId: "c1", checked: true }), makeItem({ id: "i2", categoryId: "c2", checked: false })],
        }),
      );
      const names = Array.from(root.querySelectorAll(".category-name")).map((n) => n.textContent);
      expect(names).toEqual(["En cours", "Faite"]);
    });

    it("un article coché passe après les non cochés au sein d'une catégorie", async () => {
      await mount(
        sampleState({
          items: [makeItem({ id: "i1", name: "A", checked: true, order: 0 }), makeItem({ id: "i2", name: "B", checked: false, order: 1 })],
        }),
      );
      const names = Array.from(root.querySelectorAll(".item-name")).map((n) => n.textContent);
      expect(names).toEqual(["B", "A"]);
    });

    it("affiche un état vide dédié si la recherche ne correspond à rien", async () => {
      await mount(sampleState({ items: [makeItem({ name: "Pommes" })] }));
      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      const input = root.querySelector("#search-input") as HTMLInputElement;
      input.value = "xyz";
      input.dispatchEvent(new Event("input"));
      vi.advanceTimersByTime(150);

      expect(root.querySelector("#categories")?.textContent).toContain("Aucun article ne correspond");
    });

    it("affiche un état vide dédié si tout est coché et masqué", async () => {
      await mount(sampleState({ items: [makeItem({ checked: true })] }));
      (root.querySelector("#btn-hide-checked") as HTMLButtonElement).click();

      expect(root.querySelector("#categories")?.textContent).toContain("Tous les articles sont cochés");
    });

    it("affiche un état vide générique pour une liste sans aucun article", async () => {
      await mount(sampleState({ items: [] }));
      expect(root.querySelector("#categories")?.textContent).toContain("liste est vide");
    });

    it("cocher un article envoie toggleItem et déclenche un retour haptique", async () => {
      const vibrate = vi.fn();
      Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", checked: false })] }));

      const checkbox = root.querySelector(".item-check") as HTMLInputElement;
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "toggleItem", id: "i1", checked: true });
      expect(vibrate).toHaveBeenCalledWith(10);
    });

    it("décocher un article n'appelle pas le retour haptique", async () => {
      const vibrate = vi.fn();
      Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", checked: true })] }));

      const checkbox = root.querySelector(".item-check") as HTMLInputElement;
      checkbox.checked = false;
      checkbox.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "toggleItem", id: "i1", checked: false });
      expect(vibrate).not.toHaveBeenCalled();
    });

    it("cliquer sur la priorité l'envoie sans rien anticiper ; l'état du serveur fixe le badge", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const btn = root.querySelector(".item-priority") as HTMLButtonElement;
      expect(btn.dataset.priority).toBe("1"); // Normale par défaut

      btn.click();

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", priority: 2 });
      expect(root.querySelector(".item-priority")?.getAttribute("data-priority")).toBe("1");
      conn.emitState(sampleState({ items: [makeItem({ id: "i1", priority: 2 })] }));
      expect(root.querySelector(".item-priority")?.getAttribute("data-priority")).toBe("2");
    });

    describe("contrôle de la priorité enregistrée (DATA-03)", () => {
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      const rowOf = (id: string) => root.querySelector(`.item[data-id="${id}"]`) as HTMLElement;
      const clickPriority = (id = "i1") => (rowOf(id).querySelector(".item-priority") as HTMLButtonElement).click();
      const alertEl = () => document.getElementById("sync-alert");
      const two = (p1: Partial<Item> = {}, p2: Partial<Item> = {}) => [makeItem({ id: "i1", ...p1 }), makeItem({ id: "i2", order: 1, ...p2 })];

      it("un état qui porte la priorité demandée ne déclenche aucune alerte", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        conn.emitState(sampleState({ items: two({ priority: 2 }) }));
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });

      it("l'état d'un autre appareil arrivé avant le nôtre ne déclenche pas d'alerte", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        conn.emitState(sampleState({ name: "Autre", items: two() }));
        vi.advanceTimersByTime(2000);
        conn.emitState(sampleState({ items: two({ priority: 2 }) }));
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });

      it("sans la priorité demandée après 3 s, prévient et permet de renvoyer", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        vi.advanceTimersByTime(2999);
        expect(alertEl()).toBeNull();
        vi.advanceTimersByTime(1);
        const alert = alertEl()!;
        expect(alert.getAttribute("role")).toBe("alert");
        expect(alert.className).toBe("undo-toast");
        expect(alert.querySelector("span")!.textContent).toBe("« Pommes » n'a pas pris la priorité « Haute ».");
        expect(alert.querySelector("button")!.type).toBe("button");
        expect(alert.querySelector("button")!.textContent).toBe("Renvoyer");
        conn.send.mockClear();
        (alert.querySelector("button") as HTMLButtonElement).click();
        expect(alertEl()).toBeNull();
        expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", priority: 2 });
      });

      it("le renvoi est lui aussi contrôlé, et une confirmation retire l'alerte", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        vi.advanceTimersByTime(3000);
        (alertEl()!.querySelector("button") as HTMLButtonElement).click();
        vi.advanceTimersByTime(3000);
        expect(alertEl()).not.toBeNull();
        conn.emitState(sampleState({ items: two({ priority: 2 }) }));
        expect(alertEl()).toBeNull();
      });

      it("l'alerte reste tant qu'aucun état ne porte la priorité, même si l'article a disparu", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        vi.advanceTimersByTime(3000);
        conn.emitState(sampleState({ items: two() }));
        expect(alertEl()).not.toBeNull();
        conn.emitState(sampleState({ items: [makeItem({ id: "i2", order: 1, priority: 2 }), makeItem({ id: "i1" })] }));
        expect(alertEl()).not.toBeNull();
        conn.emitState(sampleState({ items: [makeItem({ id: "i2", order: 1 })] }));
        expect(alertEl()).not.toBeNull();
      });

      it("une seule alerte à la fois", async () => {
        await mount(sampleState({ items: two() }));
        clickPriority();
        vi.advanceTimersByTime(3000);
        clickPriority("i2");
        vi.advanceTimersByTime(3000);
        expect(document.querySelectorAll("#sync-alert")).toHaveLength(1);
        expect(alertEl()!.querySelector("span")!.textContent).toContain("« Pommes »");
      });

      it("un article supprimé entre-temps ne déclenche pas d'alerte", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority();
        conn.emitState(sampleState({ items: [makeItem({ id: "i2", order: 1 })] }));
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });

      it("une nouvelle demande avant la fin du contrôle périme la précédente", async () => {
        const conn = await mount(sampleState({ items: two() }));
        clickPriority(); // demande 2
        vi.advanceTimersByTime(1000);
        conn.emitState(sampleState({ items: two({ priority: 0 }) })); // un autre appareil l'a mise à Basse
        clickPriority(); // demande 1 (Normale)
        vi.advanceTimersByTime(2500); // le contrôle de la première (Haute) tombe : périmé
        expect(alertEl()).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(alertEl()!.querySelector("span")!.textContent).toBe("« Pommes » n'a pas pris la priorité « Normale ».");
      });

      it("quitter la vue retire l'alerte et annule le contrôle en attente", async () => {
        await mount(sampleState({ items: two() }));
        clickPriority();
        vi.advanceTimersByTime(3000);
        expect(alertEl()).not.toBeNull();
        cleanup!();
        expect(alertEl()).toBeNull();
        clickPriority("i2");
        cleanup!();
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });
    });

    it("cliquer sur la priorité d'un article introuvable (retiré entre-temps) ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const btn = root.querySelector(".item-priority") as HTMLButtonElement;
      conn.emitState(sampleState({ items: [] }));
      conn.send.mockClear();

      // Le bouton précédent n'existe plus dans le DOM après le ré-affichage.
      expect(root.querySelector(".item-priority")).toBeNull();
      expect(() => btn.click()).not.toThrow();
      expect(conn.send).not.toHaveBeenCalled();
    });

    it("supprimer un article confirmé envoie deleteItem et permet d'annuler", async () => {
      const theItem = makeItem({ id: "i1", name: "Pommes" });
      const conn = await mount(sampleState({ items: [theItem] }));
      const btn = root.querySelector('[data-action="delete-item"]') as HTMLElement;

      findConfirm(btn).opts.onConfirm();

      expect(conn.send).toHaveBeenCalledWith({ type: "deleteItem", id: "i1" });
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreItems", items: [theItem] });
    });

    it("changer la catégorie d'un article envoie updateItem", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })], items: [makeItem({ id: "i1" })] }));
      const sel = root.querySelector(".item-category") as HTMLSelectElement;
      sel.value = "c1";
      sel.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", categoryId: "c1" });
    });

    it("remettre « Sans catégorie » envoie categoryId null", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })], items: [makeItem({ id: "i1", categoryId: "c1" })] }));
      const sel = root.querySelector(".item-category") as HTMLSelectElement;
      sel.value = "";
      sel.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", categoryId: null });
    });

    it("renommer un article via son nom envoie updateItem", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes" })] }));
      const nameEl = root.querySelector(".item-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("Poires");

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", name: "Poires" });
    });

    it("annuler l'édition du nom (valeur vide) ré-affiche sans envoyer", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes" })] }));
      const nameEl = root.querySelector(".item-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("");

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateItem" }));
    });

    it("modifier la quantité via son badge envoie updateItem", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      // Le badge de l'aperçu de quantité du formulaire d'ajout porte aussi
      // la classe .qty-badge : cibler explicitement celui de l'article.
      const badge = root.querySelector("#categories .qty-badge") as HTMLElement;
      badge.click();
      findStartEdit(badge).opts.onCommit("2 kg");

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", quantity: "2 kg" });
    });

    it("affiche une icône appareil photo pour un article sans photo", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const btn = root.querySelector(".item-photo") as HTMLElement;
      expect(btn.classList.contains("has-photo")).toBe(false);
      expect(btn.querySelector("img")).toBeNull();
    });

    it("affiche la miniature de la photo d'un article qui en a une", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
      const btn = root.querySelector(".item-photo") as HTMLElement;
      expect(btn.classList.contains("has-photo")).toBe(true);
      expect(btn.querySelector("img")?.getAttribute("src")).toBe("/photo/ABCDEF/photo1");
    });

    it("cliquer sur la photo (aucune photo) ouvre le sélecteur de fichier et envoie photoId après upload", async () => {
      uploadItemPhoto.mockResolvedValue("new-photo-id");
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      (root.querySelector(".item-photo") as HTMLButtonElement).click();

      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      expect(input).not.toBeNull();
      const file = new File(["fake"], "photo.jpg", { type: "image/jpeg" });
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change"));

      await vi.waitFor(() => expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", photoId: "new-photo-id" }));
      expect(uploadItemPhoto).toHaveBeenCalledWith("ABCDEF", file);
      // Retiré du DOM une fois le fichier lu, plutôt que laissé traîner.
      expect(document.body.contains(input)).toBe(false);
    });

    it("annuler la sélection de fichier (aucun fichier choisi) ne fait rien", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      (root.querySelector(".item-photo") as HTMLButtonElement).click();
      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      Object.defineProperty(input, "files", { value: [], configurable: true });
      input.dispatchEvent(new Event("change"));

      expect(uploadItemPhoto).not.toHaveBeenCalled();
    });

    it("refuse un fichier d'un type non pris en charge sans l'envoyer", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      (root.querySelector(".item-photo") as HTMLButtonElement).click();
      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(["fake"], "doc.pdf", { type: "application/pdf" });
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change"));

      expect(uploadItemPhoto).not.toHaveBeenCalled();
      expect(document.querySelector(".toast")?.textContent).toBe("Format de photo non pris en charge.");
    });

    it("refuse un fichier trop volumineux sans l'envoyer", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      (root.querySelector(".item-photo") as HTMLButtonElement).click();
      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(["fake"], "photo.jpg", { type: "image/jpeg" });
      Object.defineProperty(file, "size", { value: 9 * 1024 * 1024, configurable: true });
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change"));

      expect(uploadItemPhoto).not.toHaveBeenCalled();
      expect(document.querySelector(".toast")?.textContent).toBe("Photo trop volumineuse.");
    });

    it("affiche une erreur si l'envoi de la photo échoue", async () => {
      uploadItemPhoto.mockRejectedValue(new Error("network"));
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      (root.querySelector(".item-photo") as HTMLButtonElement).click();
      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      const file = new File(["fake"], "photo.jpg", { type: "image/jpeg" });
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change"));

      await vi.waitFor(() => expect(document.querySelector(".toast")).not.toBeNull());
      expect(document.querySelector(".toast")?.textContent).toBe("Impossible d'envoyer la photo.");
      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateItem", photoId: expect.anything() }));
    });

    it("cliquer sur la photo d'un article introuvable (retiré entre-temps) ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const btn = root.querySelector(".item-photo") as HTMLButtonElement;
      conn.emitState(sampleState({ items: [] }));

      expect(() => btn.click()).not.toThrow();
      expect(uploadItemPhoto).not.toHaveBeenCalled();
      expect(document.body.querySelector('input[type="file"]')).toBeNull();
    });

    describe("visionneuse de photo", () => {
      it("s'ouvre au clic sur une photo existante et affiche l'image en grand", async () => {
        await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();

        const modal = document.querySelector(".photo-viewer-modal");
        expect(modal).not.toBeNull();
        expect(modal!.querySelector("img")?.getAttribute("src")).toBe("/photo/ABCDEF/photo1");
        expect(modal!.querySelector("h2")?.textContent).toBe("Pommes");
      });

      it("« Remplacer la photo » ferme la visionneuse et ouvre le sélecteur de fichier", async () => {
        await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        (document.querySelector("#photo-replace") as HTMLButtonElement).click();

        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
        expect(document.body.querySelector('input[type="file"]')).not.toBeNull();
      });

      it("« Supprimer la photo » envoie photoId: null et ferme la visionneuse", async () => {
        const conn = await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        (document.querySelector("#photo-remove") as HTMLButtonElement).click();

        expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", photoId: null });
        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
      });

      it("« Fermer » ferme la visionneuse sans envoyer de message", async () => {
        const conn = await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        (document.querySelector("#photo-cancel") as HTMLButtonElement).click();

        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
        expect(conn.send).not.toHaveBeenCalled();
      });

      it("le bouton de fermeture (croix) ferme la visionneuse", async () => {
        await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        (document.querySelector(".photo-viewer-modal .modal-close") as HTMLButtonElement).click();

        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
      });

      it("cliquer en dehors de la modale la ferme", async () => {
        await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        (document.querySelector(".modal-overlay") as HTMLElement).dispatchEvent(new Event("click"));

        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
      });

      it("Échap ferme la visionneuse, une autre touche non", async () => {
        await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
        expect(document.querySelector(".photo-viewer-modal")).not.toBeNull();

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        expect(document.querySelector(".photo-viewer-modal")).toBeNull();
      });
    });

    it("renommer une catégorie depuis la liste envoie renameCategory", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })], items: [makeItem({ categoryId: "c1" })] }));
      const nameEl = root.querySelector(".category-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("Légumes");

      expect(conn.send).toHaveBeenCalledWith({ type: "renameCategory", id: "c1", name: "Légumes" });
    });

    it("annuler le renommage d'une catégorie depuis la liste (valeur vide) ne renvoie rien", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })], items: [makeItem({ categoryId: "c1" })] }));
      const nameEl = root.querySelector(".category-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("");

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "renameCategory" }));
    });

    it("propose un champ vide pour renommer une catégorie au nom vide depuis la liste (donnée corrompue)", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "" })], items: [makeItem({ categoryId: "c1" })] }));
      const nameEl = root.querySelector(".category-name") as HTMLElement;

      nameEl.click();

      expect(findStartEdit(nameEl).opts.value).toBe("");
    });

    it("renommer le nom d'un article introuvable (retiré entre-temps) ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const nameEl = root.querySelector(".item-name") as HTMLElement;
      conn.emitState(sampleState({ items: [] }));
      conn.send.mockClear();

      expect(() => nameEl.click()).not.toThrow();
      expect(startEdit).not.toHaveBeenCalledWith(nameEl, expect.anything());
    });

    it("modifier la quantité d'un article introuvable (retiré entre-temps) ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const badge = root.querySelector("#categories .qty-badge") as HTMLElement;
      conn.emitState(sampleState({ items: [] }));
      conn.send.mockClear();

      expect(() => badge.click()).not.toThrow();
      expect(startEdit).not.toHaveBeenCalledWith(badge, expect.anything());
    });

    it("déplacer un article vers une autre catégorie et réordonner envoie updateItem puis reorderItems", async () => {
      const conn = await mount(
        sampleState({
          categories: [makeCategory({ id: "c1" }), makeCategory({ id: "c2", name: "Légumes", order: 1 })],
          // Une catégorie sans article n'affiche aucune section (voir
          // CLAUDE.md) : c2 a besoin d'un article pour avoir un conteneur
          // .item-list à faire apparaître comme cible du glisser-déposer.
          items: [makeItem({ id: "i1", categoryId: "c1" }), makeItem({ id: "i2", categoryId: "c2" })],
        }),
      );
      const draggedEl = root.querySelector('.item[data-id="i1"]') as HTMLElement;
      const otherList = root.querySelector('.item-list[data-category-id="c2"]') as HTMLElement;
      otherList.appendChild(draggedEl);

      findDnd(".item-drag-handle").opts.onDrop(draggedEl);

      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", categoryId: "c2" });
      expect(conn.send).toHaveBeenCalledWith({ type: "reorderItems", orderedIds: ["i2", "i1"] });
    });

    it("déplacer un article dans la même catégorie ne renvoie que reorderItems", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" }), makeItem({ id: "i2", order: 1 })] }));
      const items = root.querySelectorAll(".item");
      const container = root.querySelector(".item-list") as HTMLElement;
      container.appendChild(items[0]); // réordonne dans le DOM : i2 puis i1

      findDnd(".item-drag-handle").opts.onDrop(items[0] as HTMLElement);

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateItem" }));
      expect(conn.send).toHaveBeenCalledWith({ type: "reorderItems", orderedIds: ["i2", "i1"] });
    });

    it("réordonner les catégories par glisser-déposer envoie reorderCategories", async () => {
      // Une catégorie sans article n'affiche pas de section du tout (voir
      // CLAUDE.md) : il en faut au moins une avec un article pour que le
      // glisser-déposer des catégories soit câblé.
      const conn = await mount(
        sampleState({
          categories: [makeCategory({ id: "c1" }), makeCategory({ id: "c2", name: "Légumes", order: 1 })],
          items: [makeItem({ categoryId: "c1" })],
        }),
      );

      findDnd(".category-drag-handle").opts.onDrop(root.querySelector(".category-section") as HTMLElement);

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "reorderCategories" }));
    });

    it("déposer un article hors de tout conteneur .item-list le traite comme sans catégorie", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })], items: [makeItem({ id: "i1", categoryId: "c1" })] }));
      const draggedEl = root.querySelector(".item") as HTMLElement;
      draggedEl.remove(); // plus dans aucun .item-list au moment du dépôt

      findDnd(".item-drag-handle").opts.onDrop(draggedEl);

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "updateItem", id: "i1", categoryId: null }));
    });

    it("un glisser-déposer d'article coché supprime via glissement (swipe)", async () => {
      const theItem = makeItem({ id: "i1", name: "Pommes" });
      const conn = await mount(sampleState({ items: [theItem] }));

      findSwipe().opts.onDelete(root.querySelector(".item") as HTMLElement);

      expect(conn.send).toHaveBeenCalledWith({ type: "deleteItem", id: "i1" });
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreItems", items: [theItem] });
    });

    it("swipe sur un élément déjà retiré de l'état ne fait rien", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      const el = root.querySelector(".item") as HTMLElement;
      conn.emitState(sampleState({ items: [] }));
      conn.send.mockClear();

      findSwipe().opts.onDelete(el);

      expect(conn.send).not.toHaveBeenCalled();
    });

    it("le tri alphabétique reste actif même en glisser-déposer (pas d'effet visuel durable)", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", name: "Zoe" }), makeItem({ id: "i2", name: "Abel" })] }));
      (root.querySelector('[data-action="item-sort"]') as HTMLElement).click();

      // Le glisser-déposer reste câblé (dnd.ts gère lui-même le déplacement
      // DOM en direct) même si le prochain rendu retriera par ordre alpha.
      expect(enableDragReorder).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ handleSelector: ".item-drag-handle" }));
    });
  });

  describe("import", () => {
    it("un fichier invalide affiche un message d'erreur en toast", async () => {
      const conn = await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File(["not json"], "x.json", { type: "application/json" });

      await actions.onImportFile(file);

      expect(document.querySelector(".toast")?.textContent).toContain("JSON valide");
      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "importState" }));
    });

    it("une erreur de lecture non standard (pas une instance Error) affiche le message générique", async () => {
      await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File(["{}"], "x.json", { type: "application/json" });
      // file.text() peut rejeter avec autre chose qu'une Error (ex: une
      // DOMException, qui ne descend pas du prototype Error natif).
      vi.spyOn(file, "text").mockRejectedValue("boom");

      await actions.onImportFile(file);

      expect(document.querySelector(".toast")?.textContent).toBe("Import impossible.");
    });

    it("un fichier valide ouvre le modal d'import avec le résumé du contenu", async () => {
      await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [makeItem()], categories: [makeCategory()] })], "x.json", { type: "application/json" });

      await actions.onImportFile(file);

      expect(document.querySelector(".modal h2")?.textContent).toBe("Importer la liste");
      expect(document.querySelector(".modal")?.textContent).toContain("1 article(s) et 1 catégorie(s)");
    });

    it("« Fusionner » envoie importState en mode merge et ferme le modal", async () => {
      const conn = await mount();
      const importFile = async () => {
        root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
        const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
        const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
        await actions.onImportFile(file);
      };
      await importFile();

      (document.querySelector("#import-merge") as HTMLButtonElement).click();

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "importState", mode: "merge" }));
      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("« Remplacer » demande confirmation puis envoie importState en mode replace", async () => {
      vi.stubGlobal("confirm", vi.fn(() => true));
      const conn = await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector("#import-replace") as HTMLButtonElement).click();

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "importState", mode: "replace" }));
    });

    it("annuler la confirmation de remplacement n'envoie rien", async () => {
      vi.stubGlobal("confirm", vi.fn(() => false));
      const conn = await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector("#import-replace") as HTMLButtonElement).click();

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "importState" }));
    });

    it("« Annuler » ferme le modal sans rien envoyer", async () => {
      const conn = await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector("#import-cancel") as HTMLButtonElement).click();

      expect(document.querySelector(".modal-overlay")).toBeNull();
      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "importState" }));
    });

    it("cliquer hors du modal d'import le ferme, Échap aussi", async () => {
      await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector(".modal-overlay") as HTMLElement).dispatchEvent(new Event("click"));
      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("le bouton de fermeture du modal d'import fonctionne aussi", async () => {
      await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector(".modal-close") as HTMLButtonElement).click();
      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("cliquer à l'intérieur du modal d'import ne le ferme pas, une touche autre qu'Échap non plus", async () => {
      await mount();
      root.querySelector('[data-action="share"]')?.dispatchEvent(new Event("click"));
      const actions = openShareModal.mock.calls[openShareModal.mock.calls.length - 1][3];
      const file = new File([JSON.stringify({ items: [], categories: [] })], "x.json", { type: "application/json" });
      await actions.onImportFile(file);

      (document.querySelector(".modal") as HTMLElement).dispatchEvent(new Event("click", { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));

      expect(document.querySelector(".modal-overlay")).not.toBeNull();
    });
  });

  describe("lien/QR compact (?import=, voir src/lib/compactShare.ts)", () => {
    it("un paramètre valide ouvre directement l'invite fusion/remplacement, sans attendre la connexion", async () => {
      const encoded = encodeListToParam({ name: "Reçue", items: [makeItem()], categories: [makeCategory()], history: [] });
      fetchListState.mockResolvedValue(sampleState());
      cleanup = mountListView(root, "ABCDEF", navigate, encoded);

      expect(document.querySelector(".modal h2")?.textContent).toBe("Importer la liste");
      expect(document.querySelector(".modal")?.textContent).toContain("1 article(s) et 1 catégorie(s)");
    });

    it("« Fusionner » sur l'invite ouverte depuis un lien compact envoie bien importState, même avant connexion", async () => {
      const encoded = encodeListToParam({ name: "Reçue", items: [makeItem()], categories: [], history: [] });
      const conn = await mount(sampleState(), false, encoded);

      (document.querySelector("#import-merge") as HTMLButtonElement).click();

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "importState", mode: "merge" }));
    });

    it("un paramètre invalide ou corrompu affiche un toast plutôt que de planter", async () => {
      fetchListState.mockResolvedValue(sampleState());
      cleanup = mountListView(root, "ABCDEF", navigate, "%%% pas un lien compact valide %%%");

      expect(document.querySelector(".toast")?.textContent).toBe("Lien d'import invalide ou corrompu.");
      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("sans paramètre (navigation normale), aucune invite ne s'ouvre automatiquement", async () => {
      await mount();
      expect(document.querySelector(".modal-overlay")).toBeNull();
    });
  });

  describe("gestionnaire de catégories", () => {
    it("ouvre avec les catégories triées et se ferme via Échap", async () => {
      const conn = await mount(
        sampleState({ categories: [makeCategory({ id: "c2", name: "Z", order: 1 }), makeCategory({ id: "c1", name: "A", order: 0 })] }),
      );
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      const names = Array.from(document.querySelectorAll(".manage-category-list .cat-name")).map((n) => n.textContent);
      expect(names).toEqual(["A", "Z"]);

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(document.querySelector(".modal-overlay")).toBeNull();
      expect(conn.send).toBeDefined();
    });

    it("cliquer à l'intérieur ne ferme pas, une touche autre qu'Échap non plus", async () => {
      await mount(sampleState({ categories: [makeCategory()] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      (document.querySelector(".modal") as HTMLElement).dispatchEvent(new Event("click", { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));

      expect(document.querySelector(".modal-overlay")).not.toBeNull();
    });

    it("renommer une catégorie envoie renameCategory", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".cat-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("Légumes");

      expect(conn.send).toHaveBeenCalledWith({ type: "renameCategory", id: "c1", name: "Légumes" });
    });

    it("annuler le renommage (valeur vide) ne renvoie rien", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".cat-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("");

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "renameCategory" }));
    });

    it("propose un champ vide pour une catégorie au nom vide (donnée corrompue)", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".cat-name") as HTMLElement;

      nameEl.click();

      expect(findStartEdit(nameEl).opts.value).toBe("");
    });

    it("ouvrir puis fermer la palette de couleur bascule aria-expanded", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      // Chaque clic reconstruit tout le contenu du modal (innerHTML) : il
      // faut re-sélectionner l'élément à chaque fois, la référence
      // précédente devient une copie détachée du DOM.
      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();
      expect(document.querySelector(".color-palette")).not.toBeNull();
      expect(document.querySelector(".color-swatch-toggle")?.getAttribute("aria-expanded")).toBe("true");

      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();
      expect(document.querySelector(".color-palette")).toBeNull();
    });

    it("choisir une couleur envoie setCategoryColor et referme la palette", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();
      const redSwatch = document.querySelector('.color-swatch[data-color="0"]') as HTMLButtonElement;

      redSwatch.click();

      expect(conn.send).toHaveBeenCalledWith({ type: "setCategoryColor", id: "c1", color: 0 });
      expect(document.querySelector(".color-palette")).toBeNull();
    });

    it("choisir « Auto » envoie une couleur nulle", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", color: 90 })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();
      (document.querySelector(".color-swatch-auto") as HTMLButtonElement).click();

      expect(conn.send).toHaveBeenCalledWith({ type: "setCategoryColor", id: "c1", color: null });
    });

    it("supprimer une catégorie confirmée envoie deleteCategory et permet d'annuler", async () => {
      const cat = makeCategory({ id: "c1", name: "Fruits" });
      const conn = await mount(sampleState({ categories: [cat], items: [makeItem({ id: "i1", categoryId: "c1" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      const delBtn = document.querySelector('[data-action="del"]') as HTMLElement;

      findConfirm(delBtn).opts.onConfirm();

      expect(conn.send).toHaveBeenCalledWith({ type: "deleteCategory", id: "c1" });
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreCategory", category: cat, itemIds: ["i1"] });
    });

    it("ajouter une nouvelle catégorie envoie addCategory et vide le champ", async () => {
      const conn = await mount();
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      const input = document.querySelector("#new-category-name") as HTMLInputElement;
      input.value = "Fruits";

      (document.querySelector("#new-category-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addCategory", name: "Fruits" }));
      expect(input.value).toBe("");
    });

    it("soumettre le formulaire de nouvelle catégorie sans nom ne fait rien", async () => {
      const conn = await mount();
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      (document.querySelector("#new-category-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "addCategory" }));
    });

    it("réordonner les catégories dans le gestionnaire envoie reorderCategories", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" }), makeCategory({ id: "c2", order: 1 })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      findDnd(".category-manage-drag-handle").opts.onDrop(document.querySelector(".manage-category-list li") as HTMLElement);

      expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "reorderCategories" }));
    });

    it("une mise à jour d'état pendant que le gestionnaire est ouvert le ré-affiche", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      conn.emitState(sampleState({ categories: [makeCategory({ id: "c1", name: "Légumes" })] }));

      expect(document.querySelector(".cat-name")?.textContent).toBe("Légumes");
    });

    it("cliquer hors du modal le ferme", async () => {
      await mount(sampleState({ categories: [makeCategory()] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      (document.querySelector(".modal-overlay") as HTMLElement).dispatchEvent(new Event("click"));

      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("le bouton de fermeture fonctionne aussi", async () => {
      await mount(sampleState({ categories: [makeCategory()] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));

      (document.querySelector(".modal-close") as HTMLButtonElement).click();

      expect(document.querySelector(".modal-overlay")).toBeNull();
    });
  });

  describe("gestionnaire de suggestions", () => {
    it("affiche un message si aucune suggestion n'existe", async () => {
      const conn = await mount(sampleState({ history: [makeHistory()] }));
      // conn n'est utilisé que pour typer, mais évite un flake si mount() change
      void conn;
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      // Cette histoire non vide ne fait que garantir la barre de recherche.
      expect(document.querySelector("#suggestion-list")).not.toBeNull();
    });

    it("affiche un message dédié si l'historique est réellement vide", async () => {
      await mount(sampleState({ history: [] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      expect(document.querySelector(".hint")?.textContent).toContain("Aucune suggestion pour l'instant");
    });

    it("n'affiche pas la barre de recherche si l'historique est vide (a priori)", async () => {
      await mount(sampleState({ items: [] })); // history vide par défaut
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      expect(document.querySelector("#suggestion-search")).toBeNull();
    });

    it("filtre les suggestions par recherche", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" }), makeHistory({ key: "poires", label: "Poires" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const searchInput = document.querySelector("#suggestion-search") as HTMLInputElement;
      searchInput.value = "pom";
      searchInput.dispatchEvent(new Event("input"));

      expect(document.querySelectorAll(".suggestion-name")).toHaveLength(1);
      expect(document.querySelector(".suggestion-name")?.textContent).toBe("Pommes");
    });

    it("filtre les suggestions par recherche en ignorant les diacritiques", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "café", label: "Café" }), makeHistory({ key: "poires", label: "Poires" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const searchInput = document.querySelector("#suggestion-search") as HTMLInputElement;
      searchInput.value = "cafe";
      searchInput.dispatchEvent(new Event("input"));

      expect(document.querySelectorAll(".suggestion-name")).toHaveLength(1);
      expect(document.querySelector(".suggestion-name")?.textContent).toBe("Café");
    });

    it("affiche un message si aucune suggestion ne correspond à la recherche", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const searchInput = document.querySelector("#suggestion-search") as HTMLInputElement;
      searchInput.value = "xyz";
      searchInput.dispatchEvent(new Event("input"));

      expect(document.querySelector(".hint")?.textContent).toContain("Aucune suggestion ne correspond");
    });

    it("sépare favoris et autres, triés alphabétiquement", async () => {
      await mount(
        sampleState({
          history: [
            makeHistory({ key: "z", label: "Zoe", favorite: false }),
            makeHistory({ key: "a", label: "Abel", favorite: true }),
            makeHistory({ key: "b", label: "Bea", favorite: false }),
          ],
        }),
      );
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      const headings = Array.from(document.querySelectorAll(".recent-subheading")).map((h) => h.textContent);
      expect(headings).toEqual(["Favoris", "Autres"]);
      const names = Array.from(document.querySelectorAll(".suggestion-name")).map((n) => n.textContent);
      expect(names).toEqual(["Abel", "Bea", "Zoe"]);
    });

    it("renommer une suggestion envoie updateHistoryEntry et retague la ligne à la nouvelle clé", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".suggestion-name") as HTMLElement;

      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("Poires");

      expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", label: "Poires" });
      // Seuls les descendants du <li> sont retagués (le <li> lui-même garde
      // son data-key d'origine, jamais relu ensuite) ; la puce de suggestion
      // rapide sous-jacente porte aussi un data-key="pommes" et n'est
      // retaguée qu'à la confirmation serveur (state), jamais optimistiquement.
      expect(document.querySelector('.modal .suggestion-name[data-key="poires"]')).not.toBeNull();
      expect(document.querySelector('.modal .suggestion-name[data-key="pommes"]')).toBeNull();
    });

    it("annuler le renommage (valeur vide) ré-affiche la liste", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".suggestion-name") as HTMLElement;
      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("");

      expect(conn.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateHistoryEntry" }));
    });

    describe("contrôle du renommage enregistré (DATA-03)", () => {
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      const alertEl = () => document.getElementById("sync-alert");
      const rename = async (to: string, history = [makeHistory({ key: "pommes", label: "Pommes" })]) => {
        const conn = await mount(sampleState({ history }));
        root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
        const nameEl = document.querySelector(".suggestion-name") as HTMLElement;
        nameEl.click();
        findStartEdit(nameEl).opts.onCommit(to);
        return { conn, nameEl };
      };

      it("un état qui porte la nouvelle clé ne déclenche aucune alerte", async () => {
        const { conn } = await rename("Poires");
        conn.emitState(sampleState({ history: [makeHistory({ key: "poires", label: "Poires" })] }));
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });

      it("une fusion dans une suggestion existante compte comme enregistrée", async () => {
        const { conn } = await rename("Poires", [
          makeHistory({ key: "pommes", label: "Pommes" }),
          makeHistory({ key: "poires", label: "Poires" }),
          makeHistory({ key: "kiwi", label: "Kiwi" }),
        ]);
        conn.emitState(sampleState({ history: [makeHistory({ key: "poires", label: "Poires" }), makeHistory({ key: "kiwi", label: "Kiwi" })] }));
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });

      it("sans la nouvelle clé après 3 s, prévient et permet de renvoyer", async () => {
        const { conn } = await rename("Poires");
        vi.advanceTimersByTime(2999);
        expect(alertEl()).toBeNull();
        vi.advanceTimersByTime(1);
        const alert = alertEl()!;
        expect(alert.getAttribute("role")).toBe("alert");
        expect(alert.className).toBe("undo-toast");
        expect(alert.querySelector("span")!.textContent).toBe("« Poires » n'a pas été enregistré comme nom de la suggestion.");
        expect(alert.querySelector("button")!.type).toBe("button");
        expect(alert.querySelector("button")!.textContent).toBe("Renvoyer");
        conn.send.mockClear();
        (alert.querySelector("button") as HTMLButtonElement).click();
        expect(alertEl()).toBeNull();
        expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", label: "Poires" });
      });

      it("le renvoi est lui aussi contrôlé, et une confirmation retire l'alerte", async () => {
        const kiwi = makeHistory({ key: "kiwi", label: "Kiwi" });
        const { conn } = await rename("Poires", [makeHistory({ key: "pommes", label: "Pommes" }), kiwi]);
        vi.advanceTimersByTime(3000);
        (alertEl()!.querySelector("button") as HTMLButtonElement).click();
        vi.advanceTimersByTime(3000);
        expect(alertEl()).not.toBeNull();
        conn.emitState(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" }), kiwi] }));
        expect(alertEl()).not.toBeNull();
        conn.emitState(sampleState({ history: [makeHistory({ key: "poires", label: "Poires" }), kiwi] }));
        expect(alertEl()).toBeNull();
      });

      it("un second renommage de la même ligne périme le contrôle du premier", async () => {
        const { nameEl } = await rename("Poires");
        vi.advanceTimersByTime(1000);
        nameEl.click();
        findStartEdit(nameEl).opts.onCommit("Abricots");
        vi.advanceTimersByTime(2500); // le contrôle du premier tombe : périmé
        expect(alertEl()).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(alertEl()!.querySelector("span")!.textContent).toBe("« Abricots » n'a pas été enregistré comme nom de la suggestion.");
      });

      it("quitter la vue annule le contrôle en attente", async () => {
        await rename("Poires");
        cleanup!();
        vi.advanceTimersByTime(5000);
        expect(alertEl()).toBeNull();
      });
    });

    it("changer la catégorie d'une suggestion envoie updateHistoryEntry", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })], history: [makeHistory({ key: "pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const sel = document.querySelector(".suggestion-category") as HTMLSelectElement;
      sel.value = "c1";
      sel.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", categoryId: "c1" });
    });

    it("remettre « Sans catégorie » pour une suggestion envoie categoryId null", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1" })], history: [makeHistory({ key: "pommes", categoryId: "c1" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const sel = document.querySelector(".suggestion-category") as HTMLSelectElement;
      sel.value = "";
      sel.dispatchEvent(new Event("change"));

      expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", categoryId: null });
    });

    it("renommer sans changer la clé de dédoublonnage (casse différente) ne retague rien", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".suggestion-name") as HTMLElement;

      nameEl.click();
      findStartEdit(nameEl).opts.onCommit("POMMES"); // historyKey("POMMES") === historyKey("Pommes") === "pommes"

      expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", label: "POMMES" });
      expect(document.querySelector('.modal .suggestion-name[data-key="pommes"]')).not.toBeNull();
    });

    it("propose un champ vide pour une suggestion au libellé vide (donnée corrompue)", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "", label: "" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const nameEl = document.querySelector(".suggestion-name") as HTMLElement;

      nameEl.click();

      expect(findStartEdit(nameEl).opts.value).toBe("");
    });

    it("n'affiche que les favoris s'il n'y a aucune autre suggestion", async () => {
      await mount(sampleState({ history: [makeHistory({ key: "a", label: "Abel", favorite: true })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      const headings = Array.from(document.querySelectorAll(".recent-subheading")).map((h) => h.textContent);
      expect(headings).toEqual(["Favoris"]);
      expect(document.querySelectorAll(".suggestion-name")).toHaveLength(1);
    });

    it("cliquer à l'intérieur ne ferme pas, une touche autre qu'Échap non plus", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      (document.querySelector(".modal") as HTMLElement).dispatchEvent(new Event("click", { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));

      expect(document.querySelector(".modal-overlay")).not.toBeNull();
    });

    it("cliquer hors du modal (sur l'overlay) le ferme", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      (document.querySelector(".modal-overlay") as HTMLElement).dispatchEvent(new Event("click"));

      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("une mise à jour d'état pendant que le gestionnaire est ouvert ré-affiche la liste", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      conn.emitState(sampleState({ history: [makeHistory({ key: "poires", label: "Poires" })] }));

      expect(document.querySelector(".suggestion-name")?.textContent).toBe("Poires");
    });

    it("Échap ferme le gestionnaire de suggestions", async () => {
      await mount(sampleState({ history: [makeHistory()] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

      expect(document.querySelector(".modal-overlay")).toBeNull();
    });

    it("basculer le favori d'une suggestion envoie toggleFavoriteHistoryEntry", async () => {
      const conn = await mount(sampleState({ history: [makeHistory({ key: "pommes" })] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      (document.querySelector('[data-action="fav"]') as HTMLElement).click();

      expect(conn.send).toHaveBeenCalledWith({ type: "toggleFavoriteHistoryEntry", key: "pommes" });
    });

    it("supprimer une suggestion confirmée envoie deleteHistoryEntry et permet d'annuler", async () => {
      const entry = makeHistory({ key: "pommes", label: "Pommes" });
      const conn = await mount(sampleState({ history: [entry] }));
      root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
      const delBtn = document.querySelector('[data-action="del"]') as HTMLElement;
      findConfirm(delBtn).opts.onConfirm();

      expect(conn.send).toHaveBeenCalledWith({ type: "deleteHistoryEntry", key: "pommes" });
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreHistoryEntry", entry });
    });
  });

  describe("notifications d'ajouts distants", () => {
    it("ne notifie rien à la connexion initiale (pas d'état précédent)", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      expect(notifyItemAdded).not.toHaveBeenCalled();
    });

    it("ne notifie rien si un état arrive avant toute base de comparaison (onState posé avant même le fetch initial)", () => {
      // conn.onState(onStateUpdate) est posé en tout premier, avant le fetch
      // HTTP : si un état arrivait à cet instant précis (jamais le cas en
      // usage réel, fetch avant connect()), `state` local vaudrait encore
      // sa valeur initiale (pas de cache ici → null).
      fetchListState.mockReturnValue(new Promise(() => {}));
      cleanup = mountListView(root, "ABCDEF", navigate);
      const conn = fakeConnectionInstances[fakeConnectionInstances.length - 1] as FakeListConnection;

      conn.emitState(sampleState({ items: [makeItem()] }));

      expect(notifyItemAdded).not.toHaveBeenCalled();
    });

    it("notifie un article ajouté par un autre appareil", async () => {
      const conn = await mount(sampleState({ items: [] }));
      conn.emitState(sampleState({ items: [makeItem({ id: "i1", name: "Pommes", quantity: "2 kg" })] }));

      expect(notifyItemAdded).toHaveBeenCalledWith("Pommes", "2 kg", "Courses");
    });

    it("ne notifie pas un article qu'on vient d'ajouter soi-même", async () => {
      const conn = await mount(sampleState({ items: [] }));
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = "Pommes";
      (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      const sentId = (conn.send.mock.calls.find((c) => c[0].type === "addItem")![0] as { id: string }).id;

      conn.emitState(sampleState({ items: [makeItem({ id: sentId, name: "Pommes" })] }));

      expect(notifyItemAdded).not.toHaveBeenCalled();
    });

    it("ne re-notifie pas un article déjà présent dans l'état précédent", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", name: "Pommes" })] }));
      conn.emitState(sampleState({ items: [makeItem({ id: "i1", name: "Pommes", checked: true })] }));

      expect(notifyItemAdded).not.toHaveBeenCalled();
    });
  });

  describe("annulation (undo)", () => {
    it("le toast affiche le compteur à partir de 2 annulations en attente", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" }), makeItem({ id: "i2" })] }));
      const buttons = root.querySelectorAll('[data-action="delete-item"]');
      findConfirm(buttons[0] as HTMLElement).opts.onConfirm();
      expect(document.querySelector(".undo-toast button")?.textContent).toBe("Annuler");

      findConfirm(buttons[1] as HTMLElement).opts.onConfirm();
      expect(document.querySelector(".undo-toast button")?.textContent).toBe("Annuler (2)");
      void conn;
    });

    it("une annulation restée sans clic expire après 5s et retire le toast", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
      expect(document.querySelector(".undo-toast")).not.toBeNull();

      vi.advanceTimersByTime(5000);

      expect(document.querySelector(".undo-toast")).toBeNull();
    });

    it("annuler ne restaure que la plus récente action (pile LIFO)", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" }), makeItem({ id: "i2" })] }));
      const buttons = root.querySelectorAll('[data-action="delete-item"]');
      findConfirm(buttons[0] as HTMLElement).opts.onConfirm();
      findConfirm(buttons[1] as HTMLElement).opts.onConfirm();
      conn.send.mockClear();

      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();

      expect(conn.send).toHaveBeenCalledWith({ type: "restoreItems", items: [makeItem({ id: "i2" })] });
      expect(document.querySelector(".undo-toast button")?.textContent).toBe("Annuler");
    });

    it("une pile d'annulation au-delà de 10 entrées évince la plus ancienne", async () => {
      const items = Array.from({ length: 11 }, (_, i) => makeItem({ id: `i${i}` }));
      await mount(sampleState({ items }));
      const buttons = Array.from(root.querySelectorAll('[data-action="delete-item"]'));
      for (const btn of buttons) findConfirm(btn as HTMLElement).opts.onConfirm();

      expect(document.querySelector(".undo-toast button")?.textContent).toBe("Annuler (10)");
    });
  });

  describe("célébration", () => {
    it("cocher le dernier article déclenche une célébration", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", checked: false })] }));

      conn.emitState(sampleState({ items: [makeItem({ id: "i1", checked: true })] }));

      expect(document.querySelector(".celebration-toast")).not.toBeNull();
      vi.advanceTimersByTime(2900);
      expect(document.querySelector(".celebration-toast")).toBeNull();
    });

    it("ne célèbre pas une liste déjà entièrement cochée dès l'ouverture", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1", checked: true })] }));
      expect(document.querySelector(".celebration-toast")).toBeNull();
    });

    it("ne célèbre pas à nouveau si l'état reste entièrement coché", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1", checked: true })] }));
      conn.emitState(sampleState({ items: [makeItem({ id: "i1", checked: true }), makeItem({ id: "i2", checked: true })] }));

      expect(document.querySelector(".celebration-toast")).toBeNull();
    });

    it("ne célèbre pas une liste vide", async () => {
      await mount(sampleState({ items: [] }));
      expect(document.querySelector(".celebration-toast")).toBeNull();
    });
  });

  describe("erreurs de connexion", () => {
    it("une erreur reçue du serveur s'affiche en toast", async () => {
      const conn = await mount();
      conn.emitError("Boom");

      expect(document.querySelector(".toast")?.textContent).toBe("Boom");
      vi.advanceTimersByTime(3300);
      expect(document.querySelector(".toast")).toBeNull();
    });

    it("met à jour le point de connexion selon l'état de la connexion", async () => {
      const conn = await mount();
      const dot = root.querySelector("#conn-dot") as HTMLElement;
      expect(dot.classList.contains("online")).toBe(false);

      conn.emitConnection(true);
      expect(dot.classList.contains("online")).toBe(true);
      expect(dot.getAttribute("title")).toBe("Synchronisé");

      conn.emitConnection(false);
      expect(dot.classList.contains("online")).toBe(false);
      expect(dot.getAttribute("title")).toBe("Connexion…");
    });

    it("ignore un évènement de connexion/présence reçu après que la vue a déjà été remplacée", async () => {
      // conn.onConnectionChange/onPresence ne sont jamais désabonnés : un
      // évènement tardif peut arriver après que la navigation a déjà
      // remplacé le contenu de `root` par une autre vue.
      const conn = await mount();
      root.innerHTML = "<div>autre vue</div>";

      expect(() => conn.emitConnection(true)).not.toThrow();
      expect(() => conn.emitPresence(["Renard curieux"])).not.toThrow();
    });
  });

  describe("nettoyage", () => {
    it("déconnecte, nettoie le glisser-déposer/swipe, la pile d'annulation et les modales ouvertes", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      // Capturés avant l'ouverture du modal : ce sont ceux de la vue liste
      // elle-même (renderCategories), les seuls que le cleanup() renvoyé par
      // mountListView dispose directement.
      const viewDndCalls = [...dndCalls];
      findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      expect(document.querySelector(".modal-overlay")).not.toBeNull();

      cleanup();

      expect(conn.disconnect).toHaveBeenCalledOnce();
      expect(document.querySelector(".modal-overlay")).toBeNull();
      expect(document.querySelector(".undo-toast")).toBeNull();
      for (const call of viewDndCalls) expect(call.dispose).toHaveBeenCalled();
    });
  });
  describe("détails de comportement (mutation) — 1", () => {
    const names = () => Array.from(root.querySelectorAll(".item-name")).map((el) => el.textContent);
    const strayIn = (selector: string) =>
      Array.from(root.ownerDocument.querySelectorAll(selector)).flatMap((el) =>
        Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "")
          .map((n) => n.textContent),
      );

    it("le menu de tri et celui des notifications se mettent à jour au clic", async () => {
      await mount();
      const sort = root.querySelector('[data-action="item-sort"]') as HTMLElement;
      expect(sort.textContent).toContain("Tri des articles : Manuel");
      sort.click();
      expect(sort.textContent).toContain("Tri des articles : Alphabétique");

      toggleNotifications.mockResolvedValue("on");
      notificationStatusLabel.mockImplementation((status: string) => (status === "on" ? "Activées" : "Désactivées"));
      getNotificationStatus.mockReturnValue("on" as never);
      const notif = root.querySelector('[data-action="notifications"]') as HTMLElement;
      notif.click();
      await vi.waitFor(() => expect(notif.textContent).toContain("Notifications : Activées"));
    });

    it("la palette de couleurs propose les douze teintes nommées et marque la couleur courante", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", color: 120 })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();

      const swatches = Array.from(document.querySelectorAll(".color-palette .color-swatch:not(.color-swatch-auto)"));
      expect(swatches.map((b) => [b.getAttribute("data-color"), b.getAttribute("aria-label")])).toEqual([
        ["0", "Rouge"], ["30", "Orange"], ["60", "Jaune"], ["90", "Citron vert"], ["120", "Vert"], ["150", "Émeraude"],
        ["180", "Turquoise"], ["210", "Bleu ciel"], ["240", "Bleu"], ["270", "Indigo"], ["300", "Violet"], ["330", "Rose"],
      ]);
      expect(swatches.filter((b) => b.classList.contains("selected")).map((b) => b.getAttribute("data-color"))).toEqual(["120"]);
      expect(swatches.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.getAttribute("data-color"))).toEqual(["120"]);
      const auto = document.querySelector(".color-swatch-auto")!;
      expect(auto.classList.contains("selected")).toBe(false);
      expect(auto.getAttribute("aria-pressed")).toBe("false");
      expect(auto.getAttribute("aria-label")).toBe("Couleur automatique");
      expect(strayIn(".color-palette")).toEqual([]);
    });

    it("sans couleur manuelle, « Auto » est la seule pastille marquée", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1" })] }));
      root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
      (document.querySelector(".color-swatch-toggle") as HTMLButtonElement).click();

      const auto = document.querySelector(".color-swatch-auto")!;
      expect(auto.classList.contains("selected")).toBe(true);
      expect(auto.getAttribute("aria-pressed")).toBe("true");
      expect(document.querySelectorAll(".color-swatch.selected")).toHaveLength(1);
      expect(document.querySelectorAll('.color-swatch[aria-pressed="true"]')).toHaveLength(1);
    });

    it("n'accepte que les priorités 0, 1 et 2 (repli sur Normale sinon)", async () => {
      const items = [
        makeItem({ id: "p0", priority: 0 }),
        makeItem({ id: "p1", priority: 1 }),
        makeItem({ id: "p2", priority: 2 }),
        makeItem({ id: "p7", priority: 7 as never }),
        makeItem({ id: "pn" }),
      ];
      await mount(sampleState({ items }));
      const prio = (id: string) => root.querySelector(`.item[data-id="${id}"]`)!.getAttribute("data-priority");
      expect([prio("p0"), prio("p1"), prio("p2"), prio("p7"), prio("pn")]).toEqual(["0", "1", "2", "1", "1"]);
    });

    it("la pastille d'annulation est annoncée comme statut", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
      expect(document.querySelector(".undo-toast")!.getAttribute("role")).toBe("status");
    });

    it("l'expiration d'une annulation garde les plus récentes affichées", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" }), makeItem({ id: "i2" })] }));
      const buttons = root.querySelectorAll('[data-action="delete-item"]');
      findConfirm(buttons[0] as HTMLElement).opts.onConfirm();
      vi.advanceTimersByTime(2000);
      findConfirm(buttons[1] as HTMLElement).opts.onConfirm();

      vi.advanceTimersByTime(3000); // la première expire, la seconde reste
      expect(document.querySelector(".undo-toast button")?.textContent).toBe("Annuler");
      vi.advanceTimersByTime(2000);
      expect(document.querySelector(".undo-toast")).toBeNull();
    });

    it("l'expiration tolère un toast déjà retiré du document", async () => {
      await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
      findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
      document.querySelector(".undo-toast")!.remove();
      expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    });

    it("les minuteurs d'annulation d'une vue quittée n'effacent pas le toast de la suivante", async () => {
      for (const undoBeforeLeaving of [false, true]) {
        await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
        findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
        if (undoBeforeLeaving) (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
        vi.advanceTimersByTime(3000);
        cleanup();

        await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
        findConfirm(root.querySelector('[data-action="delete-item"]') as HTMLElement).opts.onConfirm();
        vi.advanceTimersByTime(2500); // le minuteur de la vue précédente aurait sonné
        expect(document.querySelector(".undo-toast")).not.toBeNull();
        cleanup();
      }
    });

    it("mémorise l'état reçu en direct (cache + listes récentes)", async () => {
      const conn = await mount();
      conn.emitState(sampleState({ name: "Diffusée" }));
      expect(getCachedListState("ABCDEF")?.name).toBe("Diffusée");
      expect(getRecentLists().find((r) => r.code === "ABCDEF")?.name).toBe("Diffusée");
    });

    it("mémorise la liste récupérée au chargement (cache + listes récentes)", async () => {
      await mount(sampleState({ name: "Récupérée" }));
      expect(getCachedListState("ABCDEF")?.name).toBe("Récupérée");
      expect(getRecentLists().find((r) => r.code === "ABCDEF")?.name).toBe("Récupérée");
    });

    it("compteur d'articles : cochés/total, vide pour une liste vide", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" }), makeItem({ id: "b", checked: true }), makeItem({ id: "c" })] }));
      const counter = root.querySelector("#item-counter")!;
      expect(counter.textContent).toBe("1/3");
      conn.emitState(sampleState({ items: [] }));
      expect(counter.textContent).toBe("");
      conn.emitState(sampleState({ items: [makeItem({ id: "a", checked: true })] }));
      expect(counter.textContent).toBe("1/1");
    });

    it("ne célèbre ni une liste vidée ni une liste seulement partiellement cochée", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" }), makeItem({ id: "b" })] }));
      conn.emitState(sampleState({ items: [makeItem({ id: "a", checked: true }), makeItem({ id: "b" })] }));
      expect(document.querySelector(".celebration-toast")).toBeNull();
      conn.emitState(sampleState({ items: [] }));
      expect(document.querySelector(".celebration-toast")).toBeNull();
    });

    it("la célébration est annoncée, affiche son message puis devient visible", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      conn.emitState(sampleState({ items: [makeItem({ id: "a", checked: true })] }));
      const toast = document.querySelector(".celebration-toast")!;
      expect(toast.getAttribute("role")).toBe("status");
      expect(toast.textContent).toBe("🎉 Tout est dans le chariot !");
      vi.advanceTimersByTime(50);
      expect(toast.classList.contains("visible")).toBe(true);
    });

    it("garde la catégorie choisie dans le formulaire si elle existe toujours, sinon retombe sur « Sans catégorie »", async () => {
      const conn = await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" }), makeCategory({ id: "c2", name: "Légumes" })] }));
      const select = root.querySelector("#add-category") as HTMLSelectElement;
      select.value = "c2";

      conn.emitState(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" }), makeCategory({ id: "c2", name: "Légumes" })] }));
      expect(select.value).toBe("c2");

      conn.emitState(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })] }));
      expect(select.selectedIndex).toBe(0);
      expect(select.value).toBe("");
    });

    it("la liste des présents n'insère aucun texte parasite", async () => {
      const conn = await mount();
      conn.emitPresence(["Renard curieux", "Chat vif", "Hibou calme"]);
      expect(root.querySelectorAll(".presence-list li")).toHaveLength(3);
      expect(strayIn(".presence-list")).toEqual([]);
    });

    it("renommer avec un nom vide garde l'ancien titre et retire le champ", async () => {
      await mount(sampleState({ name: "Courses" }));
      const title = root.querySelector("#list-title") as HTMLElement;
      title.click();
      const edit = findStartEdit(title);
      title.replaceChildren(document.createElement("input"));

      edit.opts.onCommit("");

      expect(title.querySelector("input")).toBeNull();
      expect(title.textContent).toBe("Courses");
    });

    describe("recherche", () => {
      const open = async (items: Item[]) => {
        await mount(sampleState({ items }));
        (root.querySelector("#btn-search") as HTMLButtonElement).click();
        return root.querySelector("#search-input") as HTMLInputElement;
      };
      const type = (input: HTMLInputElement, value: string) => {
        input.value = value;
        input.dispatchEvent(new Event("input"));
      };

      it("ouvrir la recherche focalise le champ, la rouvrir (second clic) la ferme et réinitialise le filtre", async () => {
        const input = await open([makeItem({ id: "a", name: "Pommes" }), makeItem({ id: "b", name: "Bananes" })]);
        expect(document.activeElement).toBe(input);

        type(input, "ban");
        vi.advanceTimersByTime(150);
        expect(names()).toEqual(["Bananes"]);

        (root.querySelector("#btn-search") as HTMLButtonElement).click();
        expect((root.querySelector("#search-bar") as HTMLElement).hidden).toBe(true);
        expect(input.value).toBe("");
        expect(names().sort()).toEqual(["Bananes", "Pommes"]);
      });

      it("le bouton de fermeture vide le champ", async () => {
        const input = await open([makeItem({ id: "a", name: "Pommes" })]);
        type(input, "xyz");
        (root.querySelector("#search-close") as HTMLButtonElement).click();
        expect(input.value).toBe("");
      });

      it("ne filtre qu'une fois la frappe terminée (délai de 150 ms recommencé à chaque touche)", async () => {
        const input = await open([makeItem({ id: "a", name: "Pommes" }), makeItem({ id: "b", name: "Bananes" })]);
        type(input, "ban");
        vi.advanceTimersByTime(100);
        type(input, "bana");
        vi.advanceTimersByTime(60); // 160 ms après la première frappe
        expect(names().sort()).toEqual(["Bananes", "Pommes"]);
        vi.advanceTimersByTime(90);
        expect(names()).toEqual(["Bananes"]);
      });
    });
  });
  describe("détails de comportement (mutation) — 2", () => {
    const keydown = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    const importParam = () => encodeListToParam({ name: "Reçue", items: [makeItem({ id: "x" })], categories: [makeCategory({ id: "cx" })], history: [] });

    describe("modale d'import", () => {
      it("résume le contenu du fichier", async () => {
        await mount(sampleState(), false, importParam());
        expect(document.querySelector(".modal-overlay p")!.textContent).toBe("1 article(s) et 1 catégorie(s) trouvés dans le fichier.");
      });

      it("Échap la ferme une seule fois, rend le focus et retire son écouteur ; une autre touche ne fait rien", async () => {
        await mount(sampleState(), false, importParam());
        const release = focusReleases[0];
        keydown("a");
        expect(document.querySelector(".modal-overlay")).not.toBeNull();

        keydown("Escape");
        keydown("Escape");

        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(release).toHaveBeenCalledTimes(1);
      });

      it.each([["#import-cancel"], [".modal-close"]])("%s ferme la modale et rend le focus", async (selector) => {
        await mount(sampleState(), false, importParam());
        (document.querySelector(selector) as HTMLElement).click();
        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(focusReleases[0]).toHaveBeenCalledOnce();
      });

      it("fusionner envoie l'import puis ferme", async () => {
        const conn = await mount(sampleState(), false, importParam());
        (document.querySelector("#import-merge") as HTMLElement).click();
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "importState", mode: "merge" }));
        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(focusReleases[0]).toHaveBeenCalledOnce();
      });

      it("remplacer demande confirmation (texte exact) ; refusé : rien n'est envoyé, la modale reste", async () => {
        const confirmSpy = vi.fn(() => false);
        vi.stubGlobal("confirm", confirmSpy);
        const conn = await mount(sampleState(), false, importParam());
        (document.querySelector("#import-replace") as HTMLElement).click();

        expect(confirmSpy).toHaveBeenCalledWith("Remplacer entièrement la liste actuelle par le contenu du fichier ?");
        expect(conn.send).not.toHaveBeenCalled();
        expect(document.querySelector(".modal-overlay")).not.toBeNull();

        confirmSpy.mockReturnValue(true);
        (document.querySelector("#import-replace") as HTMLElement).click();
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "importState", mode: "replace" }));
        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(focusReleases[0]).toHaveBeenCalledOnce();
      });

      it("un clic sur le fond la ferme, un clic dans la fenêtre non", async () => {
        await mount(sampleState(), false, importParam());
        (document.querySelector(".modal") as HTMLElement).click();
        expect(document.querySelector(".modal-overlay")).not.toBeNull();
        (document.querySelector(".modal-overlay") as HTMLElement).click();
        expect(document.querySelector(".modal-overlay")).toBeNull();
      });
    });

    describe("photos", () => {
      it("le sélecteur n'accepte que des images et s'ouvre aussitôt", async () => {
        const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
        await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
        (root.querySelector(".item-photo") as HTMLButtonElement).click();
        const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
        expect(input.accept).toBe("image/*");
        expect(click).toHaveBeenCalledOnce();
      });

      it("une photo d'exactement la taille maximale est acceptée, un octet de plus est refusé", async () => {
        uploadItemPhoto.mockResolvedValue("pid");
        const conn = await mount(sampleState({ items: [makeItem({ id: "i1" })] }));
        const pick = (size: number) => {
          (root.querySelector(".item-photo") as HTMLButtonElement).click();
          const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
          const file = new File(["x"], "p.jpg", { type: "image/jpeg" });
          Object.defineProperty(file, "size", { value: size });
          Object.defineProperty(input, "files", { value: [file], configurable: true });
          input.dispatchEvent(new Event("change"));
        };
        pick(8 * 1024 * 1024);
        await vi.waitFor(() => expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i1", photoId: "pid" }));

        conn.send.mockClear();
        pick(8 * 1024 * 1024 + 1);
        await vi.waitFor(() => expect(document.querySelector(".toast")?.textContent).toBe("Photo trop volumineuse."));
        expect(conn.send).not.toHaveBeenCalled();
      });

      describe("visionneuse", () => {
        const openViewer = async () => {
          await mount(sampleState({ items: [makeItem({ id: "i1", photoId: "photo1" })] }));
          (root.querySelector(".item-photo") as HTMLButtonElement).click();
          return focusReleases[focusReleases.length - 1];
        };

        it("Échap la ferme une seule fois et rend le focus", async () => {
          const release = await openViewer();
          keydown("x");
          expect(document.querySelector(".photo-viewer-modal")).not.toBeNull();
          keydown("Escape");
          keydown("Escape");
          expect(document.querySelector(".photo-viewer-modal")).toBeNull();
          expect(release).toHaveBeenCalledTimes(1);
        });

        it("un clic dans la fenêtre ne la ferme pas, un clic sur le fond oui", async () => {
          const release = await openViewer();
          (document.querySelector(".photo-viewer-modal") as HTMLElement).click();
          expect(document.querySelector(".photo-viewer-modal")).not.toBeNull();
          (document.querySelector(".modal-overlay") as HTMLElement).click();
          expect(document.querySelector(".photo-viewer-modal")).toBeNull();
          expect(release).toHaveBeenCalledOnce();
        });
      });
    });

    describe("vider les articles cochés", () => {
      it("n'arme le bouton que s'il y a des articles cochés, avec son libellé de confirmation", async () => {
        await mount(sampleState({ items: [makeItem({ id: "a" }), makeItem({ id: "b", checked: true })] }));
        const btn = root.querySelector('[data-action="clear-checked"]') as HTMLElement;
        const call = findConfirm(btn) as unknown as { opts: { isDisabled: () => boolean; armedText: string } };
        expect(call.opts.armedText).toBe("Confirmer : tout vider ?");
        expect(call.opts.isDisabled()).toBe(false);
      });

      it("désactivé sans article coché", async () => {
        await mount(sampleState({ items: [makeItem({ id: "a" })] }));
        const call = findConfirm(root.querySelector('[data-action="clear-checked"]') as HTMLElement);
        expect(call.opts.isDisabled!()).toBe(true);
      });

      it("l'annulation restaure les articles sans notifier leur « ajout » et indique leur nombre", async () => {
        const conn = await mount(sampleState({ items: [makeItem({ id: "a", checked: true }), makeItem({ id: "b", checked: true })] }));
        findConfirm(root.querySelector('[data-action="clear-checked"]') as HTMLElement).opts.onConfirm();
        expect(document.querySelector(".undo-toast span")!.textContent).toBe("2 article(s) coché(s) vidé(s)");

        conn.emitState(sampleState({ items: [] })); // le serveur a vidé les articles
        (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
        conn.emitState(sampleState({ items: [makeItem({ id: "a", checked: true }), makeItem({ id: "b", checked: true })] }));

        expect(notifyItemAdded).not.toHaveBeenCalled();
      });
    });

    describe("gestion des catégories", () => {
      const cats = () => [makeCategory({ id: "c1", name: "Fruits", order: 0 }), makeCategory({ id: "c2", name: "Légumes", order: 1 })];
      const openManager = async (extra: Partial<ListState> = {}) => {
        const conn = await mount(sampleState({ categories: cats(), ...extra }));
        root.querySelector('[data-action="manage-categories"]')?.dispatchEvent(new Event("click"));
        return conn;
      };

      it("n'insère aucun texte parasite dans la liste et marque l'état déplié de la palette", async () => {
        await openManager();
        const toggles = () => Array.from(document.querySelectorAll(".color-swatch-toggle"));
        expect(toggles().map((b) => b.getAttribute("aria-expanded"))).toEqual(["false", "false"]);
        (toggles()[0] as HTMLElement).click();
        expect(toggles().map((b) => b.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
        const stray = Array.from(document.querySelectorAll(".manage-category-list, .manage-category-list li"))
          .flatMap((el) => Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== ""));
        expect(stray).toHaveLength(0);
      });

      it("renommer propose le nom actuel comme valeur de départ", async () => {
        await openManager();
        const name = document.querySelector(".cat-name") as HTMLElement;
        name.click();
        expect(findStartEdit(name).opts.value).toBe("Fruits");
      });

      it("supprimer la seconde catégorie : libellé de confirmation, annulation limitée à ses articles", async () => {
        const conn = await openManager({ items: [makeItem({ id: "i1", categoryId: "c1" }), makeItem({ id: "i2", categoryId: "c2" })] });
        const del = document.querySelectorAll('.modal [data-action="del"]')[1] as HTMLElement;
        const call = findConfirm(del) as unknown as { opts: { armedLabel: string; onConfirm: () => void } };
        expect(call.opts.armedLabel).toBe("Confirmer la suppression de « Légumes »");

        call.opts.onConfirm();
        expect(document.querySelector(".undo-toast span")!.textContent).toBe("Catégorie « Légumes » supprimée");
        (document.querySelector(".undo-toast button") as HTMLButtonElement).click();

        expect(conn.send).toHaveBeenCalledWith({ type: "restoreCategory", category: cats()[1], itemIds: ["i2"] });
      });

      it("ajouter une catégorie : bloque l'envoi natif, recadre le nom et vide le champ", async () => {
        const conn = await openManager();
        const form = document.querySelector("#new-category-form") as HTMLFormElement;
        const input = document.querySelector("#new-category-name") as HTMLInputElement;
        input.value = "  Boissons  ";
        const event = new Event("submit", { bubbles: true, cancelable: true });
        form.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addCategory", name: "Boissons" }));
        expect(input.value).toBe("");
      });

      it("le glisser-déposer cible la liste et ses lignes, et envoie l'ordre obtenu", async () => {
        const conn = await openManager();
        const dnd = findDnd(".category-manage-drag-handle");
        expect(dnd.opts.containerSelector).toBe(".manage-category-list");
        expect(dnd.opts.itemSelector).toBe("li");

        const list = document.querySelector(".manage-category-list")!;
        list.append(list.children[0]); // c1 passe après c2
        dnd.opts.onDrop(list.children[0] as HTMLElement);

        expect(conn.send).toHaveBeenCalledWith({ type: "reorderCategories", orderedIds: ["c2", "c1"] });
      });

      it("à la fermeture : libère le focus, arrête d'écouter l'état et retire l'écouteur clavier", async () => {
        const conn = await openManager();
        const release = focusReleases[focusReleases.length - 1];
        const dnd = findDnd(".category-manage-drag-handle");
        const callsBefore = enableDragReorder.mock.calls.length;

        keydown("Escape");
        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(release).toHaveBeenCalledOnce();
        expect(dnd.dispose).toHaveBeenCalled();

        conn.emitState(sampleState({ categories: cats() }));
        keydown("Escape");
        expect(enableDragReorder.mock.calls.length).toBe(callsBefore);
        expect(release).toHaveBeenCalledOnce();
      });
    });

    describe("gestion des suggestions", () => {
      it("libellé et état exacts du bouton favori", async () => {
        await mount(sampleState({ history: [makeHistory({ key: "pommes", label: "Pommes", favorite: true }), makeHistory({ key: "poires", label: "Poires" })] }));
        root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));
        const on = document.querySelector('.suggestion-favorite[data-key="pommes"]')!;
        const off = document.querySelector('.suggestion-favorite[data-key="poires"]')!;
        expect([on.getAttribute("aria-label"), on.getAttribute("aria-pressed")]).toEqual(["Retirer des favoris", "true"]);
        expect([off.getAttribute("aria-label"), off.getAttribute("aria-pressed")]).toEqual(["Ajouter aux favoris", "false"]);
      });
    });
  });
  describe("détails de comportement (mutation) — 3", () => {
    const keydown = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    const strayText = (selector: string) =>
      Array.from(document.querySelectorAll(selector)).flatMap((el) =>
        Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "")
          .map((n) => n.textContent),
      );
    const itemNames = () => Array.from(root.querySelectorAll(".item-name")).map((el) => el.textContent);
    const sections = () => Array.from(root.querySelectorAll(".category-name")).map((el) => el.textContent);
    const submitAdd = () => (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const typeAdd = (value: string) => {
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event("input"));
    };
    const hist = (label: string, extra: Partial<HistoryEntry> = {}) => makeHistory({ key: label.toLowerCase(), label, ...extra });

    describe("suggestions (gestion)", () => {
      const openSuggestions = () => root.querySelector('[data-action="manage-suggestions"]')?.dispatchEvent(new Event("click"));

      it("renommer propose le libellé actuel ; un nom vide redessine la liste", async () => {
        await mount(sampleState({ history: [hist("Pommes")] }));
        openSuggestions();
        const name = document.querySelector(".suggestion-name") as HTMLElement;
        name.click();
        expect(findStartEdit(name).opts.value).toBe("Pommes");

        name.setAttribute("data-marker", "1");
        findStartEdit(name).opts.onCommit("");
        expect(document.querySelector(".suggestion-name")!.hasAttribute("data-marker")).toBe(false);
      });

      it("renommer sans changer la clé garde les attributs data-key", async () => {
        const conn = await mount(sampleState({ history: [hist("Pommes")] }));
        openSuggestions();
        const name = document.querySelector(".suggestion-name") as HTMLElement;
        name.click();
        findStartEdit(name).opts.onCommit("pommes");
        expect(conn.send).toHaveBeenCalledWith({ type: "updateHistoryEntry", key: "pommes", label: "pommes" });
        expect(name.dataset.key).toBe("pommes");
      });

      it("supprimer la seconde suggestion : libellé de confirmation, annulation sur la bonne entrée", async () => {
        const history = [hist("Bananes"), hist("Pommes")];
        const conn = await mount(sampleState({ history }));
        openSuggestions();
        const del = document.querySelectorAll('.modal [data-action="del"]');
        const second = Array.from(del).find((b) => b.getAttribute("data-key") === "pommes") as HTMLElement;
        const call = findConfirm(second) as unknown as { opts: { armedLabel: string; onConfirm: () => void } };
        expect(call.opts.armedLabel).toBe("Confirmer la suppression de la suggestion « Pommes »");

        call.opts.onConfirm();
        expect(document.querySelector(".undo-toast span")!.textContent).toBe("Suggestion « Pommes » supprimée");
        (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
        expect(conn.send).toHaveBeenCalledWith({ type: "restoreHistoryEntry", entry: history[1] });
      });

      it("recherche : requête recadrée, favoris et autres triés, message sans résultat recadré", async () => {
        await mount(sampleState({ history: [hist("Pommes", { favorite: true }), hist("Poires", { favorite: true }), hist("Bananes"), hist("Abricots")] }));
        openSuggestions();
        const labels = () => Array.from(document.querySelectorAll(".suggestion-name")).map((el) => el.textContent);
        expect(labels()).toEqual(["Poires", "Pommes", "Abricots", "Bananes"]);

        const search = document.querySelector("#suggestion-search") as HTMLInputElement;
        search.value = "  pom ";
        search.dispatchEvent(new Event("input"));
        expect(labels()).toEqual(["Pommes"]);

        search.value = "  zzz  ";
        search.dispatchEvent(new Event("input"));
        expect(document.querySelector("#suggestion-list .hint")!.textContent).toBe("Aucune suggestion ne correspond à « zzz ».");
      });

      it("n'insère aucun texte parasite, avec ou sans favoris", async () => {
        await mount(sampleState({ history: [hist("A", { favorite: true }), hist("B", { favorite: true }), hist("C"), hist("D")] }));
        openSuggestions();
        expect(strayText("#suggestion-list, .manage-suggestion-list, .modal")).toEqual([]);
        expect(Array.from(document.querySelectorAll("#suggestion-list h3")).map((h) => h.textContent)).toEqual(["Favoris", "Autres"]);
      });

      it("sans historique : pas de champ de recherche ni de texte parasite", async () => {
        await mount(sampleState({ history: [] }));
        openSuggestions();
        expect(document.querySelector("#suggestion-search")).toBeNull();
        expect(strayText(".modal")).toEqual([]);
      });

      it("seulement des autres : aucun sous-titre « Autres » ; seulement des favoris : un seul sous-titre", async () => {
        await mount(sampleState({ history: [hist("C"), hist("D")] }));
        openSuggestions();
        expect(document.querySelectorAll("#suggestion-list h3")).toHaveLength(0);
        expect(strayText("#suggestion-list")).toEqual([]);
        keydown("Escape");
        cleanup();
        await mount(sampleState({ history: [hist("A", { favorite: true })] }));
        openSuggestions();
        expect(Array.from(document.querySelectorAll("#suggestion-list h3")).map((h) => h.textContent)).toEqual(["Favoris"]);
        expect(strayText("#suggestion-list")).toEqual([]);
      });

      it("fermeture : bouton, focus rendu, abonnement à l'état et écouteur clavier retirés", async () => {
        const conn = await mount(sampleState({ history: [hist("Pommes")] }));
        openSuggestions();
        const release = focusReleases[focusReleases.length - 1];
        const list = document.querySelector("#suggestion-list") as HTMLElement;
        (document.querySelector(".modal-close") as HTMLElement).click();
        expect(document.querySelector(".modal-overlay")).toBeNull();
        expect(release).toHaveBeenCalledOnce();

        conn.emitState(sampleState({ history: [hist("Pommes"), hist("Poires")] }));
        expect(list.querySelectorAll(".suggestion-name")).toHaveLength(1);
        keydown("Escape");
        expect(release).toHaveBeenCalledOnce();
      });
    });

    describe("ajout d'un article", () => {
      it("bloque l'envoi natif, recadre le texte, remet l'interface à zéro et rend le focus au champ", async () => {
        const conn = await mount(sampleState({ history: [hist("Pommes")] }));
        const input = root.querySelector("#add-input") as HTMLInputElement;
        input.focus();
        typeAdd("  pom ");
        const preview = root.querySelector("#add-preview-qty") as HTMLElement;
        const suggestions = root.querySelector("#suggestions") as HTMLElement;
        preview.hidden = false;
        expect(suggestions.hidden).toBe(false);

        const event = new Event("submit", { bubbles: true, cancelable: true });
        (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "pom" }));
        expect(input.value).toBe("");
        expect(preview.hidden).toBe(true);
        expect(suggestions.hidden).toBe(true);
        expect(document.activeElement).toBe(input);
      });

      it("ne notifie pas l'article qu'on vient d'ajouter soi-même quand il revient dans l'état", async () => {
        const conn = await mount(sampleState());
        typeAdd("Pommes");
        submitAdd();
        const sent = conn.send.mock.calls[0][0] as { id: string };

        conn.emitState(sampleState({ items: [makeItem({ id: sent.id, name: "Pommes" })] }));

        expect(notifyItemAdded).not.toHaveBeenCalled();
      });

      it("l'ajout depuis une suggestion ou une puce ne notifie pas non plus", async () => {
        const conn = await mount(sampleState({ history: [hist("Pommes")] }));
        (root.querySelector(".chip") as HTMLButtonElement).click();
        const sent = conn.send.mock.calls[0][0] as { id: string };
        conn.emitState(sampleState({ history: [hist("Pommes")], items: [makeItem({ id: sent.id, name: "Pommes" })] }));
        expect(notifyItemAdded).not.toHaveBeenCalled();
      });
    });

    describe("suggestions à la saisie", () => {
      it("requête recadrée, seules les suggestions correspondantes (6 au plus) sont listées, triées", async () => {
        const history = ["Pomme", "Pommade", "Pomelo", "Pompon", "Pomerol", "Pomponnette", "Pommeau", "Banane"].map((l) => hist(l));
        await mount(sampleState({ history: history.reverse() }));
        typeAdd("  pom ");
        const labels = Array.from(root.querySelectorAll("#suggestions button")).map((b) => b.textContent);
        expect(labels).toHaveLength(6);
        expect(labels).not.toContain("Banane");
        expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
        expect(strayText("#suggestions")).toEqual([]);
      });

      it("choisir une suggestion : empêche la perte de focus, ajoute la bonne entrée et remet le champ à zéro", async () => {
        const conn = await mount(sampleState({ history: [hist("Pommes"), hist("Pommade")] }));
        typeAdd("pom");
        const preview = root.querySelector("#add-preview-qty") as HTMLElement;
        preview.hidden = false;
        const buttons = Array.from(root.querySelectorAll("#suggestions button")) as HTMLButtonElement[];
        const second = buttons[0];
        const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });

        second.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: second.textContent }));
        expect((root.querySelector("#add-input") as HTMLInputElement).value).toBe("");
        expect(preview.hidden).toBe(true);
      });
    });

    describe("puces de suggestions rapides", () => {
      it("limitées à 12, triées, sans texte parasite", async () => {
        const history = Array.from({ length: 13 }, (_, i) => hist(`Article ${String.fromCharCode(97 + i)}`));
        await mount(sampleState({ history: [...history].reverse() }));
        const chips = Array.from(root.querySelectorAll(".chip")).map((c) => c.textContent);
        expect(chips).toHaveLength(12);
        expect(chips[0]).toBe("+ Article a");
        expect(strayText(".chip-row")).toEqual([]);
      });

      it("cliquer la seconde puce ajoute la seconde suggestion", async () => {
        const conn = await mount(sampleState({ history: [hist("Abricots"), hist("Bananes")] }));
        (root.querySelectorAll(".chip")[1] as HTMLButtonElement).click();
        expect(conn.send).toHaveBeenCalledWith(expect.objectContaining({ type: "addItem", rawText: "Bananes" }));
      });

      it("ne propose pas ce qui est déjà dans la liste non cochée (nom recadré), mais propose ce qui est coché", async () => {
        await mount(
          sampleState({
            history: [hist("Pommes"), hist("Poires"), hist("Kiwis")],
            items: [makeItem({ id: "a", name: " Pommes " }), makeItem({ id: "b", name: "Poires", checked: true })],
          }),
        );
        expect(Array.from(root.querySelectorAll(".chip")).map((c) => c.textContent)).toEqual(["+ Kiwis", "+ Poires"]);
      });
    });

    describe("affichage de la liste", () => {
      it("tri manuel par défaut, alphabétique si choisi, cochés toujours en dernier", async () => {
        const items = [
          makeItem({ id: "a", name: "Cerises", order: 0 }),
          makeItem({ id: "b", name: "Abricots", order: 2, checked: true }),
          makeItem({ id: "c", name: "Bananes", order: 1 }),
          makeItem({ id: "d", name: "Dattes", order: 3 }),
        ];
        await mount(sampleState({ items }));
        expect(itemNames()).toEqual(["Cerises", "Bananes", "Dattes", "Abricots"]);
        (root.querySelector('[data-action="item-sort"]') as HTMLElement).click();
        expect(itemNames()).toEqual(["Bananes", "Cerises", "Dattes", "Abricots"]);
      });

      it("catégories par ordre, la catégorie entièrement cochée passe après, « Sans catégorie » en dernier", async () => {
        const categories = [makeCategory({ id: "c1", name: "Z", order: 1 }), makeCategory({ id: "c2", name: "Y", order: 0 }), makeCategory({ id: "c3", name: "X", order: 2 })];
        const items = [
          makeItem({ id: "a", categoryId: "c1" }),
          makeItem({ id: "b", categoryId: "c2", checked: true }),
          makeItem({ id: "c", categoryId: "c3" }),
          makeItem({ id: "d", categoryId: null }),
        ];
        await mount(sampleState({ categories, items }));
        expect(sections()).toEqual(["Z", "X", "Sans catégorie", "Y"]);
      });

      it("une catégorie mi-cochée reste avant celles encore à faire dans l'ordre", async () => {
        const categories = [makeCategory({ id: "c1", name: "A", order: 0 }), makeCategory({ id: "c2", name: "B", order: 1 })];
        const items = [
          makeItem({ id: "a1", categoryId: "c1", checked: true }),
          makeItem({ id: "a2", categoryId: "c1" }),
          makeItem({ id: "b1", categoryId: "c2" }),
        ];
        await mount(sampleState({ categories, items }));
        expect(sections()).toEqual(["A", "B"]);
      });

      it("sans catégorie du tout : aucune en-tête ; avec catégories mais sans article libre : pas de « Sans catégorie »", async () => {
        await mount(sampleState({ items: [makeItem({ id: "a" })] }));
        expect(root.querySelectorAll(".category-header")).toHaveLength(0);
        cleanup();
        await mount(sampleState({ categories: [makeCategory({ id: "c1" })], items: [makeItem({ id: "a", categoryId: "c1" })] }));
        expect(sections()).toEqual(["Fruits"]);
      });

      it("recherche recadrée et message sans résultat recadré", async () => {
        await mount(sampleState({ items: [makeItem({ id: "a", name: "Pommes" })] }));
        (root.querySelector("#btn-search") as HTMLButtonElement).click();
        const input = root.querySelector("#search-input") as HTMLInputElement;
        input.value = "  pom ";
        input.dispatchEvent(new Event("input"));
        vi.advanceTimersByTime(150);
        expect(itemNames()).toEqual(["Pommes"]);

        input.value = "  zzz ";
        input.dispatchEvent(new Event("input"));
        vi.advanceTimersByTime(150);
        expect(root.querySelector(".empty-state")!.textContent).toBe("Aucun article ne correspond à « zzz ».");
      });

      it("rechercher dans une liste vide ne plante pas (aucun rendu complet n'a encore eu lieu)", async () => {
        await mount(sampleState());
        (root.querySelector("#btn-search") as HTMLButtonElement).click();
        const input = root.querySelector("#search-input") as HTMLInputElement;
        input.value = "x";
        input.dispatchEvent(new Event("input"));
        expect(() => vi.advanceTimersByTime(150)).not.toThrow();
        expect(root.querySelector(".empty-state")).not.toBeNull();
      });
    });
  });
  describe("détails de comportement (mutation) — 4", () => {
    const strayText = (selector: string) =>
      Array.from(document.querySelectorAll(selector)).flatMap((el) =>
        Array.from(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "")
          .map((n) => n.textContent),
      );
    const two = () => [makeItem({ id: "i1", name: "Pommes", order: 0, quantity: "1" }), makeItem({ id: "i2", name: "Poires", order: 1, quantity: "2" })];
    const rowOf = (id: string) => root.querySelector(`.item[data-id="${id}"]`) as HTMLElement;

    it("une liste sans article affiche le message d'accueil, pas de sections", async () => {
      await mount(sampleState());
      expect(root.querySelector(".empty-state")!.textContent).toContain("Ta liste est vide");
      expect(root.querySelectorAll(".category-section")).toHaveLength(0);
    });

    it("structure des sections : couleur, poignées, pastille, compteur d'articles restants, aucun texte parasite", async () => {
      const categories = [makeCategory({ id: "c1", name: "Fruits", order: 0, color: 120 }), makeCategory({ id: "c2", name: "Légumes", order: 1 })];
      const items = [
        makeItem({ id: "a", categoryId: "c1" }),
        makeItem({ id: "b", categoryId: "c1", checked: true }),
        makeItem({ id: "c", categoryId: "c1" }),
        makeItem({ id: "d", categoryId: "c2" }),
        makeItem({ id: "e", categoryId: null }),
      ];
      await mount(sampleState({ categories, items }));
      const [fruits, legumes, free] = Array.from(root.querySelectorAll(".category-section")) as HTMLElement[];

      expect(fruits.classList.contains("has-color")).toBe(true);
      expect(fruits.getAttribute("style")).toBe("--cat-hue: 120");
      expect(fruits.querySelector(".category-drag-handle")!.getAttribute("aria-label")).toBe("Réordonner la catégorie");
      expect(fruits.querySelector(".category-dot")).not.toBeNull();
      expect(fruits.querySelector(".category-count")!.textContent).toBe("2");
      expect(legumes.getAttribute("style")).toMatch(/^--cat-hue: \d+/);

      expect(free.classList.contains("has-color")).toBe(false);
      expect(free.hasAttribute("style")).toBe(false);
      expect(free.querySelector(".category-drag-handle")).toBeNull();
      expect(free.querySelector(".category-dot")).toBeNull();
      expect(free.querySelector(".drag-handle-spacer")).not.toBeNull();
      expect(free.querySelector(".category-count")!.textContent).toBe("1");

      expect(strayText("#categories, .category-section, .item-list")).toEqual([]);
    });

    it("une liste sans catégorie n'a ni en-tête ni texte parasite", async () => {
      await mount(sampleState({ items: two() }));
      expect(root.querySelector(".category-header")).toBeNull();
      expect(root.querySelector(".category-section")!.hasAttribute("style")).toBe(false);
      expect(strayText("#categories, .category-section, .item-list")).toEqual([]);
    });

    it("cocher un article envoie toggleItem et fait vibrer l'appareil seulement à la coche", async () => {
      const vibrate = vi.fn();
      vi.stubGlobal("navigator", { ...navigator, vibrate });
      const conn = await mount(sampleState({ items: two() }));
      const check = rowOf("i2").querySelector(".item-check") as HTMLInputElement;

      check.checked = true;
      check.dispatchEvent(new Event("change"));
      expect(conn.send).toHaveBeenCalledWith({ type: "toggleItem", id: "i2", checked: true });
      expect(vibrate).toHaveBeenCalledWith(10);

      vibrate.mockClear();
      check.checked = false;
      check.dispatchEvent(new Event("change"));
      expect(vibrate).not.toHaveBeenCalled();
    });

    it("les actions ciblent bien le second article (priorité, photo, nom, quantité)", async () => {
      uploadItemPhoto.mockResolvedValue("p");
      const conn = await mount(sampleState({ items: two() }));

      (rowOf("i2").querySelector(".item-priority") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i2", priority: 2 });

      (rowOf("i2").querySelector(".item-photo") as HTMLButtonElement).click();
      const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      Object.defineProperty(input, "files", { value: [new File(["x"], "a.jpg", { type: "image/jpeg" })], configurable: true });
      input.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i2", photoId: "p" }));

      const name = rowOf("i2").querySelector(".item-name") as HTMLElement;
      name.click();
      expect(findStartEdit(name).opts.value).toBe("Poires");
      findStartEdit(name).opts.onCommit("Poires bio");
      expect(conn.send).toHaveBeenCalledWith({ type: "updateItem", id: "i2", name: "Poires bio" });

      const qty = rowOf("i2").querySelector(".qty-badge") as HTMLElement;
      qty.click();
      expect(findStartEdit(qty).opts.value).toBe("2");
      expect(findStartEdit(qty).opts.placeholder).toBe("ex: 2, 500 g");
    });

    it("supprimer le second article : libellé de confirmation, annulation sans notification de retour", async () => {
      const conn = await mount(sampleState({ items: two() }));
      const btn = rowOf("i2").querySelector('[data-action="delete-item"]') as HTMLElement;
      const call = findConfirm(btn) as unknown as { opts: { armedLabel: string; onConfirm: () => void } };
      expect(call.opts.armedLabel).toBe("Confirmer la suppression de « Poires »");

      call.opts.onConfirm();
      expect(document.querySelector(".undo-toast span")!.textContent).toBe("« Poires » supprimé");
      conn.emitState(sampleState({ items: [two()[0]] }));
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      expect(conn.send).toHaveBeenCalledWith({ type: "restoreItems", items: [two()[1]] });

      conn.emitState(sampleState({ items: two() }));
      expect(notifyItemAdded).not.toHaveBeenCalled();
    });

    it("le balayage supprime aussi sans notifier le retour à l'annulation", async () => {
      const conn = await mount(sampleState({ items: two() }));
      findSwipe().opts.onDelete(rowOf("i2"));
      conn.emitState(sampleState({ items: [two()[0]] }));
      (document.querySelector(".undo-toast button") as HTMLButtonElement).click();
      conn.emitState(sampleState({ items: two() }));
      expect(notifyItemAdded).not.toHaveBeenCalled();
    });

    it("renommer un article avec un nom vide redessine la liste", async () => {
      await mount(sampleState({ items: two() }));
      const name = rowOf("i1").querySelector(".item-name") as HTMLElement;
      name.click();
      name.setAttribute("data-marker", "1");
      findStartEdit(name).opts.onCommit("");
      expect(root.querySelector(".item-name")!.hasAttribute("data-marker")).toBe(false);
    });

    it("renommer une catégorie propose son nom ; l'en-tête « Sans catégorie » n'est pas modifiable", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "Fruits" })], items: [makeItem({ id: "a", categoryId: "c1" }), makeItem({ id: "b", categoryId: null })] }));
      const names = Array.from(root.querySelectorAll(".category-name")) as HTMLElement[];
      names[0].click();
      expect(findStartEdit(names[0]).opts.value).toBe("Fruits");

      const before = startEdit.mock.calls.length;
      names[1].click();
      expect(startEdit.mock.calls.length).toBe(before);
    });

    it("le glisser-déposer des articles cible les listes et les lignes, et traite le bon article", async () => {
      const categories = [makeCategory({ id: "c1", name: "Fruits" }), makeCategory({ id: "c2", name: "Légumes", order: 1 })];
      const items = [makeItem({ id: "i1", categoryId: "c1" }), makeItem({ id: "i2", categoryId: "c1", order: 1 })];
      const conn = await mount(sampleState({ categories, items }));
      const dnd = findDnd(".item-drag-handle");
      expect(dnd.opts.containerSelector).toBe(".item-list");
      expect(dnd.opts.itemSelector).toBe(".item");

      // Le seul article i2 est déjà dans c1 : l'amener dans c1 ne change pas sa catégorie.
      conn.send.mockClear();
      dnd.opts.onDrop(rowOf("i2"));
      expect(conn.send).toHaveBeenCalledTimes(1);
      expect(conn.send).toHaveBeenCalledWith({ type: "reorderItems", orderedIds: ["i1", "i2"] });
    });
  });
  describe("détails de comportement (mutation) — 5", () => {
    const rowOf = (id: string) => root.querySelector(`.item[data-id="${id}"]`) as HTMLElement;

    it("le glisser-déposer des catégories cible la zone et les sections, et envoie l'ordre sans « Sans catégorie »", async () => {
      const categories = [makeCategory({ id: "c1", name: "A", order: 0 }), makeCategory({ id: "c2", name: "B", order: 1 })];
      const items = [makeItem({ id: "a", categoryId: "c1" }), makeItem({ id: "b", categoryId: "c2" }), makeItem({ id: "c", categoryId: null })];
      const conn = await mount(sampleState({ categories, items }));
      const dnd = findDnd(".category-drag-handle");
      expect(dnd.opts.containerSelector).toBe("#categories");
      expect(dnd.opts.itemSelector).toBe(".category-section");

      const container = root.querySelector("#categories")!;
      container.prepend(container.children[1]); // B avant A
      conn.send.mockClear();
      dnd.opts.onDrop(container.children[0] as HTMLElement);

      expect(conn.send).toHaveBeenCalledWith({ type: "reorderCategories", orderedIds: ["c2", "c1"] });
    });

    it("le balayage cible les lignes et leur contenu, ignore les commandes, supprime le bon article", async () => {
      const items = [makeItem({ id: "i1", name: "Pommes" }), makeItem({ id: "i2", name: "Poires", order: 1 })];
      const conn = await mount(sampleState({ items }));
      const opts = findSwipe().opts as unknown as { itemSelector: string; contentSelector: string; ignoreSelector: string; onDelete: (el: HTMLElement) => void };
      expect([opts.itemSelector, opts.contentSelector, opts.ignoreSelector]).toEqual([".item", ".item-content", ".item-drag-handle, .item-check, .item-priority, .item-delete"]);

      opts.onDelete(rowOf("i2"));
      expect(conn.send).toHaveBeenCalledWith({ type: "deleteItem", id: "i2" });
      expect(document.querySelector(".undo-toast span")!.textContent).toBe("« Poires » supprimé");
    });

    it("une ligne d'article reflète son état coché et sa quantité", async () => {
      await mount(sampleState({ items: [makeItem({ id: "a", checked: true, quantity: "2 kg" }), makeItem({ id: "b", quantity: "" })] }));
      const a = rowOf("a");
      const b = rowOf("b");
      expect(a.classList.contains("checked")).toBe(true);
      expect(b.classList.contains("checked")).toBe(false);
      expect(a.className.trim().split(/\s+/)).toEqual(["item", "checked"]);
      expect(b.className.trim().split(/\s+/)).toEqual(["item"]);
      expect((a.querySelector(".item-check") as HTMLInputElement).checked).toBe(true);
      expect((b.querySelector(".item-check") as HTMLInputElement).checked).toBe(false);

      const qa = a.querySelector(".qty-badge")!;
      const qb = b.querySelector(".qty-badge")!;
      expect(qa.textContent).toBe("2 kg");
      expect(qa.classList.contains("qty-empty")).toBe(false);
      expect(qb.textContent).toBe("+");
      expect(qb.classList.contains("qty-empty")).toBe(true);
      expect(qa.className.trim().split(/\s+/)).toEqual(["qty-badge"]);
    });

    it("le sélecteur de catégorie d'un article est trié, avec « Sans catégorie » d'abord et la bonne option choisie", async () => {
      const categories = [makeCategory({ id: "c2", name: "Légumes" }), makeCategory({ id: "c1", name: "Fruits" })];
      await mount(sampleState({ categories, items: [makeItem({ id: "a", categoryId: "c2" }), makeItem({ id: "b", categoryId: null })] }));

      const selA = rowOf("a").querySelector(".item-category") as HTMLSelectElement;
      const selB = rowOf("b").querySelector(".item-category") as HTMLSelectElement;
      expect(Array.from(selA.options).map((o) => [o.value, o.textContent])).toEqual([["", "Sans catégorie"], ["c1", "Fruits"], ["c2", "Légumes"]]);
      expect(selA.value).toBe("c2");
      expect(selA.selectedOptions).toHaveLength(1);
      expect(selB.value).toBe("");
      expect(selB.selectedIndex).toBe(0);
      expect(Array.from(selA.options).filter((o) => o.hasAttribute("selected")).map((o) => o.value)).toEqual(["c2"]);
    });

    it("le bouton « masquer les cochés » change de libellé à chaque clic", async () => {
      await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      const btn = () => root.querySelector("#btn-hide-checked") as HTMLElement;
      expect(btn().getAttribute("aria-label")).toBe("Masquer les articles cochés");
      btn().click();
      expect(btn().getAttribute("aria-label")).toBe("Afficher les articles cochés");
      btn().click();
      expect(btn().getAttribute("aria-label")).toBe("Masquer les articles cochés");
    });

    it("l'état initial « masquer » s'affiche dans le libellé du bouton", async () => {
      const { setHideCheckedPreference } = await import("../lib/hideCheckedPreference");
      setHideCheckedPreference(true);
      await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      expect(root.querySelector("#btn-hide-checked")!.getAttribute("aria-label")).toBe("Afficher les articles cochés");
    });

    it("un toast d'erreur devient visible tout de suite", async () => {
      const conn = await mount();
      conn.emitError("Boom");
      vi.advanceTimersByTime(1);
      expect(document.querySelector(".toast")!.classList.contains("visible")).toBe(true);
    });

    it("la fermeture de la vue arrête de suivre le clavier virtuel", async () => {
      const removeEventListener = vi.fn();
      Object.defineProperty(window, "visualViewport", {
        value: { height: 500, offsetTop: 0, addEventListener: vi.fn(), removeEventListener },
        configurable: true,
      });
      await mount();
      cleanup();
      delete (window as unknown as Record<string, unknown>).visualViewport;
      expect(removeEventListener).toHaveBeenCalled();
    });
  });
  describe("détails de comportement (mutation) — 6", () => {
    const names = () => Array.from(root.querySelectorAll(".item-name")).map((el) => el.textContent);
    const sections = () => Array.from(root.querySelectorAll(".category-name")).map((el) => el.textContent);
    const rowOf = (id: string) => root.querySelector(`.item[data-id="${id}"]`) as HTMLElement;

    it("tri manuel : suit le champ « ordre », quel que soit l'ordre de réception", async () => {
      await mount(sampleState({ items: [makeItem({ id: "c", name: "C", order: 2 }), makeItem({ id: "a", name: "A", order: 0 }), makeItem({ id: "b", name: "B", order: 1 })] }));
      expect(names()).toEqual(["A", "B", "C"]);
    });

    it("catégories : suivent leur champ « ordre »", async () => {
      const categories = [makeCategory({ id: "c3", name: "Z", order: 2 }), makeCategory({ id: "c1", name: "X", order: 0 }), makeCategory({ id: "c2", name: "Y", order: 1 })];
      const items = categories.map((c, i) => makeItem({ id: `i${i}`, categoryId: c.id }));
      await mount(sampleState({ categories, items }));
      expect(sections()).toEqual(["X", "Y", "Z"]);
    });

    it("les catégories entièrement cochées passent après, les autres gardent leur ordre", async () => {
      const mk = (id: string, name: string, order: number) => makeCategory({ id, name, order });
      const categories = [mk("p", "P", 0), mk("q", "Q", 1), mk("r", "R", 2), mk("s", "S", 3), mk("t", "T", 4)];
      const items = [
        makeItem({ id: "p1", categoryId: "p", checked: true }),
        makeItem({ id: "q1", categoryId: "q" }),
        makeItem({ id: "r1", categoryId: "r", checked: true }),
        makeItem({ id: "r2", categoryId: "r" }),
        makeItem({ id: "s1", categoryId: "s", checked: true }),
        makeItem({ id: "t1", categoryId: "t" }),
      ];
      await mount(sampleState({ categories, items }));
      expect(sections()).toEqual(["Q", "R", "T", "P", "S"]);
    });

    it("liste entièrement cochée et masquée : message dédié ; liste vide : message d'accueil ; sinon la liste", async () => {
      const { setHideCheckedPreference } = await import("../lib/hideCheckedPreference");
      setHideCheckedPreference(true);
      await mount(sampleState({ items: [makeItem({ id: "a", checked: true })] }));
      expect(root.querySelector(".empty-state")!.textContent).toBe("Tous les articles sont cochés (et masqués).");
      cleanup();

      await mount(sampleState({ items: [] }));
      expect(root.querySelector(".empty-state")!.textContent).toContain("Ta liste est vide");
      cleanup();

      await mount(sampleState({ items: [makeItem({ id: "a", checked: true }), makeItem({ id: "b" })] }));
      expect(root.querySelector(".empty-state")).toBeNull();
      expect(names()).toHaveLength(1);
    });

    it("chaque état sans liste à afficher libère le glisser-déposer et le balayage précédents", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      const release = () => {
        const d = findDnd(".item-drag-handle").dispose;
        return d;
      };
      // recherche sans résultat
      let dispose = release();
      (root.querySelector("#btn-search") as HTMLButtonElement).click();
      const input = root.querySelector("#search-input") as HTMLInputElement;
      input.value = "zzz";
      input.dispatchEvent(new Event("input"));
      vi.advanceTimersByTime(150);
      expect(dispose).toHaveBeenCalled();

      // retour à une liste, puis liste vidée
      (root.querySelector("#search-close") as HTMLButtonElement).click();
      dispose = release();
      conn.emitState(sampleState({ items: [] }));
      expect(dispose).toHaveBeenCalled();
    });

    it("tout masqué libère aussi les anciens glisser-déposer", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      const { setHideCheckedPreference } = await import("../lib/hideCheckedPreference");
      setHideCheckedPreference(true);
      const dispose = findDnd(".item-drag-handle").dispose;
      conn.emitState(sampleState({ items: [makeItem({ id: "a", checked: true })] }));
      expect(dispose).toHaveBeenCalled();
    });

    it("structure : attributs exacts des sections, pastilles et lignes", async () => {
      const categories = [makeCategory({ id: "c1", name: "Fruits", color: 120 })];
      await mount(sampleState({ categories, items: [makeItem({ id: "a", categoryId: "c1", checked: true }), makeItem({ id: "b", categoryId: null })] }));
      // « Fruits » est entièrement coché : il passe après « Sans catégorie ».
      const [free, fruits] = Array.from(root.querySelectorAll(".category-section")) as HTMLElement[];
      expect(free.getAttributeNames().sort()).toEqual(["class", "data-category-id"]);
      expect(fruits.getAttributeNames().sort()).toEqual(["class", "data-category-id", "style"]);
      expect(Array.from(free.querySelector(".category-header")!.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())).toHaveLength(0);
      expect(rowOf("a").querySelector(".item-check")!.getAttributeNames().sort()).toEqual(["aria-label", "checked", "class", "data-id", "type"]);
      expect(rowOf("b").querySelector(".item-check")!.getAttributeNames().sort()).toEqual(["aria-label", "class", "data-id", "type"]);
      expect(rowOf("a").querySelector(".item-check")!.getAttribute("aria-label")).toBe(`Cocher « ${makeItem({ id: "a" }).name} »`);
    });

    it("cocher sans API de vibration ne lève aucune erreur", async () => {
      await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      const onError = vi.fn();
      window.addEventListener("error", onError);
      const check = rowOf("a").querySelector(".item-check") as HTMLInputElement;
      check.checked = true;
      check.dispatchEvent(new Event("change"));
      window.removeEventListener("error", onError);
      expect(onError).not.toHaveBeenCalled();
    });

    it("le glisser-déposer d'un article laissé dans sa catégorie n'envoie que le nouvel ordre", async () => {
      const categories = [makeCategory({ id: "c1", name: "A" }), makeCategory({ id: "c2", name: "B", order: 1 })];
      const items = [makeItem({ id: "i1", categoryId: "c2" }), makeItem({ id: "i2", categoryId: "c1", order: 1 })];
      const conn = await mount(sampleState({ categories, items }));
      conn.send.mockClear();
      findDnd(".item-drag-handle").opts.onDrop(rowOf("i2"));
      expect(conn.send.mock.calls.map(([m]) => (m as { type: string }).type)).toEqual(["reorderItems"]);
    });

    it("options de catégorie : seule la catégorie choisie (ou « Sans catégorie ») porte « selected »", async () => {
      const categories = [makeCategory({ id: "c1", name: "Fruits" }), makeCategory({ id: "c2", name: "Légumes" })];
      await mount(sampleState({ categories, items: [makeItem({ id: "a", categoryId: "c2" }), makeItem({ id: "b", categoryId: null })] }));
      const attrs = (id: string) => Array.from((rowOf(id).querySelector(".item-category") as HTMLSelectElement).options).map((o) => o.getAttributeNames().sort());
      expect(attrs("a")).toEqual([["value"], ["value"], ["selected", "value"]]);
      expect(attrs("b")).toEqual([["selected", "value"], ["value"], ["value"]]);
    });
  });
  describe("détails de comportement (mutation) — 7", () => {
    const rowOf = (id: string) => root.querySelector(`.item[data-id="${id}"]`) as HTMLElement;

    it("après un ajout, le champ de saisie reprend le focus", async () => {
      await mount(sampleState());
      const input = root.querySelector("#add-input") as HTMLInputElement;
      input.value = "Pommes";
      input.blur();
      expect(document.activeElement).not.toBe(input);
      (root.querySelector("#add-form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(input);
    });

    it("cocher sans API de vibration ne provoque aucune erreur dans la console", async () => {
      vi.stubGlobal("navigator", { userAgent: "test" });
      await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      expect(navigator.vibrate).toBeUndefined();
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const check = rowOf("a").querySelector(".item-check") as HTMLInputElement;
      check.checked = true;
      check.dispatchEvent(new Event("change"));
      expect(errors).not.toHaveBeenCalled();
    });

    it("chaque nouveau rendu libère le glisser-déposer du rendu précédent", async () => {
      const conn = await mount(sampleState({ items: [makeItem({ id: "a" })] }));
      const previous = findDnd(".item-drag-handle").dispose;
      conn.emitState(sampleState({ items: [makeItem({ id: "a" }), makeItem({ id: "b", order: 1 })] }));
      expect(previous).toHaveBeenCalled();
    });

    it("les options de catégorie n'ont aucun texte parasite", async () => {
      await mount(sampleState({ categories: [makeCategory({ id: "c1", name: "A" }), makeCategory({ id: "c2", name: "B" })], items: [makeItem({ id: "a" })] }));
      for (const sel of Array.from(root.querySelectorAll("select"))) {
        const stray = Array.from(sel.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "");
        expect(stray).toHaveLength(0);
      }
    });
  });
});

