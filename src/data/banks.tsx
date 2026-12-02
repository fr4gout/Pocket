/** Banks in Bangladesh, offered as suggestions when naming a bank, savings or card account.
 *  Any name can still be typed. */
export const BD_BANKS = [
  'Dutch-Bangla Bank (DBBL)',
  'BRAC Bank',
  'City Bank',
  'Islami Bank Bangladesh',
  'Sonali Bank',
  'Janata Bank',
  'Agrani Bank',
  'Rupali Bank',
  'Eastern Bank (EBL)',
  'Prime Bank',
  'Pubali Bank',
  'Mutual Trust Bank (MTB)',
  'Standard Chartered',
  'HSBC',
  'Bank Asia',
  'Dhaka Bank',
  'AB Bank',
  'IFIC Bank',
  'Southeast Bank',
  'United Commercial Bank (UCB)',
  'Mercantile Bank',
  'Trust Bank',
  'ONE Bank',
  'Jamuna Bank',
  'NRB Commercial Bank',
  'Al-Arafah Islami Bank',
  'Social Islami Bank',
  'EXIM Bank',
  'First Security Islami Bank',
  'Shahjalal Islami Bank',
  'Premier Bank',
  'Midland Bank',
  'Community Bank',
  'Uttara Bank',
  'National Bank',
  'Bangladesh Krishi Bank',
  'Standard Bank',
  'Meghna Bank',
  'Modhumoti Bank',
  'South Bangla Agriculture & Commerce Bank (SBAC)',
];

export const BANKISH = new Set(['bank', 'savings', 'credit']);

/** <datalist> with bank suggestions; reference it with list="bd-banks". */
export function BankList() {
  return (
    <datalist id="bd-banks">
      {BD_BANKS.map((b) => (
        <option key={b} value={b} />
      ))}
    </datalist>
  );
}
