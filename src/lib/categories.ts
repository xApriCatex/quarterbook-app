// HMRC's own categories, in plain words. Box numbers are from the SA103F (self-employment) and SA105 (UK property) forms;
// `mtd` is the field name in HMRC's MTD quarterly update, from HMRC's mapping files (data/hmrc/ in the pipeline folder).
// Users never choose a box: they pick the plain name, and the totals then match what HMRC asks for.

export type BusinessKind = 'self' | 'property';
export type Flow = 'in' | 'out';

export type Category = {
  code: string; // stored on each entry; never rename one, add a new one instead
  kind: BusinessKind;
  flow: Flow;
  name: string;
  hint: string; // examples, shown under the name in the picker
  box: string;
  mtd: string;
  disallowable?: boolean; // HMRC doesn't let this reduce your tax
  disallowBox?: string; // where the part HMRC doesn't allow is reported (the whole amount, for client entertaining)
  disallowMtd?: string;
  credit?: boolean; // not taken off profit: it earns a basic-rate tax reduction instead (20% until 5 April 2027, then the higher property basic rate), within HMRC's limits (homes' mortgage interest)
};

export const CATEGORIES: Category[] = [
  // Self-employment: money in
  { code: 'se.turnover', kind: 'self', flow: 'in', name: 'Sales and takings', hint: 'Payments from customers, fees, tips', box: '15', mtd: 'periodIncome.turnover' },
  { code: 'se.otherIncome', kind: 'self', flow: 'in', name: 'Other business income', hint: 'Grants, insurance payouts, selling equipment', box: '16', mtd: 'periodIncome.other' },
  // Self-employment: money out
  { code: 'se.costOfGoods', kind: 'self', flow: 'out', name: 'Stock and materials', hint: 'Things you resell or use up in the work', box: '17', mtd: 'periodExpenses.costOfGoods' },
  { code: 'se.subcontractors', kind: 'self', flow: 'out', name: 'Subcontractors (building trade)', hint: 'Payments under the CIS scheme', box: '18', mtd: 'periodExpenses.paymentsToSubcontractors' },
  { code: 'se.staff', kind: 'self', flow: 'out', name: 'Staff and wages', hint: 'Wages, freelancers you pay, staff costs', box: '19', mtd: 'periodExpenses.wagesAndStaffCosts' },
  { code: 'se.travel', kind: 'self', flow: 'out', name: 'Car, van and travel', hint: 'Fuel, parking, trains, hotels for work', box: '20', mtd: 'periodExpenses.carVanTravelExpenses' },
  { code: 'se.premises', kind: 'self', flow: 'out', name: 'Rent, rates, power and insurance', hint: 'Workshop or office rent, business insurance', box: '21', mtd: 'periodExpenses.premisesRunningCosts' },
  { code: 'se.repairs', kind: 'self', flow: 'out', name: 'Repairs and maintenance', hint: 'Fixing tools, equipment or premises', box: '22', mtd: 'periodExpenses.maintenanceCosts' },
  { code: 'se.office', kind: 'self', flow: 'out', name: 'Phone, software and office', hint: 'Phone bill, stationery, postage, apps', box: '23', mtd: 'periodExpenses.adminCosts' },
  { code: 'se.advertising', kind: 'self', flow: 'out', name: 'Advertising and marketing', hint: 'Ads, website, business cards', box: '24', mtd: 'periodExpenses.advertisingCosts' },
  { code: 'se.entertainment', kind: 'self', flow: 'out', name: 'Client entertaining', hint: "Recorded, but HMRC doesn't let it reduce your tax", box: '24', mtd: 'periodExpenses.businessEntertainmentCosts', disallowable: true,
    disallowBox: '39', disallowMtd: 'periodDisallowableExpenses.businessEntertainmentCostsDisallowable' },
  { code: 'se.interest', kind: 'self', flow: 'out', name: 'Loan interest', hint: 'Interest on business loans', box: '25', mtd: 'periodExpenses.interestOnBankOtherLoans' },
  { code: 'se.bank', kind: 'self', flow: 'out', name: 'Bank and card charges', hint: 'Account fees, card fees, PayPal and Stripe fees', box: '26', mtd: 'periodExpenses.financeCharges' },
  { code: 'se.badDebts', kind: 'self', flow: 'out', name: 'Unpaid invoices written off', hint: 'Money you counted as earned but never got', box: '27', mtd: 'periodExpenses.irrecoverableDebts' },
  { code: 'se.professional', kind: 'self', flow: 'out', name: 'Accountant and legal', hint: 'Accountant, solicitor, professional fees', box: '28', mtd: 'periodExpenses.professionalFees' },
  { code: 'se.other', kind: 'self', flow: 'out', name: 'Other business costs', hint: 'Anything else you need for the work', box: '30', mtd: 'periodExpenses.otherExpenses' },

  // UK property: money in
  { code: 'pr.rent', kind: 'property', flow: 'in', name: 'Rent received', hint: 'Rent from tenants, before any agent fees', box: '20', mtd: 'income.periodAmount' },
  { code: 'pr.otherIncome', kind: 'property', flow: 'in', name: 'Other property income', hint: 'Charges for services, kept deposits', box: '20', mtd: 'income.otherIncome' },
  // QA H1: SA105 boxes 22 and 23 have their own MTD fields, so they are never folded into box 20.
  { code: 'pr.leasePremium', kind: 'property', flow: 'in', name: 'Premium for granting a lease', hint: 'The taxable part of a lump sum for a lease of 50 years or less', box: '22', mtd: 'income.premiumsOfLeaseGrant' },
  { code: 'pr.reversePremium', kind: 'property', flow: 'in', name: 'Reverse premium or inducement', hint: 'A payment you got as an incentive to take on a lease', box: '23', mtd: 'income.reversePremiums' },
  // UK property: money out
  { code: 'pr.premises', kind: 'property', flow: 'out', name: 'Insurance, ground rent and rates', hint: 'Landlord insurance, service charges, council tax when empty', box: '24', mtd: 'expenses.premisesRunningCosts' },
  { code: 'pr.repairs', kind: 'property', flow: 'out', name: 'Repairs and maintenance', hint: 'Fixing the property, safety certificates', box: '25', mtd: 'expenses.repairsAndMaintenance' },
  { code: 'pr.mortgage', kind: 'property', flow: 'out', name: 'Mortgage interest (homes)', hint: 'Interest only; not taken off profit (a tax reduction instead)', box: '44', mtd: 'expenses.residentialFinancialCost', credit: true },
  { code: 'pr.finance', kind: 'property', flow: 'out', name: 'Loan interest (non-residential)', hint: 'Shops, offices and other non-home lets', box: '26', mtd: 'expenses.financialCosts' },
  { code: 'pr.professional', kind: 'property', flow: 'out', name: 'Letting agent, legal and accountant', hint: 'Agent fees, tenant checks, solicitor', box: '27', mtd: 'expenses.professionalFees' },
  { code: 'pr.services', kind: 'property', flow: 'out', name: 'Services and wages', hint: 'Cleaning, gardening, bills you pay for tenants', box: '28', mtd: 'expenses.costOfServices' },
  { code: 'pr.travel', kind: 'property', flow: 'out', name: 'Travel', hint: 'Journeys to the property', box: '29', mtd: 'expenses.travelCosts' },
  { code: 'pr.other', kind: 'property', flow: 'out', name: 'Other property costs', hint: 'Advertising lets, phone, stationery', box: '29', mtd: 'expenses.other' },
];

const BY_CODE = new Map(CATEGORIES.map(c => [c.code, c]));

export function category(code: string): Category | undefined {
  return BY_CODE.get(code);
}

export function categoriesFor(kind: BusinessKind, flow: Flow): Category[] {
  return CATEGORIES.filter(c => c.kind === kind && c.flow === flow);
}

/** The category a new entry starts with when nothing better is known. */
export function defaultCategory(kind: BusinessKind, flow: Flow): string {
  return categoriesFor(kind, flow)[0].code;
}

export const KIND_NAME: Record<BusinessKind, string> = { self: 'Self-employed work', property: 'Rental property' };
