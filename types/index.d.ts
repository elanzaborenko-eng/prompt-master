export type PmQuestion = { question: string; why?: string; options: string[] }
export type PmAnswer = { question: string; answer: string }
export type PmPhase = 'idle' | 'thinking' | 'asking' | 'writing' | 'result' | 'editing' | 'error'
export type PmFlow = {
  phase: PmPhase
  original: string
  questions: PmQuestion[]
  step: number
  answers: PmAnswer[]
  better: string
  note: string
  message: string
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-master': { flow: Shaped<PmFlow>; chipSeen: boolean; hasDraft: boolean }
  }
}
