import type { ClientMessage, Item, ListState, Priority } from "../../shared/types";
import { historyKey } from "../../shared/historyKey";
import { parseFreeText } from "../../shared/quantity";

// DATA-03 : le serveur est garant de la donnée. Pour chaque message qui en
// modifie une, ce qu'on doit retrouver dans l'état suivant. Le client ne
// calcule rien ici, il compare : seuls le rognage et les bornes de longueur
// appliqués par le serveur (worker/reducer.ts) sont tolérés.
export interface Expectation {
  // Une demande plus récente avec la même clé remplace la précédente.
  key: string;
  // Ce que dit l'alerte quand l'état ne porte pas ce qu'on a envoyé.
  label: string;
  confirmed: (state: ListState) => boolean;
}

export const PRIORITY_LABELS = ["Basse", "Normale", "Haute"] as const;

// Mêmes bornes que le serveur (worker/reducer.ts).
const MAX_NAME_LENGTH = 200;
const MAX_QUANTITY_LENGTH = 40;
const MAX_LIST_NAME_LENGTH = 100;

// Article sans priorité explicite (créé avant l'introduction du champ) : traité comme Normale. Ne fait pas
// confiance à item.priority au-delà de sa forme réelle : data-priority n'est pas échappé à l'affichage.
export const priorityOf = (item: Item): Priority => (item.priority === 0 || item.priority === 2 ? item.priority : 1);

// Un article, une catégorie ou une suggestion supprimé depuis un autre appareil n'a plus rien à enregistrer : pas d'alerte.
const onItem = (id: string, test: (item: Item, state: ListState) => boolean) => (state: ListState) => {
  const item = state.items.find((candidate) => candidate.id === id);
  return item === undefined || test(item, state);
};

// Une catégorie supprimée entre-temps laisse l'élément sans catégorie : le serveur l'accepte.
const categorized = (state: ListState, current: string | null, wanted: string | null): boolean =>
  current === wanted || (wanted !== null && !state.categories.some((category) => category.id === wanted));

const positions = (orderedIds: string[]) => (list: { id: string; order: number }[]) =>
  list.every((entry) => {
    const position = orderedIds.indexOf(entry.id);
    return position === -1 || entry.order === position;
  });

