import {
  BrushIcon,
  CarIcon,
  CrosshairIcon,
  Gamepad2Icon,
  type LucideIcon,
  PickaxeIcon,
  PlaneIcon,
  ZapIcon,
} from "lucide-react";

import type { Messages } from "@/libs/i18n/messages";

export const suggestions = [
  { id: "voxelSurvival", icon: PickaxeIcon },
  { id: "inkSamurai", icon: BrushIcon },
  { id: "comicShooter", icon: ZapIcon },
  { id: "flightMission", icon: PlaneIcon },
  { id: "arenaShooter", icon: CrosshairIcon },
  { id: "jungleDrive", icon: CarIcon },
  { id: "kingdomPlatformer", icon: Gamepad2Icon },
] satisfies { id: keyof Messages["suggestions"]; icon: LucideIcon }[];
