import { writeCatalog } from './store.js';

export class LocalCatalogRepository {
  constructor({ outputDir = 'catalog' } = {}) {
    this.outputDir = outputDir;
  }

  async publish(options) {
    return writeCatalog({ ...options, outputDir: this.outputDir });
  }
}
