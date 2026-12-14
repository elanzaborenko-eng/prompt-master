import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { PmAnswer, PmFlow, PmQuestion } from '../types'

// Prompt Master: improves a rough prompt before it is sent.
// It only ever fills the prompt box; the person always presses send.

const IDLE: PmFlow = {
  phase: 'idle',
  original: '',
  questions: [],
  step: 0,
  answers: [],
  better: '',
  note: '',
  message: '',
}

const flow = atom({ plugin: 'prompt-master', key: 'flow' } as const, IDLE, { shape: 'flow-1' })
const chipSeen = atom({ plugin: 'prompt-master', key: 'chipSeen' } as const, false)
const hasDraft = atom({ plugin: 'prompt-master', key: 'hasDraft' } as const, false)

const ASK_MODEL = 'sonnet'
const WRITE_MODEL = 'opus'
// shortcut: 25 only stops a runaway reply from flooding the band; the model decides the real count.
const MAX_QUESTIONS = 25

const ASK_SYSTEM = `You help a person turn a rough prompt into an excellent prompt for Claude. Right now your only job is to pick the few questions whose answers would make the final prompt much better.
You get RECENT CHAT (what the person and Claude already talked about; it may be empty at the start of a chat) and the ROUGH PROMPT.
Step 1: Work out what they are really trying to get done. Read the rough prompt IN LIGHT OF THE CHAT: words like "it", "that", "the text", "him", "the site", "do the same" usually point at something already discussed. Resolve them from the chat.
Step 2: Go through these topics. For each, decide if it is already known from the rough prompt OR the chat, or can be safely assumed from them:
1. goal: why they want it, what it is for, what happens next with the result
2. audience: who it is for, or where it will be used
3. success: what a great result looks like (an example, a reference, a tone, a standard to beat)
4. must-haves and limits: details, facts or material that must be included, and anything to avoid
5. format: format, length and level of detail
6. approach: anything about how Claude should work (research first, give options, ask before acting, depth)
Ask about a topic only if it is truly unknown AND the answer would clearly change the result. If the chat already settles it, do NOT ask. A short, simple, clear request needs 0 or 1 questions; a big or vague one (a business plan, a website, an app, a campaign, an important message) deserves as many questions as it takes to make the prompt excellent. There is no fixed limit: ask every question whose answer would clearly improve the result, and none that would not.
Questions must be about THIS prompt's actual subject, naming it (e.g. "Who is the launch email for?", not "Who is this for?"). Never generic. Never ask something the chat already answers. Most important first.
Each question is short and plain (under 14 words). Give 3 answer options that are realistic for this exact prompt and chat (under 7 words each), most likely first. Add "why": under 12 words, how the answer will improve the prompt.
Reply with JSON only, no other text:
{"goal":"<one line: what they want, with chat references resolved>","known":"<one line: what the chat already tells us>","questions":[{"question":"...","why":"...","options":["...","...","..."]}]}`

