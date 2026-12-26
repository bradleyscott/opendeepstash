import { join } from 'node:path';
import { readCatalogLessons, readJson, writeCatalog } from './store.js';

export class LocalCatalogRepository {
  constructor({ outputDir = 'catalog' } = {}) {
    this.outputDir = outputDir;
  }

  async publish(options) {
    return writeCatalog({ ...options, outputDir: this.outputDir });
  }

  async readIndex() {
    try {
      return await readJson(join(this.outputDir, 'index.json'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async readLessons() {
    return readCatalogLessons({ outputDir: this.outputDir });
  }
}
