export function inviteReferralPageEntry(entry: string | null) {
  return entry === 'activation' ? 'activation' : 'direct';
}
