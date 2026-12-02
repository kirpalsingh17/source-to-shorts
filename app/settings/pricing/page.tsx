import { Badge } from "@/components/ui/Badge";
import { Card, Label } from "@/components/ui/Card";
import { InlineNotice } from "@/components/ui/ErrorState";
import { CONTENT_MODEL_NOTES, TARGET_DURATIONS, VIDEO_MODELS } from "@/lib/config/models";
import { getPublicConfig } from "@/lib/config/env";
import { buildSceneDurations } from "@/lib/domain/planning";
import { GOOGLE_PRICING_URL, OPENAI_PRICING_URL, estimateVeoCost, formatRate, formatUsd } from "@/lib/pricing/pricing";
import { getPricingConfig } from "@/lib/pricing/server";
import { ffmpegAvailable } from "@/lib/video/ffmpeg";

/**
 * POC transparency page: which providers/models are configured, the price
 * basis behind every estimate, and local tooling status. Not a billing page.
 */
export default async function PricingSettingsPage() {
  const config = getPublicConfig();
  const pricing = getPricingConfig();
  const ffmpeg = await ffmpegAvailable();
  const demo = config.aiMode === "demo";

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Pricing & configuration</h1>
        <p className="max-w-3xl text-sm text-muted">
          Every estimate in the app is computed from these values by <span className="mono text-ink">lib/pricing/pricing.ts</span>. Change them through environment
          variables, not code. Rates last checked against provider documentation on {pricing.verifiedOn}; provider pricing changes over time.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between">
            <Label>AI mode</Label>
            <Badge tone={demo ? "warning" : "success"} dot>
              {demo ? "DEMO MODE" : "REAL AI MODE"}
            </Badge>
          </div>
          <p className="mt-2 text-sm text-muted">
            {demo
              ? "No provider is called. Analysis, concepts and plans are templated from the source text; clips are placeholder renders. Set AI_MODE=real to use OpenAI + Google video generation."
              : "OpenAI and Google video generation (Gemini Omni Flash) are called for real. Set AI_MODE=demo to work on the UI without spending credits."}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <Row label="Content AI" value={`${config.contentProvider} · ${config.contentModel}`} note={CONTENT_MODEL_NOTES[config.contentModel]} ok={demo || config.keys.openai} okLabel="OPENAI_API_KEY" />
            <Row label="Video" value={`${config.videoProvider} · ${config.videoModel}`} ok={demo || config.keys.google} okLabel="GOOGLE_API_KEY" />
            <Row label="FFmpeg" value={ffmpeg.ok ? ffmpeg.version ?? "available" : "not found"} ok={ffmpeg.ok} okLabel="FFMPEG_PATH" />
          </dl>
        </Card>

        <Card>
          <Label>Defaults</Label>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <Stat label="Aspect ratio" value={config.defaults.aspectRatio} />
            <Stat label="Resolution" value={config.defaults.resolution} />
            <Stat label="Target duration" value={`${config.defaults.targetDuration} sec`} />
            <Stat label="Clips per job in parallel" value={String(config.sceneConcurrency)} />
          </dl>
          <Label className="mt-5">Duration → scene structure</Label>
          <table className="mono mt-2 w-full text-xs">
            <thead className="text-faint">
              <tr>
                <th className="py-1 text-left font-medium">Target</th>
                <th className="py-1 text-left font-medium">Scenes</th>
              </tr>
            </thead>
            <tbody className="text-muted">
              {TARGET_DURATIONS.map((t) => {
                const s = buildSceneDurations(t);
                return (
                  <tr key={t} className="border-t border-line">
                    <td className="py-1.5">{t} s</td>
                    <td className="py-1.5">
                      {s.durations.join(" + ")} = {s.plannedSeconds} s
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-faint">Same at every resolution — Gemini Omni Flash has no resolution/duration pairing requirement.</p>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>Google video generation · per second of generated video</Label>
          <a href={GOOGLE_PRICING_URL} target="_blank" rel="noreferrer" className="text-xs text-accent-text hover:underline">
            Google pricing page
          </a>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="py-2 text-left font-medium">Model</th>
                <th className="py-2 text-left font-medium">360p</th>
                <th className="py-2 text-left font-medium">720p</th>
                <th className="py-2 text-left font-medium">1080p</th>
                <th className="py-2 text-left font-medium">4K</th>
                <th className="py-2 text-left font-medium">40 s video @720p</th>
                <th className="py-2 text-left font-medium">Env override</th>
              </tr>
            </thead>
            <tbody>
              {VIDEO_MODELS.map((m) => {
                const rates = pricing.veoUsdPerSecond[m.id] ?? {};
                const forty = estimateVeoCost(pricing, m.id, "720p", buildSceneDurations(40).durations);
                return (
                  <tr key={m.id} className="border-t border-line">
                    <td className="py-2.5">
                      <span className="text-ink">{m.label}</span>
                      <span className="mono block text-xs text-faint">{m.id}</span>
                    </td>
                    <td className="mono py-2.5 text-muted">{rates["360p"] != null ? formatRate(rates["360p"]) : "—"}</td>
                    <td className="mono py-2.5 text-muted">{rates["720p"] != null ? formatRate(rates["720p"]) : "—"}</td>
                    <td className="mono py-2.5 text-muted">{rates["1080p"] != null ? formatRate(rates["1080p"]) : "—"}</td>
                    <td className="mono py-2.5 text-muted">{rates["4k"] != null ? formatRate(rates["4k"]) : "—"}</td>
                    <td className="mono py-2.5 text-muted">{formatUsd(forty.amountUsd)}</td>
                    <td className="mono py-2.5 text-xs text-faint">
                      PRICE_VEO_{m.envKey}_360P / _720P / _1080P / _4K
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-faint">Audio is included natively (Gemini Developer API).</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>Content AI · per 1M tokens</Label>
            <a href={OPENAI_PRICING_URL} target="_blank" rel="noreferrer" className="text-xs text-accent-text hover:underline">
              OpenAI pricing page
            </a>
          </div>
          <dl className="mt-3 space-y-2 text-sm">
            <Stat label="Model" value={pricing.llm.model} />
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Input" value={`$${pricing.llm.usdPerMillionInputTokens} / 1M`} />
              <Stat label="Output (incl. reasoning)" value={`$${pricing.llm.usdPerMillionOutputTokens} / 1M`} />
            </div>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-faint">
            Estimates assume ~4 characters per token, {pricing.promptOverheadTokens} tokens of prompt overhead, and expected outputs of {pricing.expectedOutputTokens.contentAnalysis} (analysis),{" "}
            {pricing.expectedOutputTokens.concepts} (concepts), {pricing.expectedOutputTokens.videoPlan} (plan), {pricing.expectedOutputTokens.scenePlan} (scene plan) tokens ×{" "}
            {pricing.reasoningMultiplier} for hidden reasoning. Actuals use the token counts the API reports. Overrides: PRICE_LLM_INPUT_PER_1M, PRICE_LLM_OUTPUT_PER_1M.
          </p>
        </Card>
        <Card>
          <Label>Video assembly</Label>
          <p className="mt-1 text-sm text-muted">Local FFmpeg · {formatUsd(pricing.assemblyUsd)} per video. No API cost.</p>
        </Card>
      </div>

      <InlineNotice>
        This is a transparency page for the proof of concept, not a billing page. The app never charges, meters or guarantees any amount; it estimates from the
        configured rates and records provider-reported usage where available.
      </InlineNotice>
    </div>
  );
}

function Row({ label, value, note, ok, okLabel }: { label: string; value: string; note?: string; ok: boolean; okLabel: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-line pt-2 first:border-t-0 first:pt-0">
      <div className="min-w-0">
        <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{label}</dt>
        <dd className="mono truncate text-ink">{value}</dd>
        {note && <dd className="text-xs text-faint">{note}</dd>}
      </div>
      {okLabel ? <Badge tone={ok ? "success" : "danger"}>{ok ? "configured" : `${okLabel} missing`}</Badge> : <Badge tone="neutral">free</Badge>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-bg-elevated px-3.5 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{label}</dt>
      <dd className="mono mt-0.5 truncate text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}
