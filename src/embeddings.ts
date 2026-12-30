const model = "text-embedding-3-small";
const dimensions = 1536;

type EmbeddingItem = {
  index: number;
  embedding: number[];
};

const isEmbeddingItem = (item: unknown): item is EmbeddingItem => {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Partial<EmbeddingItem>;
  return Number.isInteger(candidate.index) &&
    Array.isArray(candidate.embedding) &&
    candidate.embedding.length === dimensions &&
    candidate.embedding.every(value => typeof value === "number" && Number.isFinite(value));
};

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY must be configured to use semantic search");
  if (texts.length === 0) return [];

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, input: texts, dimensions }),
  });

  if (!response.ok) {
    throw new Error(`Embedding request failed: HTTP ${response.status}: ${await response.text()}`);
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data)) {
    throw new Error("Embedding response did not contain a data array");
  }

  if (!payload.data.every(isEmbeddingItem) || payload.data.length !== texts.length) {
    throw new Error("Embedding response contained invalid or incomplete vectors");
  }
  const items = payload.data.slice().sort((a, b) => a.index - b.index);

  return items.map((item, index) => {
    if (item.index !== index) {
      throw new Error("Embedding response contained an invalid vector");
    }
    return item.embedding;
  });
}

export const toVectorLiteral = (vector: number[]) => `[${vector.join(",")}]`;
