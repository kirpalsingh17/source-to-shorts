/**
 * Pure presentational helpers shared by server and client components alike
 * (no "use client" needed). Kept out of HistoryList.tsx specifically because
 * that file is a client component (it manages delete state) — a server
 * component can't call a function exported from a "use client" module.
 */

import { DocIcon, EditIcon, GlobeIcon, ImageIcon, PlayIcon, SparkIcon } from "@/components/ui/icons";
import type { SourceType } from "@/lib/extraction/normalize";

export function SourceTypeIcon({ type, className = "h-4 w-4" }: { type: SourceType; className?: string }) {
  if (type === "YOUTUBE") return <PlayIcon className={className} />;
  if (type === "WORDPRESS") return <GlobeIcon className={className} />;
  if (type === "TEXT") return <SparkIcon className={className} />;
  if (type === "IMAGE") return <ImageIcon className={className} />;
  if (type === "VIDEO_EDIT") return <EditIcon className={className} />;
  return <DocIcon className={className} />;
}

export function sourceTypeLabel(type: SourceType): string {
  switch (type) {
    case "YOUTUBE":
      return "YouTube";
    case "WORDPRESS":
      return "WordPress";
    case "TEXT":
      return "Direct prompt";
    case "IMAGE":
      return "Image to video";
    case "VIDEO_EDIT":
      return "Video edit";
    default:
      return "Document";
  }
}
