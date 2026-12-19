"use strict";
// Compiled copy of catalog-service.ts kept beside the source. Analysis must prefer the .ts file.
Object.defineProperty(exports, "__esModule", { value: true });
const cds = require("@sap/cds");
class CatalogService extends cds.ApplicationService {
    async init() {
        this.on('restock', async () => null);
        return super.init();
    }
}
exports.CatalogService = CatalogService;
