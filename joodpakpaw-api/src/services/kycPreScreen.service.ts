export interface KycPreScreenResult {
  autoApproved: boolean;
  reason: string;
  riskLevel?: 'normal' | 'elevated';
}

/**
 * Validates a 13-digit Thai National ID using the standard modulo-11 checksum.
 */
export function isValidThaiNationalId(rawId: string): boolean {
  const digits = rawId.replace(/\D/g, '');
  if (digits.length !== 13) return false;
  if (/^(\d)\1{12}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * (13 - i);
  }
  const checkDigit = (11 - (sum % 11)) % 10;
  return checkDigit === Number(digits[12]);
}

/**
 * Human-in-the-Loop KYC local triage guard.
 * Protects sensitive ID and biometric PII under PDPA by avoiding external general-purpose
 * LLM transmission and never auto-approving without a certified eKYC/Liveness provider.
 */
export async function evaluateKycAutoApproval(params: {
  firstName: string;
  lastName: string;
  isBannedAllProperties: boolean;
  hasBannedProperty: boolean;
  idPhotoBuffer: Buffer;
  idPhotoMime: string;
  selfieBuffer: Buffer;
  selfieMime: string;
}): Promise<KycPreScreenResult> {
  if (params.isBannedAllProperties || params.hasBannedProperty) {
    return {
      autoApproved: false,
      riskLevel: 'elevated',
      reason: 'Account has prior suspension history; flagged for elevated manual review.',
    };
  }

  if (!params.idPhotoBuffer?.length || !params.selfieBuffer?.length) {
    return {
      autoApproved: false,
      riskLevel: 'elevated',
      reason: 'Missing or empty KYC image payload; manual review required.',
    };
  }

  return {
    autoApproved: false,
    riskLevel: 'normal',
    reason: 'Human-in-the-Loop KYC policy: queued for single-execution manual Admin review.',
  };
}
