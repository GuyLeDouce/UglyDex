import { practiceRoute } from '@/server/arcade-http';
import { parsePracticeStart } from '@/domain/arcade-contract';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  return practiceRoute(
    request,
    'insquigniationPracticeStart',
    parsePracticeStart,
  );
}
