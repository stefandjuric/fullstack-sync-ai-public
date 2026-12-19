import cds from '@sap/cds';

// Conventional sibling of review-service.cds. Upstream CAP loads @impl first,
// so this file is not the ReviewService implementation.
export default function (srv: cds.Service) {
  srv.on('flag', async () => null);
}
