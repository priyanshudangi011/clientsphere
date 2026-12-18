import crypto from 'node:crypto';

export const EMBEDDING_DIM = 384;
export const EMBEDDING_VERSION = 'deterministic-v1-384';

/**
 * Generates a normalized 384-dimensional vector using deterministic token hashing + bigram projection.
 * Allows reproducible, zero-cost, persistent PostgreSQL vector retrieval in test, CI, and mock environments.
 */
export function computeDeterministicEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const cleaned = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    vec[0] = 1;
    return Array.from(vec);
  }

  const features: string[] = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) {
    features.push(`${tokens[i]}_${tokens[i + 1]}`);
  }

  for (const feat of features) {
    const hash = crypto.createHash('sha256').update(feat).digest();
    for (let k = 0; k < 4; k++) {
      const idx = ((hash[k * 2] << 8) | hash[k * 2 + 1]) % EMBEDDING_DIM;
      const sign = (hash[k + 8] & 1) === 0 ? 1 : -1;
      const weight = 1 + (hash[k + 12] % 5) * 0.1;
      vec[idx] += sign * weight;
    }
  }

  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm) || 1;
  const normalized: number[] = new Array(EMBEDDING_DIM);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    normalized[i] = Number((vec[i] / norm).toFixed(6));
  }
  return normalized;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function chunkText(text: string, maxChars = 600, overlap = 80): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length <= maxChars) return [normalized];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(normalized.length, start + maxChars);
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}