export function expectationFor(msg: ClientMessage, before: ListState | null): Expectation | null {
  switch (msg.type) {
    case "renameList": {
      const name = msg.name.trim().slice(0, MAX_LIST_NAME_LENGTH);
      // Un nom vide est ignoré par le serveur : rien à retrouver.
      if (name === "") return null;
      return { key: "renameList", label: "Le nom de la liste n'a pas été enregistré.", confirmed: (state) => state.name === name };
    }

    case "addItem": {
      const { name, quantity } = parseFreeText(msg.rawText);
      // Un texte sans nom est ignoré par le serveur.
      if (name === "") return null;
      const saved = name.slice(0, MAX_NAME_LENGTH);
      const amount = quantity.slice(0, MAX_QUANTITY_LENGTH);
      return {
        key: `addItem:${msg.id}`,
        label: `L'article « ${saved} » n'a pas été ajouté.`,
        confirmed: (state) => {
          const item = state.items.find((candidate) => candidate.id === msg.id);
          return item !== undefined && item.name === saved && item.quantity === amount && categorized(state, item.categoryId, msg.categoryId);
        },
      };
    }

    case "updateItem": {
      const checks: ((item: Item, state: ListState) => boolean)[] = [];
      const fields: string[] = [];
      if (msg.name !== undefined) {
        const name = msg.name.slice(0, MAX_NAME_LENGTH);
        fields.push("name");
        checks.push((item) => item.name === name);
      }
      if (msg.quantity !== undefined) {
        const quantity = msg.quantity.slice(0, MAX_QUANTITY_LENGTH);
        fields.push("quantity");
        checks.push((item) => item.quantity === quantity);
      }
      if (msg.categoryId !== undefined) {
        const categoryId = msg.categoryId;
        fields.push("categoryId");
        checks.push((item, state) => categorized(state, item.categoryId, categoryId));
      }
      if (msg.priority !== undefined) {
        const priority = msg.priority;
        fields.push("priority");
        checks.push((item) => priorityOf(item) === priority);
      }
      if (msg.photoId !== undefined) {
        const photoId = msg.photoId;
        fields.push("photoId");
        checks.push((item) => (photoId === null ? item.photoId === undefined : item.photoId === photoId));
      }
      if (fields.length === 0) return null;
      const priority = msg.priority;
      return {
        key: `updateItem:${msg.id}:${fields.join("+")}`,
        label: priority !== undefined && fields.length === 1 ? `La priorité « ${PRIORITY_LABELS[priority]} » n'a pas été enregistrée.` : "La modification de l'article n'a pas été enregistrée.",
        confirmed: onItem(msg.id, (item, state) => checks.every((check) => check(item, state))),
      };
    }

    case "toggleItem":
      return {
        key: `toggleItem:${msg.id}`,
        label: msg.checked ? "La coche de l'article n'a pas été enregistrée." : "Le décochage de l'article n'a pas été enregistré.",
        confirmed: onItem(msg.id, (item) => item.checked === msg.checked),
      };

    case "deleteItem":
      return {
        key: `deleteItem:${msg.id}`,
        label: "La suppression de l'article n'a pas été enregistrée.",
        confirmed: (state) => !state.items.some((item) => item.id === msg.id),
      };

    case "clearChecked":
      return {
        key: "clearChecked",
        label: "Le vidage des articles cochés n'a pas été enregistré.",
        confirmed: (state) => !state.items.some((item) => item.checked),
      };

    case "reorderItems":
      return { key: "reorderItems", label: "Le nouvel ordre des articles n'a pas été enregistré.", confirmed: (state) => positions(msg.orderedIds)(state.items) };

    case "addCategory": {
      const name = msg.name.trim().slice(0, MAX_NAME_LENGTH);
      if (name === "") return null;
      return {
        key: `addCategory:${msg.id}`,
        label: `La catégorie « ${name} » n'a pas été ajoutée.`,
        confirmed: (state) => state.categories.find((category) => category.id === msg.id)?.name === name,
      };
    }

    case "renameCategory": {
      const name = msg.name.trim().slice(0, MAX_NAME_LENGTH);
      if (name === "") return null;
      return {
        key: `renameCategory:${msg.id}`,
        label: "Le nom de la catégorie n'a pas été enregistré.",
        confirmed: (state) => {
          const category = state.categories.find((candidate) => candidate.id === msg.id);
          return category === undefined || category.name === name;
        },
      };
    }

    case "deleteCategory":
      return {
        key: `deleteCategory:${msg.id}`,
        label: "La suppression de la catégorie n'a pas été enregistrée.",
        confirmed: (state) => !state.categories.some((category) => category.id === msg.id),
      };

    case "reorderCategories":
      return {
        key: "reorderCategories",
        label: "Le nouvel ordre des catégories n'a pas été enregistré.",
        confirmed: (state) => positions(msg.orderedIds)(state.categories),
      };

    case "setCategoryColor":
      return {
        key: `setCategoryColor:${msg.id}`,
        label: "La couleur de la catégorie n'a pas été enregistrée.",
        confirmed: (state) => {
          const category = state.categories.find((candidate) => candidate.id === msg.id);
          return category === undefined || category.color === (msg.color ?? undefined);
        },
      };

    case "deleteHistoryEntry":
      return {
        key: `deleteHistoryEntry:${msg.key}`,
        label: "La suppression de la suggestion n'a pas été enregistrée.",
        confirmed: (state) => !state.history.some((entry) => entry.key === msg.key),
      };

    case "updateHistoryEntry": {
      const checks: ((state: ListState) => boolean)[] = [];
      const fields: string[] = [];
      const label = msg.label?.trim() ?? "";
      if (label !== "") {
        // Renommée, ou fusionnée dans la suggestion qui portait déjà ce nom : la clé change.
        const newKey = historyKey(label);
        fields.push("label");
        checks.push((state) => state.history.some((entry) => entry.key === newKey) && (newKey === msg.key || !state.history.some((entry) => entry.key === msg.key)));
      }
      if (msg.categoryId !== undefined) {
        const categoryId = msg.categoryId;
        fields.push("categoryId");
        // La suggestion peut avoir changé de clé (renommage) : on la retrouve par l'une ou l'autre.
        const keys = label === "" ? [msg.key] : [msg.key, historyKey(label)];
        checks.push((state) => {
          const entry = state.history.find((candidate) => keys.includes(candidate.key));
          return entry === undefined || categorized(state, entry.categoryId, categoryId);
        });
      }
      if (fields.length === 0) return null;
      return {
        key: `updateHistoryEntry:${msg.key}:${fields.join("+")}`,
        label: label !== "" && fields.length === 1 ? `« ${label} » n'a pas été enregistré comme nom de la suggestion.` : "La modification de la suggestion n'a pas été enregistrée.",
        confirmed: (state) => checks.every((check) => check(state)),
      };
    }

    case "toggleFavoriteHistoryEntry": {
      // Une bascule : sans l'état de départ, rien à comparer.
      const start = before?.history.find((entry) => entry.key === msg.key);
      if (start === undefined) return null;
      const wasFavorite = start.favorite === true;
      return {
        key: `toggleFavoriteHistoryEntry:${msg.key}`,
        label: "Le favori n'a pas été enregistré.",
        confirmed: (state) => {
          const entry = state.history.find((candidate) => candidate.key === msg.key);
          return entry === undefined || (entry.favorite === true) !== wasFavorite;
        },
      };
    }

    case "restoreItems":
      return {
        key: `restoreItems:${msg.items.map((item) => item.id).join(",")}`,
        label: "L'annulation de la suppression n'a pas été enregistrée.",
        confirmed: (state) => msg.items.every((restored) => state.items.some((item) => item.id === restored.id)),
      };

    case "restoreCategory":
      return {
        key: `restoreCategory:${msg.category.id}`,
        label: "L'annulation de la suppression n'a pas été enregistrée.",
        confirmed: (state) => state.categories.some((category) => category.id === msg.category.id),
      };

    case "restoreHistoryEntry":
      return {
        key: `restoreHistoryEntry:${msg.entry.key}`,
        label: "L'annulation de la suppression n'a pas été enregistrée.",
        confirmed: (state) => state.history.some((entry) => entry.key === msg.entry.key),
      };

    // Pas d'attente : "sync" ne modifie rien ; l'import est revalidé et fusionné,
    // sans état final comparable à ce qu'on envoie.
    case "sync":
    case "importState":
      return null;
  }
}
