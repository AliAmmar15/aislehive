export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`
export const wholeDollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-US')}`
