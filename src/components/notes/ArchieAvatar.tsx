import { cn } from '@/lib/utils';
import { FaceGrinning } from './arcFaceIcons';

export function ArchieAvatar({ className, thinking = false }: { className?: string; thinking?: boolean }) {
  return (
    <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-full border border-accent/25 bg-accent/10 text-accent', className)}>
      <FaceGrinning className={cn('h-[56%] w-[56%]', thinking && 'animate-pulse motion-reduce:animate-none')} />
    </span>
  );
}
