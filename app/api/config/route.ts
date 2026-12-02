/** GET /api/config -> non-secret configuration (mode, providers, models, defaults, pricing). */

import { handle, ok } from "@/lib/api/handler";
import { getPublicConfig } from "@/lib/config/env";
import { getPricingConfig } from "@/lib/pricing/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => ok({ config: getPublicConfig(), pricing: getPricingConfig() }));
