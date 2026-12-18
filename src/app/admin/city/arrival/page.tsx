import { notFound } from 'next/navigation';
import { cityPreview } from '@/server/city';
import { VisitorHome } from '@/components/visitor-home';
export default async function Arrival() {
  if (!(await cityPreview())) notFound();
  return <VisitorHome />;
}
