import { startFixture } from './arcade-fixture';
const f = await startFixture({
  secret: process.env.ARCADE_BRIDGE_SECRET ?? '',
  port: 9099,
});
console.log('fixture arcade at', f.origin);
