import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "koikimanke",
    compatibilityDate: "2025-09-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      PHOTOS: bindings.r2({ name: "koikimanke-photos" }),
      LIST_ROOM: bindings.durableObject({ worker: "koikimanke", exportName: "ListRoom" }),
    },
    // Remplace les `migrations` de l'ancien wrangler.json. La classe existe déjà
    // en production avec un stockage SQLite : ne jamais changer `storage`, ni
    // retirer l'entrée sans tombstone (les listes seraient perdues).
    exports: {
      ListRoom: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
