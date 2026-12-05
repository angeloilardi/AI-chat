import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({});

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
        const { history = [], message } = req.body;

        if (!message || typeof message !== 'string') {
            return res.status(400).json({ error: 'Message is required' });
        }

        // Use your exact existing Message[] structure, capped to the last 30 turns
        const chat = ai.chats.create({
            model: 'gemini-2.5-flash',
            history: Array.isArray(history) ? history.slice(-30) : [],
        });

        const response = await chat.sendMessage({ message });

        return res.status(200).json({ text: response.text || 'No response' });
    } catch (error) {
        console.error('Gemini API Error:', error);
        return res.status(500).json({ error: 'Failed to generate response' });
    }
}
