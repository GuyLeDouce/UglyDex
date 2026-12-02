import { practiceRoute } from '@/server/arcade-http';
import { parsePracticeChoice } from '@/domain/arcade-contract';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  return practiceRoute(
    request,
    'insquigniationPracticeChoice',
    parsePracticeChoice,
  );
}
