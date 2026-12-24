import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ids, type PassageId } from './corpus.js';

export const references = z.array(z.enum(ids as [PassageId, ...PassageId[]])).min(1).max(4)
  .refine(items => new Set(items).size === items.length, 'Repeat citation');

export function packet<T extends { id: string }>(task: string, instructions: string, cases: T[]) {
  const payload = { version: 1, task, instructions, cases };
  const packetId = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { packetId, ...payload };
}

type Packet = ReturnType<typeof packet>;

// Give a fresh reader only one case. Otherwise a related question might
// expose a study omitted by retrieval or hint at the correct verdict.
export function isolate(batch: Packet) {
  return batch.cases.map(c => packet(batch.task, batch.instructions, [c]));
}

// The CLI recomputes the packet rather than trusting evidence in an answer file.
// An omitted row remains in the denominator. Duplicate IDs never overwrite a miss.
export function readRows<T extends { id: string }>(input: unknown, expected: Packet, schema: z.ZodType<T>) {
  const rows = new Map<string, T>();
  function append(value: unknown, source: Packet) {
    const response = z.strictObject({
      packetId: z.literal(source.packetId),
      rows: z.array(schema).max(source.cases.length),
    }).parse(value);
    for (const row of response.rows) {
      if (rows.has(row.id) || !source.cases.some(c => c.id === row.id)) {
        throw new Error('Duplicate or unknown case ' + row.id);
      }
      rows.set(row.id, row);
    }
  }
  if (Array.isArray(input)) {
    const pending = new Map(isolate(expected).map(p => [p.packetId, p]));
    for (const response of input) {
      const id = z.object({ packetId: z.string() }).parse(response).packetId;
      const source = pending.get(id);
      if (!source) throw new Error('Duplicate or unknown single-case packet');
      pending.delete(id);
      append(response, source);
    }
  } else append(input, expected);
  return rows;
}
