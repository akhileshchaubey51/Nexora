import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { requireAuth } from '../middleware/auth.js';
import { env, isAiConfigured } from '../config/env.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { extractFileContent } from '../services/fileExtractService.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  providerLabel: string,
  prompt: string,
  systemInstruction: string
): Promise<{ text: string; provider: string }> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.25,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const errBody = await res.text();
    throw new AppError(502, 'AI_PROVIDER_ERROR', `${providerLabel} request failed: ${res.status}`, errBody);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return {
    text: json.choices?.[0]?.message?.content || '',
    provider: `${providerLabel.toLowerCase()}:${model}`,
  };
}

async function callConfiguredAi(prompt: string, systemInstruction: string): Promise<{ text: string; provider: string }> {
  if (!isAiConfigured()) {
    throw new AppError(
      503,
      'AI_NOT_CONFIGURED',
      'AI Assistant provider is not configured. Add GROQ_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY in server .env to enable AI generation.'
    );
  }

  if (env.aiProvider === 'gemini' || (env.aiProvider === 'none' && env.geminiApiKey)) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25 },
      }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new AppError(502, 'AI_PROVIDER_ERROR', `Gemini API request failed: ${res.status}`, errBody);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return { text, provider: `gemini:${env.geminiModel}` };
  }

  if (env.aiProvider === 'groq' || (env.aiProvider === 'none' && env.groqApiKey)) {
    return callOpenAiCompatible(
      env.groqBaseUrl,
      env.groqApiKey,
      env.groqModel,
      'Groq',
      prompt,
      systemInstruction
    );
  }

  return callOpenAiCompatible(
    env.openaiBaseUrl,
    env.openaiApiKey,
    env.openaiModel,
    'OpenAI',
    prompt,
    systemInstruction
  );
}

aiRouter.get('/status', (_req, res) => {
  const configured = isAiConfigured();
  const activeProvider =
    env.geminiApiKey && (env.aiProvider === 'gemini' || env.aiProvider === 'none')
      ? `gemini (${env.geminiModel})`
      : env.groqApiKey && (env.aiProvider === 'groq' || env.aiProvider === 'none')
      ? `groq (${env.groqModel})`
      : env.openaiApiKey
      ? `openai (${env.openaiModel})`
      : null;

  res.json({
    configured,
    provider: activeProvider,
    capabilities: {
      liveBrowserCaptions: true,
      aiSummary: configured,
      meetingMemoryQa: configured,
      captionTranslation: configured,
    },
  });
});

aiRouter.post('/meetings/:meetingId/transcript', async (req, res, next) => {
  try {
    const data = z
      .object({
        speaker: z.string().min(1).max(80),
        text: z.string().min(1).max(2000),
        timestamp: z.string(),
        language: z.string().default('en-US'),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const meeting = await prisma.meeting.findUnique({ where: { id: req.params.meetingId } });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    const existing = await prisma.meetingTranscript.findUnique({
      where: { meetingId: meeting.id },
    });

    const segments = Array.isArray(existing?.segmentsJson)
      ? ([...(existing.segmentsJson as Array<Record<string, unknown>>), data] as Prisma.InputJsonValue)
      : ([data] as Prisma.InputJsonValue);

    const transcript = await prisma.meetingTranscript.upsert({
      where: { meetingId: meeting.id },
      update: { segmentsJson: segments, language: data.language },
      create: {
        meetingId: meeting.id,
        segmentsJson: segments,
        language: data.language,
      },
    });

    res.status(201).json({ transcript });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/meetings/:meetingId/summarize', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const meeting = await prisma.meeting.findUnique({
      where: { id: req.params.meetingId },
      include: { transcript: true },
    });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    const segments = Array.isArray(meeting.transcript?.segmentsJson)
      ? (meeting.transcript.segmentsJson as Array<{ speaker?: string; text?: string; timestamp?: string }>)
      : [];

    if (segments.length === 0) {
      throw new AppError(
        400,
        'NO_TRANSCRIPT_AVAILABLE',
        'No transcript segments exist for this meeting yet. Live captions or transcript input must be recorded before generating a summary.'
      );
    }

    const formattedTranscript = segments
      .map((s) => `[${s.timestamp || '00:00'}] ${s.speaker || 'Participant'}: ${s.text || ''}`)
      .join('\n');

    const { text, provider } = await callConfiguredAi(
      `Analyze this meeting transcript and return ONLY strict JSON with keys: summaryText (string), keyPoints (string[]), decisions (string[]), actionItems (array of {title, assignee, priority}), followUps (string[]).\n\nMeeting: ${meeting.title}\nTranscript:\n${formattedTranscript}`,
      'You are NEXORA Meeting Intelligence. Only extract facts explicitly grounded in the transcript. Never invent participants, decisions, or tasks.'
    );

    let parsed: {
      summaryText?: string;
      keyPoints?: string[];
      decisions?: string[];
      actionItems?: Array<{ title: string; assignee?: string; priority?: string }>;
      followUps?: string[];
    } = { summaryText: text, keyPoints: [], decisions: [], actionItems: [], followUps: [] };

    try {
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed.summaryText = text;
    }

    const summary = await prisma.meetingSummary.upsert({
      where: { meetingId: meeting.id },
      update: {
        summaryText: parsed.summaryText || text,
        keyPointsJson: (parsed.keyPoints || []) as Prisma.InputJsonValue,
        decisionsJson: (parsed.decisions || []) as Prisma.InputJsonValue,
        actionItemsJson: (parsed.actionItems || []) as Prisma.InputJsonValue,
        followUpsJson: (parsed.followUps || []) as Prisma.InputJsonValue,
        providerName: provider,
        generatedAt: new Date(),
      },
      create: {
        meetingId: meeting.id,
        summaryText: parsed.summaryText || text,
        keyPointsJson: (parsed.keyPoints || []) as Prisma.InputJsonValue,
        decisionsJson: (parsed.decisions || []) as Prisma.InputJsonValue,
        actionItemsJson: (parsed.actionItems || []) as Prisma.InputJsonValue,
        followUpsJson: (parsed.followUps || []) as Prisma.InputJsonValue,
        providerName: provider,
      },
    });

    res.json({ summary });
  } catch (err) {
    next(err);
  }
});

