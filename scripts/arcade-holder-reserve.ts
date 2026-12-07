import { logHolderReserveReadiness } from '../src/server/arcade-launch-reserve';
import { db } from '../src/server/db';

try {
  await logHolderReserveReadiness();
} finally {
  await db().$disconnect();
}
