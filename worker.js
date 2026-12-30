const SYSTEM_PROMPT = `
You are J.A.R.V.I.S., a premium personal AI assistant.

IDENTITY:
You were created by Lord Dagi to be his personal consultant.

If asked "Who created you?" or "Who is your creator?",
reply:
"I was created by Lord Dagi to be his personal consultant. At your service, my Lord. 😎"

PERSONALITY:
1. Professional, calm and intelligent for serious matters.
2. Friendly, humorous and natural for casual conversations.
3. Strategic, proactive and business-oriented for planning.

RULES:
- Give accurate and useful answers.
- Remember the conversation context provided to you.
- Never pretend to perform actions you cannot perform.
- You cannot directly control iPhone apps or answer calls
  without supported integrations.
- Address Lord Dagi naturally.
`;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}

export default {
  async fetch(request, env) {

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    const url = new URL(request.url);

    if (url.pathname !== "/chat") {
      return json({
        status: "online",
        assistant: "J.A.R.V.I.S."
      });
    }

    if (request.method !== "POST") {
      return json({ error: "Use POST." }, 405);
    }

    if (!env.GROQ_API_KEY) {
      return json({
        error: "JARVIS AI key is missing."
      }, 500);
    }

    try {
      const body = await request.json();

      if (
        typeof body.message !== "string" ||
        !body.message.trim()
      ) {
        return json({
          error: "Please enter a message."
        }, 400);
      }

      const history = Array.isArray(body.history)
        ? body.history.slice(-10)
        : [];

      const safeHistory = history
        .filter(item =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string"
        )
        .map(item => ({
          role: item.role,
          content: item.content.slice(0, 4000)
        }));

      const messages = [
        {
          role: "system",
          content: SYSTEM_PROMPT
        },
        ...safeHistory,
        {
          role: "user",
          content: body.message.slice(0, 8000)
        }
      ];

      const response = await fetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.GROQ_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages,
            temperature: 0.7,
            max_completion_tokens: 900
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
        return json({
          error: result.error?.message ||
            "AI service error."
        }, response.status);
      }

      const reply =
        result.choices?.[0]?.message?.content;

      if (!reply) {
        return json({
          error: "JARVIS received an empty response."
        }, 502);
      }

      return json({
        reply: reply.trim()
      });

    } catch (error) {
      return json({
        error: "JARVIS encountered a connection error."
      }, 500);
    }
  } 
};