const WRITE_SYSTEM = `You are an expert prompt engineer. You rewrite a person's rough prompt into an excellent, ready-to-send prompt for Claude. You do NOT answer or carry out the prompt.
The prompt will be sent into a chat (possibly a brand-new one). You get RECENT CHAT, the ROUGH PROMPT and the person's ANSWERS to a few questions.
Use the chat to resolve what the rough prompt refers to ("it", "that", "the text", names, projects, apps) and put the relevant details into Context, so the prompt stands on its own. Only use details that are actually in the chat, the prompt or the answers.
What makes a prompt excellent, apply all of it:
- A specific expert role that fits the task.
- The goal and the WHY behind it, so Claude can make good judgment calls.
- A clear, concrete task; for multi-part work, numbered steps in a sensible order.
- Every useful detail from the prompt, chat and answers, stated precisely (names, numbers, links, examples, tone).
- Explicit requirements: what must be included, what to avoid, limits.
- A precise output format: structure, length, tone, and what to deliver first.
- Clear success criteria and a quality check Claude runs before answering.
- If the task truly cannot start without information nobody has given, tell Claude to ask about it first rather than guess.
Use exactly this structure, each label on its own line followed by its text (Steps may be a numbered list on the lines below its label; leave Steps out for simple tasks):
Role: who Claude should act as
Goal: what the person wants to achieve and why
Task: exactly what to do
Steps: numbered steps, only for multi-part work
Context: who it is for and every detail that matters, from the chat and answers too
Requirements: must include, must avoid, limits
Format: structure, length, tone
Quality check: what Claude must verify before answering
Rules:
- Keep the person's meaning, and keep their own words where they already work.
- Never invent facts about the person, their business, their products, their numbers, names or dates. Facts from the chat or answers are fine; made-up ones are not.
- If a detail only the person can supply is still unknown (a name, a number, a link), write it as [fill this in: ...] so they can fill it in before sending. Don't also tell Claude to ask about the same detail.
- Address Claude directly ("You are...", "Write..."). Plain, specific, no fluff, no filler adjectives. Thorough beats short, but every line must earn its place.
Reply in exactly this form and nothing else:
CHANGES:
- <what you improved and why, under 20 words>
- <2 to 4 lines like this>
---
<the improved prompt>`

const parseQuestions = (text: string): PmQuestion[] => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  try {
    const data = JSON.parse(text.slice(start, end + 1)) as { questions?: unknown }
    if (!Array.isArray(data.questions)) return []
    return data.questions
      .filter((one): one is { question: string; options?: unknown } =>
        typeof one === 'object' && one !== null && typeof (one as { question?: unknown }).question === 'string')
      .slice(0, MAX_QUESTIONS)
      .map(one => ({
        question: one.question.trim(),
        why: typeof (one as { why?: unknown }).why === 'string' ? String((one as { why?: unknown }).why).trim() : '',
        options: Array.isArray(one.options)
          ? one.options.filter((o): o is string => typeof o === 'string' && o.trim() !== '').slice(0, 3)
          : [],
      }))
  } catch {
    return []
  }
}

const LABELS = /^(Role|Goal|Task|Steps|Context|Requirements|Format|Quality check)\s*:\s*(.*)$/i

const parseRewrite = (text: string): { better: string; note: string } => {
  const cleaned = text.replace(/^\s*```[a-z]*\n?|\n?```\s*$/g, '').trim()
  let head = ''
  let better = cleaned
  // Only a CHANGES/NOTE header opens a notes block; a bare "---" in the prompt is kept.
  if (/^(CHANGES|NOTE)\s*:/i.test(cleaned)) {
    const lines = cleaned.split('\n')
    const sep = lines.findIndex(line => line.trim() === '---')
    // No separator: the notes end where the first labeled section starts.
    const end = sep >= 0 ? sep : lines.findIndex(line => LABELS.test(line.replace(/^\*\*|\*\*/g, '')))
    if (end > 0) {
      head = lines.slice(0, end).join('\n')
      better = lines.slice(sep >= 0 ? end + 1 : end).join('\n')
    } else better = '' // notes only, no prompt: shown as an error with Try again
  }
  const changes = head
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !/^(CHANGES|NOTE)\s*:?\s*$/i.test(line))
    .map(line => line.replace(/^(CHANGES:\s*|NOTE:\s*|[-*•]\s*)/i, ''))
    .filter(line => line !== '')
  const note = changes.length > 0 ? changes.map(line => `• ${line}`).join('\n') : '• Restructured into a complete, clear prompt.'
  better = better.replace(/^\s*```[a-z]*\n?|\n?```\s*$/g, '').trim()
  return { better, note }
}

// Splits the better prompt into its labeled parts so each gets its own block.
const splitSections = (text: string): { label: string; text: string }[] => {
  const out: { label: string; text: string }[] = []
  for (const line of text.split('\n')) {
    const m = line.replace(/^\*\*|\*\*/g, '').match(LABELS)
    if (m) {
      out.push({ label: m[1] ?? '', text: (m[2] ?? '').trim() })
    } else if (out.length > 0) {
      const last = out[out.length - 1]!
      last.text = last.text === '' ? line.trim() : `${last.text}\n${line}`
    } else if (line.trim() !== '') {
      out.push({ label: '', text: line })
    }
  }
  return out.map(one => ({ ...one, text: one.text.trim() })).filter(one => one.label !== '' || one.text !== '')
}

