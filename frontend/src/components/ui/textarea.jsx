import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[72px] w-full rounded-[10px] border border-[rgba(90,13,16,0.28)] bg-card px-3.5 py-2.5 text-base text-foreground shadow-[inset_0_1px_2px_rgba(90,13,16,0.05)] placeholder:text-muted-foreground focus-visible:border-[#b3161d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b3161d]/25 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />
  );
})
Textarea.displayName = "Textarea"

export { Textarea }
