import { practiceRoute } from '@/server/arcade-http';
import { parsePracticeAdvance } from '@/domain/arcade-contract';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  return practiceRoute(
    request,
    'insquigniationPracticeAdvance',
    parsePracticeAdvance,
  );
}
