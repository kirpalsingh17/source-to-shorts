# Source to Shorts

Turn one document into up to four short videos, each with its own angle, script, editable scene plan, and MP4. Review the plans before spending time or provider credits on rendering.

## Run the demo

Use Node.js 20.11 or later and npm. The install includes FFmpeg and FFprobe for supported platforms. Demo mode uses local placeholder clips and makes no AI provider calls.

```sh
npm ci
```

Copy `.env.example` to `.env` in the project root. The example enables demo mode and points Prisma at a local SQLite database. Use `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in a POSIX shell.

On Windows, create an empty SQLite file before the first migration if it does not already exist. This avoids a Prisma startup error seen when the CLI creates the file itself.

```powershell
if (-not (Test-Path -LiteralPath 'prisma/dev.db')) {
    New-Item -ItemType File -Path 'prisma/dev.db' | Out-Null
}
```

```sh
npm run db:deploy
npm run dev
```

Open [the local app](http://localhost:3000).

1. Choose **Text to video → From a document** and upload [Community Garden Guide](examples/community-garden-guide.md), a fictional sample.
2. Choose two videos and a 16-second target duration. Try: “Make one short video for first-time volunteers about signing in and getting started, and another about watering and cleaning up.”
3. Review and confirm both plans, then start generation. Keep the generation page open while it polls for scene progress.
4. Open the results and play the two separate MP4s. Demo clips have a visible demo label and use placeholder visuals and audio.

`npm run db:seed` is optional. It prepares a sample batch with completed, in-progress, and simulated failed jobs so you can explore the results and retry flow.

## Creation modes

- **Document to video** accepts PDF, DOCX, TXT, or Markdown in the upload form. The planner uses extracted text, so embedded charts and screenshots are unavailable to it.
- **Direct prompt** sends a written prompt to the video provider without the document planning steps.
- **Image to video** takes a prompt and one to three reference images.
- **Video reference** creates a separate output from an uploaded or previously generated video. **Extend a video** adds a scene to an existing job.

The backend also includes WordPress and YouTube ingestion. The main upload form exposes document uploads.

## Use real providers

In your local `.env`, set `AI_MODE=real` and supply `OPENAI_API_KEY` and `GOOGLE_API_KEY`. OpenAI handles text planning and transcription when needed. The current default video model is Gemini Omni Flash. Provider calls require your own access and may incur charges. The app shows generation estimates before rendering.

Real mode sends extracted source text and instructions to the planning provider. It sends scene prompts and any media references required by the selected mode to the video provider. Use source material you have permission to send to those providers. SQLite job records and generated files are stored locally. Run this prototype on localhost.

## How it works

A Next.js interface calls route handlers for document extraction, concept creation, plan review, and generation. Prisma and SQLite store the source text, job status, and scene plans. The selected video provider renders each scene as a clip. FFmpeg joins those clips into a separate MP4 for each job.

Run `npm test` for the existing unit and integration tests, `npm run typecheck` for TypeScript, and `npm run lint` for ESLint.
