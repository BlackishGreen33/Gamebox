"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

import { cn } from "@/utils/cn";

function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

function CollapsibleContent({ className, ...props }: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className={(state) =>
        cn(
          "motion-safe:h-(--collapsible-panel-height) motion-safe:overflow-y-clip motion-safe:transition-[height,opacity] motion-safe:duration-180 motion-safe:ease-out motion-safe:data-ending-style:h-0 motion-safe:data-ending-style:opacity-0 motion-safe:data-starting-style:h-0 motion-safe:data-starting-style:opacity-0",
          typeof className === "function" ? className(state) : className,
        )
      }
      render={(elementProps, { open }) => <div {...elementProps} inert={!open || elementProps.inert} />}
      {...props}
    />
  );
}

export { Collapsible, CollapsibleContent, CollapsibleTrigger };