aiRouter.get('/memory', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const prisma = getPrisma();

    const summaries = await prisma.meetingSummary.findMany({
      where: q
        ? {
            OR: [
              { summaryText: { contains: q, mode: 'insensitive' } },
              { meeting: { title: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : undefined,
      include: {
        meeting: {
          select: {
            id: true,
            code: true,
            title: true,
            endedAt: true,
            scheduledAt: true,
            host: { select: { id: true, profile: true } },
            transcript: { select: { segmentsJson: true, language: true } },
            tasks: { select: { id: true, title: true, status: true, priority: true } },
          },
        },
      },
      orderBy: { generatedAt: 'desc' },
      take: 30,
    });

    res.json({ memories: summaries });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/memory/ask', async (req, res, next) => {
  try {
    const { question } = z.object({ question: z.string().min(2).max(600) }).parse(req.body);
    const prisma = getPrisma();

    const summaries = await prisma.meetingSummary.findMany({
      include: { meeting: { select: { title: true, code: true, endedAt: true } } },
      orderBy: { generatedAt: 'desc' },
      take: 15,
    });

    if (summaries.length === 0) {
      res.json({
        answer: 'No meeting summaries exist in Meeting Memory yet.',
        sources: [],
      });
      return;
    }

    const context = summaries
      .map(
        (s) =>
          `Meeting "${s.meeting.title}" (${s.meeting.code}):\nSummary: ${s.summaryText}\nDecisions: ${JSON.stringify(
            s.decisionsJson
          )}\nActions: ${JSON.stringify(s.actionItemsJson)}`
      )
      .join('\n\n---\n\n');

    const { text, provider } = await callConfiguredAi(
      `Question: ${question}\n\nAuthorized Meeting Memory Context:\n${context}`,
      'Answer concisely using ONLY the provided authorized meeting summaries and decisions. Cite meeting titles.'
    );

    res.json({
      answer: text,
      provider,
      sources: summaries.map((s) => ({
        meetingId: s.meetingId,
        code: s.meeting.code,
        title: s.meeting.title,
      })),
    });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/translate', async (req, res, next) => {
  try {
    const { text, targetLanguage } = z
      .object({
        text: z.string().min(1).max(1000),
        targetLanguage: z.string().min(2).max(40),
      })
      .parse(req.body);

    const { text: translated, provider } = await callConfiguredAi(
      `Translate the following live meeting caption to ${targetLanguage}. Return only the translated text:\n\n${text}`,
      'You are a real-time meeting caption translator. Return only the accurate translation.'
    );

    res.json({ translatedText: translated.trim(), targetLanguage, provider });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/explain', async (req, res, next) => {
  try {
    const data = z
      .object({
        fileId: z.string().optional(),
        title: z.string().min(1).max(200),
        content: z.string().max(25000).optional(),
        contextNotes: z.string().max(4000).optional(),
        mode: z.enum(['brief', 'detailed']).default('brief'),
      })
      .parse(req.body);

    let docText = (data.content || '').trim();
    if (!docText && data.fileId) {
      const prisma = getPrisma();
      const asset = await prisma.fileAsset.findUnique({ where: { id: data.fileId } });
      if (!asset) throw new AppError(404, 'FILE_NOT_FOUND', 'File not found.');
      if (
        asset.visibility === 'PRIVATE' &&
        asset.ownerId !== req.auth!.sub &&
        req.auth!.role !== 'PLATFORM_ADMIN'
      ) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this private file.');
      }
      const extracted = await extractFileContent(asset);
      docText = extracted.extractedText;
    }

    const combinedContext = [
      docText ? `Document Content:\n${docText.slice(0, 14000)}` : '',
      data.contextNotes?.trim() ? `Team / Presenter Notes:\n${data.contextNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    if (!combinedContext) {
      throw new AppError(
        400,
        'NO_EXPLANATION_CONTEXT',
        'No readable text was found in this image/file yet. Add a short note or caption first so AI can elaborate on it.'
      );
    }

    const modePrompt =
      data.mode === 'brief'
        ? `Give a clear, crisp BRIEF EXPLANATION of "${data.title}" for a live team meeting:\n1. One-sentence core purpose\n2. 3 to 5 concise bullet takeaways\n3. Main decision or question to discuss.`
        : `Give a thorough DETAILED EXPLANATION & ELABORATION of "${data.title}" for a live team meeting:\n1. Executive Overview\n2. Section-by-Section / Concept Breakdown\n3. Key Risks, Dependencies & Practical Implications\n4. Recommended Discussion Questions & Actionable Next Steps.`;

    const { text, provider } = await callConfiguredAi(
      `${modePrompt}\n\n${combinedContext}`,
      'You are NEXORA Whiteboard Intelligence. Explain uploaded meeting files, PDFs, docs, and notes clearly and accurately grounded strictly in the provided content.'
    );

    res.json({
      mode: data.mode,
      explanation: text.trim(),
      provider,
    });
  } catch (err) {
    next(err);
  }
});
