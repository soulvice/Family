/*
  Variant has a coloured icon ad the front
*/

import { Badge } from "@/components/ui/badge";

export default function Particle() {
  return (
    <Badge variant="outline">
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full bg-emerald-500"
      />
      Paid
    </Badge>
  );
}
