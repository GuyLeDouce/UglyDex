import { notFound } from 'next/navigation';
import { cityEnabled } from '@/server/city';
import { VisitorHome } from '@/components/visitor-home';
export default async function Arrival() {
  if (!(await cityEnabled())) notFound();
  return <VisitorHome />;
}
