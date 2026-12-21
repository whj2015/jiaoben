import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_INPUT_LENGTH = 150000;
const MAX_SYSTEM_INSTRUCTION_LENGTH = 15000;
const MAX_RESPONSE_LENGTH = 100000;
const MODEL_NAME = 'gemini-helium';

function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });
}

function getErrorInfo(error: unknown): { status: number; message: string } {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return { status: 401, message: 'API_KEY_INVALID: Please check your Gemini API key in Settings > Secrets.' };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return { status: 403, message: 'PERMISSION_DENIED: Please check your Gemini API key permissions in Settings > Secrets.' };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return { status: 429, message: 'RESOURCE_EXHAUSTED: Gemini API quota reached. Please try again later.' };
  }
  if (lower.includes('timeout')) {
    return { status: 504, message: 'AI request timeout' };
  }
  return { status: 500, message: rawMessage || 'Failed to generate content' };
}

function writeSseEvent(res: Response, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/gemini/status', (_req: Request, res: Response) => {
    const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({ configured });
  });

  app.post('/api/gemini/stream', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error: 'MISSING_API_KEY',
        message: 'Gemini API key is not configured on the server.'
      });
      return;
    }

    const body = req.body as {
      input?: unknown;
      systemInstruction?: unknown;
    } | null;

    const input = sanitizeText(body?.input, MAX_INPUT_LENGTH);
    if (!input) {
      res.status(400).json({ error: 'Invalid input' });
      return;
    }

    const systemInstruction = sanitizeText(
      body?.systemInstruction,
      MAX_SYSTEM_INSTRUCTION_LENGTH
    );

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    try {
      const stream = await ai.interactions.create({
        model: MODEL_NAME,
        input,
        system_instruction: systemInstruction || undefined,
        stream: true,
        store: false
      });

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let totalLength = 0;

      for await (const event of stream) {
        if (clientDisconnected) {
          break;
        }
        if (event.event_type === 'step.delta' && event.delta.type === 'text') {
          const text = event.delta.text;
          if (!text) continue;

          if (totalLength + text.length > MAX_RESPONSE_LENGTH) {
            const remaining = MAX_RESPONSE_LENGTH - totalLength;
            if (remaining > 0) {
              writeSseEvent(res, { text: text.slice(0, remaining) });
            }
            break;
          }

          writeSseEvent(res, { text });
          totalLength += text.length;
        }
      }

      if (!clientDisconnected) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (error: unknown) {
      console.error('[Server] Gemini stream error:', error);
      const info = getErrorInfo(error);

      if (!res.headersSent) {
        res.status(info.status).json({ error: info.message });
      } else if (!clientDisconnected) {
        writeSseEvent(res, { error: info.message });
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`EdgeGenius server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