const answersBlock = (answers: readonly PmAnswer[]) =>
  answers.length === 0
    ? 'The person answered no questions.'
    : answers.map(a => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n')

// Each run gets a number; results from an older, cancelled run are ignored.
const live = { run: 0, editText: '', lastDraft: false, chat: '' }

const CHAT_TURNS = 24
const CHAT_PER_MESSAGE = 1200
const CHAT_TOTAL = 12000

// The recent chat as plain text, newest kept, so the model can tell what the
// rough prompt refers to. Tool calls are named, not dumped.
async function readChat($: EngineInterface): Promise<string> {
  try {
    const rows = await $.session.messages({ last: CHAT_TURNS })
    if (!Array.isArray(rows)) return ''
    const lines: string[] = []
    for (const row of rows) {
      let text = (row.text ?? '').trim()
      const tools = (row.toolUses ?? []).map(t => t.tool).filter(Boolean)
      if (text === '' && tools.length === 0) continue
      if (text.length > CHAT_PER_MESSAGE) text = `${text.slice(0, CHAT_PER_MESSAGE)} …`
      const used = tools.length > 0 ? ` [used: ${[...new Set(tools)].join(', ')}]` : ''
      lines.push(`${row.role === 'user' ? 'PERSON' : 'CLAUDE'}: ${text}${used}`)
    }
    let out = lines.join('\n\n')
    if (out.length > CHAT_TOTAL) out = `… ${out.slice(out.length - CHAT_TOTAL)}`
    return out
  } catch {
    return ''
  }
}

const chatBlock = () => (live.chat === '' ? 'RECENT CHAT: (none, this is the start of the chat)' : `RECENT CHAT:\n${live.chat}`)

async function reset($: EngineInterface) {
  live.run += 1
  await update($, flow, () => IDLE)
}

async function fail($: EngineInterface, mine: number, message: string) {
  if (mine !== live.run) return
  await update($, flow, (f): PmFlow => ({ ...f, phase: 'error', message }))
}

async function write($: EngineInterface, mine: number) {
  const f = await read($, flow)
  await update($, flow, (x): PmFlow => ({ ...x, phase: 'writing' }))
  const reply = await $.model.complete({
    model: WRITE_MODEL,
    system: WRITE_SYSTEM,
    prompt: `${chatBlock()}\n\nROUGH PROMPT:\n${f.original}\n\nANSWERS TO QUESTIONS (a skipped question means: leave it open, use [fill this in: ...] only if it really matters):\n${answersBlock(f.answers)}`,
    maxTokens: 8000,
    thinking: true,
    timeoutMs: 150000,
  })
  if (mine !== live.run) return
  if (!reply.isAnswered) {
    await fail($, mine, `Couldn't reach the model (${reply.reason}). Try again.`)
    return
  }
  const { better, note } = parseRewrite(reply.text)
  if (better === '') {
    await fail($, mine, 'The rewrite came back empty. Try again.')
    return
  }
  live.editText = better
  await update($, flow, (x): PmFlow => ({ ...x, phase: 'result', better, note }))
}

async function start($: EngineInterface, original: string) {
  const text = original.trim()
  if (text === '') {
    $.ui.toast('Prompt Master: type your rough prompt in the box first, then click ✦ Prompt Master.')
    return
  }
  live.run += 1
  const mine = live.run
  await update($, flow, (): PmFlow => ({ ...IDLE, phase: 'thinking', original: text }))
  live.chat = await readChat($)
  if (mine !== live.run) return
  const reply = await $.model.complete({
    model: ASK_MODEL,
    system: ASK_SYSTEM,
    prompt: `${chatBlock()}\n\nROUGH PROMPT:\n${text}`,
    maxTokens: 4000,
    effort: 'low',
    timeoutMs: 60000,
  })
  if (mine !== live.run) return
  const questions = reply.isAnswered ? parseQuestions(reply.text) : []
  if (questions.length === 0) {
    await write($, mine)
    return
  }
  await update($, flow, (x): PmFlow => ({ ...x, phase: 'asking', questions, step: 0, answers: [] }))
}

async function answer($: EngineInterface, value: string | null) {
  const mine = live.run
  const f = await read($, flow)
  if (f.phase !== 'asking') return
  const q = f.questions[f.step]
  if (q === undefined) return
  const answers = value === null || value.trim() === '' ? f.answers : [...f.answers, { question: q.question, answer: value.trim() }]
  const step = f.step + 1
  if (step < f.questions.length) {
    await update($, flow, (x): PmFlow => ({ ...x, answers, step }))
    return
  }
  await update($, flow, (x): PmFlow => ({ ...x, answers, step }))
  await write($, mine)
}

async function use($: EngineInterface, text: string) {
  const filled = await $.prompt.fill({ text, mode: 'replace' })
  await reset($)
  $.ui.toast(filled.isFilled ? 'Better prompt is in your box. Press send when you are ready.' : "Couldn't reach the prompt box. Copy it from above instead.")
}

async function begin($: EngineInterface) {
  const f = await read($, flow)
  if (f.phase === 'thinking' || f.phase === 'writing') return
  const { text } = await $.prompt.read()
  await start($, text)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'prompt-master',
      description: 'Improve your prompt before you send it (never sends anything; works as the first message of a new chat)',
      argumentHint: '<your rough prompt>',
      immediate: true,
    })
    return next(e)
  })

  on('command.run', { command: 'prompt-master' }, async ($, e) => {
    const typed = e.args.trim()
    const source = typed !== '' ? typed : (await $.prompt.read()).text
    if (source.trim() === '') {
      return {
        text: 'Prompt Master: type /prompt-master followed by your rough prompt, or type it in the box and click ✦ Prompt Master.',
        isTextDisplayOnly: true,
      }
    }
    void start($, source)
    return { text: '✦ Prompt Master is improving your prompt (nothing was sent to Claude). Look just above the prompt box.', isTextDisplayOnly: true }
  })

  on('prompt.change', async ($, e, next) => {
    const isDraft = e.text.trim() !== ''
    if (isDraft !== live.lastDraft) {
      live.lastDraft = isDraft
      await update($, hasDraft, () => isDraft)
    }
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    const data = e.data as { type?: string } | null
    if (data?.type === 'mounted') await update($, chipSeen, () => true)
    if (data?.type === 'open') await begin($)
    return next(e)
  })

  // The chip beside the message box.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.props.maxColumns < 15) return next(e)
    const elements = $.ui.resolve(e)
    if (!('Client' in elements)) return next(e)
    const { Box, Client } = elements
    const f = await read($, flow)
    const isBusy = f.phase === 'thinking' || f.phase === 'writing'
    return (
      <Box width={15}>
        <Client key="chip" module="./chip.ts" props={{ isBusy }} width={15} />
      </Box>
    )
  })

  // The band above the prompt box: the questions, the result, and a
  // fallback button where the chip is not drawn.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const f = await read($, flow)
    const { Box, Button, Input, Text } = $.ui.resolve(e)

    if (f.phase === 'idle') {
      // Always shown, in every chat, so the button is never missing.
      return (
        <Box>
          <Button key="open" label="✦ Prompt Master" hotkey="p" onPress={() => begin($)} />
        </Box>
      )
    }

    const close = <Button key="close" label="Close" dimColor onPress={() => reset($)} />
    const header = (step: string) => (
      <Box flexDirection="row" justifyContent="space-between">
        <Text color="magenta" bold>
          ✦ Prompt Master
        </Text>
        <Text dimColor>{step}</Text>
      </Box>
    )
    const card = (body: RenderChildren) => (
      <Box flexDirection="column" borderStyle="round" borderColor="magenta" paddingX={2} paddingY={1} gap={1}>
        {body}
      </Box>
    )

    if (f.phase === 'thinking' || f.phase === 'writing') {
      return card(
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Text>
            <Text color="magenta" bold>
              ✦ Prompt Master
            </Text>
            <Text dimColor>{f.phase === 'thinking' ? '   reading your prompt and the chat…' : '   writing a much better prompt (this can take up to a minute)…'}</Text>
          </Text>
          {close}
        </Box>,
      )
    }

    if (f.phase === 'error') {
      return card(
        <Box flexDirection="column" gap={1}>
          {header('something went wrong')}
          <Text>{f.message}</Text>
          <Box flexDirection="row" gap={2}>
            <Button key="retry" label="Try again" variant="primary" onPress={() => start($, f.original)} />
            {close}
          </Box>
        </Box>,
      )
    }

    if (f.phase === 'asking') {
      const q = f.questions[f.step]
      if (q === undefined) return next(e)
      return card(
        <Box flexDirection="column" gap={1}>
          {header(`question ${f.step + 1} of ${f.questions.length}`)}
          <Text bold>{q.question}</Text>
          {q.why ? <Text dimColor>{`Why it helps: ${q.why}`}</Text> : null}
          <Box flexDirection="row" flexWrap="wrap" columnGap={2} rowGap={1}>
            {q.options.map((option, i) => (
              <Button key={`opt-${f.step}-${i}`} label={option} hotkey={String(i + 1)} onPress={() => answer($, option)} />
            ))}
          </Box>
          <Input
            key={`own-${f.step}`}
            placeholder="Or type your own answer and press Enter"
            submitLabel="answer"
            onSubmit={value => answer($, value)}
          />
          <Box flexDirection="row" gap={2}>
            <Button key={`skip-${f.step}`} label="Skip" hotkey="s" dimColor onPress={() => answer($, null)} />
            {close}
          </Box>
        </Box>,
      )
    }

    if (f.phase === 'editing') {
      const rows = Math.min(16, Math.max(6, f.better.split('\n').length + 2))
      return card(
        <Box flexDirection="column" gap={1}>
          {header('edit it, then Use this')}
          <Input
            key="edit"
            rows={rows}
            value={f.better}
            submitLabel="use this"
            autoFocus
            onInput={value => {
              live.editText = value
            }}
            onSubmit={value => use($, value)}
          />
          <Box flexDirection="row" gap={2}>
            <Button key="use-edited" label="Use this" variant="primary" onPress={() => use($, live.editText)} />
            <Button key="keep-edit" label="Keep mine" dimColor onPress={() => reset($)} />
          </Box>
        </Box>,
      )
    }

    // result: the better prompt, one labeled section at a time, with room between them
    const sections = splitSections(f.better)
    return card(
      <Box flexDirection="column" gap={1}>
        {header('better prompt')}
        <Box flexDirection="column">
          <Text dimColor bold>
            What I improved
          </Text>
          <Text dimColor>{f.note}</Text>
        </Box>
        <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={2} paddingY={1} gap={1}>
          {sections.map((section, i) =>
            section.label === '' ? (
              <Text key={`s-${i}`}>{section.text}</Text>
            ) : (
              <Box key={`s-${i}`} flexDirection="column">
                <Text color="magenta" bold>
                  {section.label}
                </Text>
                <Text>{section.text}</Text>
              </Box>
            ),
          )}
        </Box>
        <Text dimColor maxLines={3}>
          Your original: {f.original}
        </Text>
        <Box flexDirection="row" gap={2}>
          <Button key="use" label="Use this" hotkey="u" variant="primary" onPress={() => use($, f.better)} />
          <Button
            key="edit-btn"
            label="Edit"
            hotkey="e"
            onPress={() => {
              live.editText = f.better
              return update($, flow, (x): PmFlow => ({ ...x, phase: 'editing' }))
            }}
          />
          <Button key="keep" label="Keep mine" hotkey="k" dimColor onPress={() => reset($)} />
        </Box>
      </Box>,
    )
  })
}
