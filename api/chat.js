


const MAX_MESSAGES = 40;
const MAX_TEXT_CHARS = 8000;
const MAX_INLINE_BYTES = 3 * 1024 * 1024;
const ALLOWED_INLINE_TYPES = new Set(["application/pdf"]);

const config = {
  api: {
    bodyParser: { sizeLimit: "10mb" },
  },
};

function normalizePart(part, budget) {
  if (!part || typeof part !== "object") return null;

  if (typeof part.text === "string") {
    return { text: part.text.slice(0, MAX_TEXT_CHARS) };
  }

  const inline = part.inlineData || part.inline_data;

  if (
    inline &&
    typeof inline.data === "string" &&
    typeof inline.mimeType === "string"
  ) {
    const mimeType = inline.mimeType.toLowerCase();
    const isImage = mimeType.startsWith("image/");

    if (!isImage && !ALLOWED_INLINE_TYPES.has(mimeType)) {
      return null;
    }

    const estimatedBytes = Math.floor(inline.data.length * 0.75);

    if (!inline.data || estimatedBytes > budget.remaining) {
      return null;
    }

    budget.remaining -= estimatedBytes;

    return {
      inlineData: {
        mimeType,
        data: inline.data,
      },
    };
  }

  return null;
}

function buildContents(body) {
  const { messages, message } = body || {};

  if (Array.isArray(messages)) {
    const budget = { remaining: MAX_INLINE_BYTES };

    const contents = messages
      .slice(-MAX_MESSAGES)
      .map((m) => {
        const role = m && m.role === "model" ? "model" : "user";
        const parts = [];

        if (m && Array.isArray(m.parts)) {
          for (const part of m.parts.slice(0, 8)) {
            const normalized = normalizePart(part, budget);
            if (normalized) parts.push(normalized);
          }
        } else if (
          m &&
          typeof m.text === "string" &&
          m.text.trim()
        ) {
          parts.push({
            text: m.text.slice(0, MAX_TEXT_CHARS),
          });
        }

        return { role, parts };
      })
      .filter((item) => item.parts.length > 0);

    while (contents.length && contents[0].role === "model") {
      contents.shift();
    }

    return contents.length ? contents : null;
  }

  if (typeof message === "string" && message.trim()) {
    return message.trim().slice(0, MAX_TEXT_CHARS);
  }

  return null;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");

    return res.status(405).json({
      error: "Method not allowed",
    });
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "مفتاح Gemini API غير مضبوط على الخادم.",
      });
    }

    const contents = buildContents(req.body);

    if (!contents) {
      return res.status(400).json({
        error: "الرجاء إدخال سؤال أو إرفاق ملف.",
      });
    }

    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
    });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents,
      config: {
        systemInstruction:
          "أجب باللغة العربية بشكل مباشر وطبيعي. افحص الصور وملفات PDF المرفقة واستخرج منها المعلومات اللازمة للإجابة. إذا كان الملف غير واضح أو لا يحتوي على المعلومة المطلوبة فاذكر ذلك بوضوح. لا تخترع محتوى غير موجود في المرفقات. عند كتابة المعادلات والرموز الرياضية استخدم LaTeX صحيحاً: للمعادلات داخل السطر استخدم \\( ... \\)، وللمعادلات المستقلة استخدم \\[ ... \\]. لا تضع علامة $ داخل معادلة بدأت بالفعل، وأغلق كل محدد رياضي بشكل صحيح. اكتب الوحدات داخل \\text{...} ضمن المعادلة. لا تنه الرد بعبارات مثل «كيف يمكنني مساعدتك؟» أو «هل تحتاج شيئاً آخر؟».",
      },
    });

    return res.status(200).json({
      reply: response.text || "لم يصل رد نصي من النموذج.",
    });

  } catch (error) {
    console.error("Gemini API error:", error);

    return res.status(500).json({
      error: "حدث خطأ أثناء الاتصال بالنموذج.",
    });
  }
}

module.exports = handler;
module.exports.config = config;
