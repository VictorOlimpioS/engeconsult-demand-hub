import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

interface DialogContextValue {
  titleId: string;
  descriptionId: string;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy?: boolean;
  hideCloseButton?: boolean;
  className?: string;
  children: ReactNode;
}

export function Dialog({
  open,
  onOpenChange,
  busy = false,
  hideCloseButton = false,
  className,
  children,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    document.body.style.overflow = "hidden";
    panelRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onOpenChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, busy, onOpenChange]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !busy) {
      onOpenChange(false);
    }
  };

  return createPortal(
    <DialogContext.Provider value={{ titleId, descriptionId }}>
      <div
        data-slot="dialog-backdrop"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
        onMouseDown={handleBackdropMouseDown}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          tabIndex={-1}
          data-slot="dialog"
          className={cn(
            "relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-xl focus:outline-none",
            className,
          )}
        >
          {!hideCloseButton && (
            <button
              type="button"
              onClick={() => {
                if (!busy) {
                  onOpenChange(false);
                }
              }}
              disabled={busy}
              aria-label="Fechar janela"
              className="absolute top-4 right-4 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
          {children}
        </div>
      </div>
    </DialogContext.Provider>,
    document.body,
  );
}

export type DialogHeaderProps = ComponentProps<"div">;

export function DialogHeader({ className, ...props }: DialogHeaderProps) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "flex flex-col gap-1 border-b border-border px-6 py-4 pr-12",
        className,
      )}
      {...props}
    />
  );
}

export type DialogTitleProps = ComponentProps<"h2">;

export function DialogTitle({ className, id, ...props }: DialogTitleProps) {
  const context = useContext(DialogContext);
  return (
    <h2
      id={id ?? context?.titleId}
      data-slot="dialog-title"
      className={cn(
        "text-base font-semibold tracking-tight text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export type DialogDescriptionProps = ComponentProps<"p">;

export function DialogDescription({
  className,
  id,
  ...props
}: DialogDescriptionProps) {
  const context = useContext(DialogContext);
  return (
    <p
      id={id ?? context?.descriptionId}
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export type DialogContentProps = ComponentProps<"div">;

export function DialogContent({ className, ...props }: DialogContentProps) {
  return (
    <div
      data-slot="dialog-content"
      className={cn("flex-1 overflow-y-auto px-6 py-4", className)}
      {...props}
    />
  );
}

export type DialogFooterProps = ComponentProps<"div">;

export function DialogFooter({ className, ...props }: DialogFooterProps) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 border-t border-border bg-muted/40 px-6 py-3 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}
