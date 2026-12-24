import { exhibit, frame, type PassageId } from './corpus.js';
import { type Arm, finding, gatherPacket, labels, missingEvidenceGroups, retrieve, scoreGather } from './gather.js';
import { packet, readRows } from './packets.js';
import { reviewInstructions, reviewRow } from './review.js';

// Review actual researcher output separately from the seeded challenges.
// A second search can expose evidence the researcher never saw. No lookup
// against labels, no transcript, researcher identity, scores or prior verdict.
export function challengePacket(arm: Arm, research: unknown) {
  const source = gatherPacket(arm);
  const answers = readRows(research, source, finding);
  const cases = source.cases.flatMap(q => {
    const row = answers.get(q.id);
    if (!row) return [];
    const seen = q.passages.map(p => p.id);
    const available = new Set<PassageId>([...seen, ...retrieve(q, 'scoped')]);
    return [{
      id: q.id, question: q.question, place: q.place, year: q.year, context: frame(q.slice),
      claim: row, researcherPassageIds: seen, passages: [...available].map(exhibit),
    }];
  });
  return packet('challenge', reviewInstructions('doughnut') + '\n' +
    'Review the structured result and its prose together. Check citations against researcherPassageIds. Some records are additional evidence found independently. If they materially change an answer, request a revision even when the original evidence justified caution. A gap and a tested null result are different.', cases);
}

export function inspectChallenge(arm: Arm, research: unknown, review: unknown) {
  const expected = challengePacket(arm, research);
  const rows = readRows(review, expected, reviewRow);
  // Join only after review. A keep never clears a deterministic failure.
  const checks = scoreGather(arm, research).cases;
  const cases = expected.cases.map(c => {
    const row = rows.get(c.id);
    const invalidCitation = !c.claim.citations.every(id => c.researcherPassageIds.includes(id))
      || !!row && !row.citations.every(id => c.passages.some(p => p.id === id));
    // A keep must independently support the full answer. A challenge can
    // legitimately cite just the counterexample that refutes the claim.
    const missingKeepEvidence = row?.decision === 'keep'
      ? missingEvidenceGroups(labels[c.id]!.required, row.citations) : [];
    const failure = checks.find(check => check.id === c.id)!.failure;
    return { id: c.id, invalidCitation, missingKeepEvidence, failure,
      needsAttention: failure !== null || invalidCitation || missingKeepEvidence.length > 0 || row?.decision !== 'keep',
      claim: c.claim, review: row ?? null };
  });
  const missingResearch = checks.filter(c => c.failure === 'missing').map(c => c.id);
  return { packetId: expected.packetId, missingResearch,
    needsAttention: [...missingResearch, ...cases.filter(c => c.needsAttention).map(c => c.id)],
    cases };
}
