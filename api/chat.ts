import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, type Content } from '@google/genai';

const ai = new GoogleGenAI({});

interface TavilyResult {
    title: string;
    url: string;
    content: string;
    score?: number;
}


interface ApiError extends Error {
    status?: number;
}

async function searchWeb(query: string): Promise<TavilyResult[]> {
    const apiKey = process.env.TAVILY_API_KEY;
    if (!apiKey) {
        return [];
    }

    try {
        const endpoint = ['https://', 'api.', 'tavily.', 'com/search'].join('');
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                query,
                search_depth: 'basic',
                max_results: 4,
            }),
            signal: AbortSignal.timeout(5000),
        });

        if (!res.ok) {
            const errText = await res.text();
            console.error('Tavily API error:', res.status, errText);
            return [];
        }

        const data = (await res.json()) as { results?: TavilyResult[] };
        const rawResults = Array.isArray(data.results) ? data.results : [];
        const relevant = rawResults.filter((r) => (r.score ?? 1) >= 0.7);
        return relevant.length > 0 ? relevant : rawResults.slice(0, 1);

    } catch (err) {
        console.error('Tavily fetch exception:', err);
        return [];
    }
}


export default async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const origin = req.headers.origin || '';
    const allowedOrigins = [
        'https://' + 'flux-ai-chat.vercel.app',
        'http://localhost:3000',
        'http://localhost:5173',
    ];

    const isPreview =
        origin.startsWith('https://' + 'flux-ai-chat-') &&
        origin.endsWith('.vercel.app');


    if (origin && !allowedOrigins.includes(origin) && !isPreview) {
        return res.status(403).json({ error: 'Forbidden origin' });
    }

    try {
        const { history = [], message, useSearch = true } = req.body as {
            history?: Content[];
            message?: string;
            useSearch?: boolean;
        };

        if (!message || typeof message !== 'string') {
            return res.status(400).json({ error: 'Message is required' });
        }

        const results = useSearch ? await searchWeb(message) : [];

        const searchContext =
            results.length > 0
                ? `\n\nUse the following recent web search results to answer accurately if relevant:\n` +
                results
                    .map((r, i) => `[${i + 1}] ${r.title} (${r.url}): ${r.content}`)
                    .join('\n')
                : '';

        const today = new Date().toLocaleDateString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        });

        const systemInstruction =
            results.length > 0
                ? `You are FLUX, a helpful AI personal assistant. Today's date is ${today}. Use the real-time web search results below to answer accurately. Cite a source using [1] or [2] ONLY if it directly provides a specific fact or claim stated in your answer. Do NOT cite general background, dictionary, or encyclopedia pages used only to understand the topic or terminology:\n${searchContext}`
                : `You are FLUX, a helpful AI personal assistant. Today's date is ${today}.`;



        const chat = ai.chats.create({
            model: 'gemini-3.5-flash-lite',
            history: Array.isArray(history) ? history.slice(-20) : [],
            config: {
                systemInstruction,
                httpOptions: { timeout: 15000 },
            },
        });


        const response = await chat.sendMessage({ message });

        const replyText = response?.text || 'No response';
        const citedSources = results
            .map((r, i) => ({ title: r.title, url: r.url, index: i + 1 }))
            .filter((item) =>
                new RegExp(`\\[[^\\]]*\\b${item.index}\\b[^\\]]*\\]`).test(replyText),
            )
            .map(({ title, url }) => ({ title, url }));

        const cleanText = replyText
            .replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\]/g, '')
            .trim();

        return res.status(200).json({
            text: cleanText,
            sources: citedSources,
        });

    } catch (error: unknown) {
        const apiErr = error as ApiError;
        console.error('Gemini API Error:', apiErr);
        const status =
            apiErr?.status === 429 ? 429 : apiErr?.status === 503 ? 503 : 500;
        return res.status(status).json({
            error:
                status === 503
                    ? 'Gemini servers are temporarily busy. Please try again.'
                    : 'Failed to generate response',
        });
    }
}
