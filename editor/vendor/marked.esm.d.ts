export type Token = { type: string; raw: string; text: string; href?: string }
export class Marked {
  constructor(options?: { gfm?: boolean; breaks?: boolean; renderer?: Record<string, unknown> })
  parse(source: string): string
}
