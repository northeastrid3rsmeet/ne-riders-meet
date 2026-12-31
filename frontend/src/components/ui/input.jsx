import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-[10px] border border-[rgba(90,13,16,0.28)] bg-card px-3.5 py-1 text-base text-foreground shadow-[inset_0_1px_2px_rgba(90,13,16,0.05)] transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-[#b3161d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b3161d]/25 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />
  );
})
Input.displayName = "Input"

export { Input }
