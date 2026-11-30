import type { ReactNode } from "react";
import { Drawer as VaulDrawer } from "vaul";
import { Icon } from "@/lib/icons";

interface ReviewSheetShellStrings {
  title: string;
  description: string;
  closeLabel: string;
}

interface ReviewSheetShellProps {
  isOpen: boolean;
  hideHeader?: boolean;
  isCloseDisabled?: boolean;
  onClose: () => void;
  strings: ReviewSheetShellStrings;
  children: ReactNode;
}

const STYLES = {
  overlay: "fixed inset-0 z-50 bg-scrim",
  content:
    "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-120 flex-col overflow-hidden rounded-t-sheet border-t border-border/50 bg-bg text-ink shadow-sheet outline-none md:max-w-140",
  closeButton:
    "group absolute end-2 top-1 z-10 inline-flex size-12 items-center justify-center rounded-full active:transform-none disabled:opacity-50",
  closeVisual:
    "flex size-8 items-center justify-center rounded-full bg-surface text-primary ring-1 ring-ink/10 transition duration-fast ease-out group-active:scale-95 [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-tint",
  handleRow:
    "relative z-0 flex h-11 w-full shrink-0 items-center justify-center",
  handle: "cursor-grab touch-pan-x active:cursor-grabbing",
  header: "mb-5 shrink-0 ps-4 pe-14 md:ps-6 md:pe-16",
  body: "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] md:px-6",
  title: "text-title font-bold text-balance text-ink",
  srOnly: "sr-only",
} as const;

export function ReviewSheetShell(props: ReviewSheetShellProps) {
  return (
    <VaulDrawer.Root
      open={props.isOpen}
      dismissible={!props.isCloseDisabled}
      onOpenChange={(open) => {
        if (!open && !props.isCloseDisabled) props.onClose();
      }}
    >
      <VaulDrawer.Portal>
        <VaulDrawer.Overlay className={STYLES.overlay} />

        <VaulDrawer.Content className={STYLES.content}>
          <button
            type="button"
            data-vaul-no-drag
            disabled={props.isCloseDisabled}
            onClick={props.onClose}
            aria-label={props.strings.closeLabel}
            className={STYLES.closeButton}
          >
            <span className={STYLES.closeVisual}>
              <Icon name="close" size={20} />
            </span>
          </button>

          <div className={STYLES.handleRow}>
            <VaulDrawer.Handle className={STYLES.handle} />
          </div>

          <div className={props.hideHeader ? STYLES.srOnly : STYLES.header}>
            <VaulDrawer.Title className={STYLES.title}>
              {props.strings.title}
            </VaulDrawer.Title>
            <VaulDrawer.Description className={STYLES.srOnly}>
              {props.strings.description}
            </VaulDrawer.Description>
          </div>

          <div data-vaul-no-drag className={STYLES.body}>
            {props.children}
          </div>
        </VaulDrawer.Content>
      </VaulDrawer.Portal>
    </VaulDrawer.Root>
  );
}
