/** Names said as a list in a sentence: "Sunday Worship", "Sunday Worship and Youth", "Sunday Worship, Youth and Kids" */
export function nameList(names: string[], locale = 'en-GB'): string {
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names)
}
