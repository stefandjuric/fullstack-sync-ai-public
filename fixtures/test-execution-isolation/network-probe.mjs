/** Attempts outbound DNS/HTTP; expected to fail under --network=none. */
import dns from 'node:dns/promises';

try {
  await dns.lookup('example.com');
  console.log('NETWORK_REACHABLE');
  process.exit(0);
} catch {
  console.log('NETWORK_BLOCKED');
  process.exit(2);
}
