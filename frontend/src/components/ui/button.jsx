import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[11.5px] font-extrabold uppercase tracking-[0.12em] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border border-transparent bg-primary text-primary-foreground shadow-[0_10px_24px_-14px_rgba(179,22,29,0.9)] hover:-translate-y-px hover:bg-[#8c0f15]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        outline:
          "border border-[rgba(90,13,16,0.34)] bg-transparent text-[#3f0c0f] shadow-sm hover:border-[#b3161d] hover:bg-[#b3161d]/10 hover:text-[#8c0f15]",
        secondary:
          "border border-[rgba(90,13,16,0.16)] bg-secondary text-secondary-foreground shadow-sm hover:bg-[#e7dac5]",
        ghost: "rounded-[10px] normal-case tracking-normal text-sm font-semibold hover:bg-accent hover:text-accent-foreground",
        link: "rounded-none normal-case tracking-normal text-sm font-bold text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-5 py-2",
        sm: "h-8 px-3.5 text-[10.5px]",
        lg: "h-12 px-7 text-xs",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props} />
  );
})
Button.displayName = "Button"

export { Button, buttonVariants }
