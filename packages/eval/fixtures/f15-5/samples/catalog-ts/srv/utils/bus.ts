import { EventEmitter } from 'node:events';

class Service {
  on(_event: string, _handler: () => void) {
    return this;
  }
}

export class Bus extends EventEmitter {
  init() {
    this.on('restock', () => {});
  }
}

export class FakeService extends Service {
  init() {
    this.on('restock', () => {});
  }
}

export function makeService(cds: any) {
  return class extends cds.ApplicationService {
    init() {
      this.on('READ', 'Products', async () => []);
    }
  };
}

export function dynamicRegistration(srv: any, eventName: string) {
  srv.on(eventName, async () => null);
}
