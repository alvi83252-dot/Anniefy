import { useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/cn';
import { SectionHeader } from './ui';

export function Shelf({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);

  const scroll = (direction: number) => {
    const node = scroller.current;
    if (!node) return;
    node.scrollBy({ left: direction * Math.max(320, node.clientWidth * 0.8), behavior: 'smooth' });
  };

  return (
    <section className={cn('animate-fade', className)}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        action={
          <div className="flex items-center gap-2">
            {action}
            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={() => scroll(-1)}
                aria-label={`Scroll ${title} left`}
                className="grid h-8 w-8 place-items-center rounded-full border border-line text-fog transition hover:text-chalk"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scroll(1)}
                aria-label={`Scroll ${title} right`}
                className="grid h-8 w-8 place-items-center rounded-full border border-line text-fog transition hover:text-chalk"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        }
      />
      <div
        ref={scroller}
        className="scrollbar-none -mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2"
      >
        {children}
      </div>
    </section>
  );
}
