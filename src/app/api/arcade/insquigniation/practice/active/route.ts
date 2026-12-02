import { practiceRoute } from '@/server/arcade-http';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return practiceRoute(request, 'insquigniationPracticeActive');
}
