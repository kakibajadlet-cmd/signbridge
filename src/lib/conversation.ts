/** signed: translated by IRIS 5. typed and spoken: from the person who doesn't sign. */
export type MessageKind = 'signed' | 'typed' | 'spoken'

export interface Message {
  id: string
  kind: MessageKind
  text: string
  /** BCP 47 tag of the text, used to pick a matching voice. */
  lang: string
  at: Date
  /** The signer corrected the translation. */
  edited?: boolean
}

export type ConversationAction =
  | { type: 'add'; message: Message }
  | { type: 'edit'; id: string; text: string }
  | { type: 'remove'; id: string }
  | { type: 'clear' }

export function conversationReducer(messages: Message[], action: ConversationAction): Message[] {
  switch (action.type) {
    case 'add':
      // React may replay effects in development; a message id is only ever added once.
      return messages.some(({ id }) => id === action.message.id) ? messages : [...messages, action.message]
    case 'edit':
      return messages.map((message) =>
        message.id === action.id ? { ...message, text: action.text, edited: true } : message,
      )
    case 'remove':
      return messages.filter(({ id }) => id !== action.id)
    case 'clear':
      return []
  }
}
