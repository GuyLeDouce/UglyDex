import Image from 'next/image';
import { setIcons } from '@/domain/set-icons';

export function SetBadge({
  card,
  size,
}: {
  card: { key: string; revealed: boolean };
  size: number;
}) {
  if (!card.revealed) return null;
  const src =
    setIcons[card.key]?.replace('/icons/sets/', '/icons/sets-preview/') ??
    '/icons/status/completes-set.png';
  return (
    <Image
      src={src}
      width={size}
      height={size}
      alt=""
      unoptimized
      loading="lazy"
    />
  );
}
