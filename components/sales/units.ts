/** Items sold by weight can have up to three decimals. */
export const units = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
/** Where every counted sale of one thing is listed. */
export const salesOf = (key: string) => `/sales/items?${new URLSearchParams({ key })}`
