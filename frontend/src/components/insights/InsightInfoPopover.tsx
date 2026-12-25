import { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";

import { cn } from "@/lib/utils";

export interface InsightInfoPopoverProps {
  title: string;
  items: readonly string[];
  className?: string;
}

export function InsightInfoPopover({
  title,
  items,
  className,
}: InsightInfoPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={cn("relative inline-flex items-center", className)}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="Como é calculado"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((current) => !current);
        }}
        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] focus-visible:ring-offset-1"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label={title}
          className="absolute top-full left-0 z-30 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-md border border-slate-200 bg-popover p-3.5 text-xs text-popover-foreground shadow-lg"
        >
          <p className="mb-2 font-semibold text-foreground">{title}</p>
          <ul className="list-disc space-y-1.5 pl-4 leading-relaxed text-muted-foreground">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
