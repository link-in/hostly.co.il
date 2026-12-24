/**
 * Tourists are exempt from Israeli VAT on lodging, so a site shows a visitor
 * from abroad a lower price than it shows a guest in Israel. The hosted reader
 * is such a visitor.
 */
export const VAT_PERCENT = 18

/** The price with VAT, in whole shekels as the sites show it. */
export const addVat = (price: number): number => Math.round((price * (100 + VAT_PERCENT)) / 100)
