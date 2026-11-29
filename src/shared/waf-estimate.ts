export const wafEstimateSample = {
  webAclCents: 500,
  ruleCents: 100,
  perMillionRequestsCents: 60,
  defaultMonthlyRequests: 1_000_000,
  maxMonthlyRequests: 1_000_000_000,
};

export function estimateWaf(enabled: boolean, monthlyRequests: number | string) {
  if (typeof monthlyRequests !== 'number' || !Number.isSafeInteger(monthlyRequests)
    || monthlyRequests < 0 || monthlyRequests > wafEstimateSample.maxMonthlyRequests) return null;

  const proposedCents = wafEstimateSample.webAclCents + wafEstimateSample.ruleCents
    + Math.round(wafEstimateSample.perMillionRequestsCents * monthlyRequests / 1_000_000);
  const currentCents = enabled ? proposedCents : 0;
  return { currentCents, proposedCents, deltaCents: proposedCents - currentCents };
}
