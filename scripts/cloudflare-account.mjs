// The project account is permanent. Environment and deployment input may only agree.
export const cloudflareAccountId = '1514f5aa90cda572796a699965567bee';

export function assertCloudflareAccount(accountId, env = process.env) {
  if (
    accountId !== cloudflareAccountId ||
    ['CLOUDFLARE_ACCOUNT_ID', 'CF_ACCOUNT_ID'].some(
      (key) => env[key] !== undefined && env[key] !== cloudflareAccountId,
    )
  )
    throw new Error('CLOUDFLARE_ACCOUNT_MISMATCH');
  return cloudflareAccountId;
}
