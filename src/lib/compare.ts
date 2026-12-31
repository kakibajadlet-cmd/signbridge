const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

/** Two spellings of the same words become the same string: "What's at 3?" and "what is at three?". */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\bcan't\b/g, 'can not')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/n't\b/g, ' not')
    .replace(/'re\b/g, ' are')
    .replace(/'m\b/g, ' am')
    .replace(/'ll\b/g, ' will')
    .replace(/'d\b/g, ' would')
    .replace(/'ve\b/g, ' have')
    .replace(/'s\b/g, ' is')
    .replace(/\d+/g, (digits) => NUMBERS[Number(digits)] ?? digits)
    .replace(/\bcannot\b/g, 'can not')
    .replace(/\?/g, ' ? ') // A question is not the same as a statement.
    .replace(/[^\p{L}\p{N}?]+/gu, ' ')
    .trim()
}

/** True when two readings of a video differ only in spelling or punctuation. */
export const sameReading = (first: string, second: string) => normalize(first) === normalize(second)

export const isQuestion = (text: string) => /\?["”']?$/.test(text.trim())

/** The same words as a question. */
export const asQuestion = (text: string) => `${text.trim().replace(/[.!…]+$/, '')}?`
