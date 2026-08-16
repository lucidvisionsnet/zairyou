function normalizeText(text: string): string {
    return text.toLowerCase().replace(/\s/g, " ");
}

// Complexity of (str1.length * str2.length).
function getLevenshteinDistance(str1: string, str2: string): number {
  // Build a matrix of numerical scores, (str1.length + 1) x (str2.length + 1).
  const track = Array(str2.length + 1).fill(0).map(() =>
      Array(str1.length + 1).fill(0)
  );

  // TypeScript can't tell that our dereferences later on won't result in
  // `undefined`, but we know they're okay due to the way we initialized the
  // matrix, so we unfortunatly have to ! bang the code up everywhere.

  // Count from 0 to strN.length along the corresponding side of the matrix.
  for (let i = 0; i <= str1.length; i++) track[0]![i] = i;
  for (let j = 0; j <= str2.length; j++) track[j]![0] = j;

  // Build the path of least cost by selecting between intentional deletion,
  // insertion, and actual comparison between characters at the same position
  // in the string. We add 1 along the path each time we encounter a
  // non-match (deletion, substitution, swap).
  for (let j = 1; j <= str2.length; j++) {
      for (let i = 1; i <= str1.length; i++) {
          const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
          const above = track[j - 1]![i] + 1;                // Deletion.
          const left = track[j]![i - 1] + 1;                 // Insertion.
          const diagonal = track[j - 1]![i - 1] + indicator; // Substitution.
          track[j]![i] = Math.min(above, left, diagonal);
      }
  }
  // Return cost of shortest path.
  return track[str2.length]![str1.length];
}

export class CompareResult {
  match: boolean = false;
  distance: number = 0;

  constructor(props?: Partial<CompareResult>) {
    if (props) {
      Object.assign(this, props);
    }
  }
}

export function compare(candidate: string, reference: string): CompareResult {
  const normalizedCandidate = normalizeText(candidate);
  const normalizedReference = normalizeText(reference);

  // Exact match?
  if (normalizedCandidate === normalizedReference) {
      return { match: true, distance: 0 };
  }

  const distance = getLevenshteinDistance(normalizedCandidate, normalizedReference);

  // Distance tolerances are different depending on the length of the normalized
  // reference string.
  let threshold = 0;
  if (normalizedReference.length > 7) {
      threshold = 2;
  } else if (normalizedReference.length > 4) {
      threshold = 1;
  }

  return new CompareResult({match: distance <= threshold, distance: distance});
}

