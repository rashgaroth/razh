import * as React from "react"
import { Dialog as SheetPrimitive } from "radix-ui"
import { cn } from "@/lib/utils"

/**
 * A panel that slides in from the left edge of a page, over its list. It
 * mounts into `container` (the page) rather than the body, so the rail and the
 * rest of the app stay in view. Paper with a hairline edge, no shadow.
 */

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetContent({
  className,
  children,
  container,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  /** The element the sheet covers; it slides in from that element's left edge. */
  container: HTMLElement | null
}) {
  return (
    <SheetPrimitive.Portal container={container}>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="absolute inset-0 z-40 bg-ink/10 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-180 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-240"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "squircle absolute inset-y-0 left-0 z-50 flex w-[min(30rem,100%)] flex-col rounded-r-xl border-r border-hairline bg-paper outline-none",
          // Slides on the drawer curve; exits faster than it enters. Reduced motion keeps only the fade.
          "ease-[cubic-bezier(0.32,0.72,0,1)] data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=closed]:duration-180 data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=open]:duration-240",
          "motion-reduce:data-[state=closed]:fade-out-0 motion-reduce:data-[state=open]:fade-in-0 motion-reduce:[--tw-enter-translate-x:0] motion-reduce:[--tw-exit-translate-x:0]",
          className
        )}
        {...props}
      >
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("text-sm font-semibold", className)} {...props} />
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-2xs text-ink-3", className)} {...props} />
}

export { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle }
