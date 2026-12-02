"use client";

import { Badge } from "@/components/ui/Badge";
import type { AssetDto } from "@/lib/domain/dto";

interface Props {
  asset: AssetDto;
  aspectRatio: string;
  title: string;
  className?: string;
}

/** One player per video. Never a combined timeline. */
export function VideoPlayer({ asset, aspectRatio, title, className = "" }: Props) {
  return (
    <div className={`relative overflow-hidden rounded-xl border border-line bg-black ${className}`} style={{ aspectRatio: aspectRatio === "9:16" ? "9 / 16" : "16 / 9", maxWidth: "100%" }}>
      <video key={asset.url} controls preload="metadata" playsInline className="h-full w-full" aria-label={title}>
        <source src={asset.url} type="video/mp4" />
        Your browser cannot play this video.
      </video>
      {asset.isDemo && (
        <div className="pointer-events-none absolute left-2 top-2">
          <Badge tone="warning">Demo placeholder</Badge>
        </div>
      )}
    </div>
  );
}
