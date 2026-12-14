import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'prompt-master',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 40,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

declare const setTimeout: (fn: () => void, ms: number) => unknown

const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(() => resolve(undefined), 5))
  }
  return false
}

const USAGE = { input_tokens: 1, output_tokens: 1 }

const QUESTIONS = JSON.stringify({
  goal: 'a launch email',
  questions: [
    { question: 'Who will read this email?', options: ['Customers', 'Investors', 'My team'] },
    { question: 'How long should it be?', options: ['Short', 'Medium', 'Long'] },
  ],
})

const REWRITE = `NOTE: Added a role, a clear task and a format so the email lands with customers.
---
Role: You are a friendly email copywriter.
Task: Write a launch email for my new product.
Context: For customers. Product name: [fill this in: product name]
Format: Short, 3 paragraphs, warm tone.
Quality check: No invented facts or numbers.`

for (const surface of ['terminal', 'desktop'] as const) {
  test(`asks, rewrites, and fills the box only on Use this (${surface})`, async ($, on) => {
    const sent: string[] = []
    const filled: string[] = []
    let calls = 0
    on('model.complete', (_, e) => {
      calls += 1
      sent.push(String(e.prompt))
      return { value: { isAnswered: true, text: calls === 1 ? QUESTIONS : REWRITE, usage: USAGE } as never }
    })
    on('prompt.read', () => ({ value: { text: 'write a launch email', cursor: 20 } }))
    on('prompt.fill', (_, e) => {
      filled.push(e.text)
      return { isFilled: true, text: e.text, cursor: e.text.length }
    })
    on('prompt.submit', () => {
      throw new Error('Prompt Master must never send a prompt')
    })
    on('ui.toast', () => ({ value: undefined as never }))
    on('command.register', () => ({ value: { command: 'prompt-master' } }))

    const ui = await $.ui.mount({ ...BAND, surface })
    // Idle: the button is always there.
    expect((await ui.find({ type: 'Button', key: 'open' })) !== undefined).toBe(true)
    await ui.unmount()

    const out = await $.command.run({ command: 'prompt-master', args: '' } as never)
    expect(out.text).toMatch(/improving your prompt/)

    const band = await $.ui.mount({ ...BAND, surface })
    expect(await waitFor(async () => (await band.find({ type: 'Text', text: /Who will read/ }))?.text !== undefined)).toBe(true)

    await band.press({ key: 'opt-0-0' }) // Customers
    await band.input({ key: 'own-1', text: 'Under 150 words' })

    expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'use' })) !== undefined)).toBe(true)
    expect(sent[1]).toContain('A: Customers')
    expect(sent[1]).toContain('A: Under 150 words')
    expect(filled).toEqual([])
    expect((await band.find({ type: 'Text', text: /fill this in: product name/ })) !== undefined).toBe(true)

    for (const label of ['Role', 'Task', 'Context', 'Format', 'Quality check']) {
      expect((await band.find({ type: 'Text', text: new RegExp(`^${label}$`) })) !== undefined).toBe(true)
    }
    expect((await band.find({ type: 'Text', text: /^You are a friendly email copywriter\.$/ })) !== undefined).toBe(true)

    await band.press({ key: 'use' })
    expect(filled.length).toBe(1)
    expect(filled[0]).toContain('Role: You are a friendly email copywriter.')
    expect(await band.find({ type: 'Button', key: 'use' })).toBeUndefined()
    await band.unmount()
  })
}

test('Keep mine closes without touching the box', async ($, on) => {
  const filled: string[] = []
  on('model.complete', () => ({
    value: { isAnswered: true, text: '{"goal":"x","questions":[]}', usage: USAGE } as never,
  }))
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const out = await $.command.run({ command: 'prompt-master', args: 'Write a blog post for my audience, 800 words, friendly' } as never)
  expect(out.text).toMatch(/improving/)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'keep' })) !== undefined)).toBe(true)
  await band.press({ key: 'keep' })
  expect(filled).toEqual([])
  expect(await band.find({ type: 'Button', key: 'keep' })).toBeUndefined()
  await band.unmount()
})

test('clicking the chip beside the message box starts it (desktop)', async ($, on) => {
  let calls = 0
  on('model.complete', () => {
    calls += 1
    return { value: { isAnswered: true, text: calls === 1 ? '{"goal":"x","questions":[]}' : REWRITE, usage: USAGE } as never }
  })
  on('prompt.read', () => ({ value: { text: 'make me a logo brief', cursor: 20 } }))
  const chip = await $.ui.mount({
    plugin: 'prompt-master',
    surface: 'desktop',
    component: 'BesidePrompt',
    props: { maxColumns: 40, floatRows: 10, floatColumns: 40, isWorking: false, view: {} },
  })
  expect((await chip.find({ type: 'Text', text: /Prompt Master/, in: 'chip' })) !== undefined).toBe(true)
  await chip.pointer({ type: 'up', x: 2, y: 0, button: 'left', in: 'chip' })
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'use' })) !== undefined)).toBe(true)
  await band.press({ key: 'keep' })
  expect((await band.find({ type: 'Button', key: 'open' })) !== undefined).toBe(true)
  await band.unmount()
  await chip.unmount()
})

test('reads the chat so it can skip questions the chat already answers', async ($, on) => {
  const sent: { system: string; prompt: string }[] = []
  let calls = 0
  on('session.messages', () => ({
    value: [
      { role: 'user', text: 'My mom Irina needs a reminder about her doctor visit Friday at 3pm.', toolUses: [] },
      { role: 'assistant', text: 'Got it, Friday 3pm doctor visit for Irina.', toolUses: [] },
    ] as never,
  }))
  on('model.complete', (_, e) => {
    calls += 1
    sent.push({ system: String(e.system), prompt: String(e.prompt) })
    return { value: { isAnswered: true, text: calls === 1 ? '{"goal":"text Irina","known":"doctor Friday 3pm","questions":[]}' : REWRITE, usage: USAGE } as never }
  })
  await $.command.run({ command: 'prompt-master', args: 'send her a text about it on iMessage' } as never)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'use' })) !== undefined)).toBe(true)
  // Both the question step and the rewrite saw the chat.
  expect(sent[0]?.prompt).toContain('PERSON: My mom Irina needs a reminder')
  expect(sent[0]?.prompt).toContain('CLAUDE: Got it, Friday 3pm')
  expect(sent[1]?.prompt).toContain('Irina')
  // No questions were asked, it went straight to the result.
  expect(await band.find({ type: 'Button', key: 'skip-0' })).toBeUndefined()
  await band.unmount()
})

test('first message of a new chat: shows why, asks every question it needs, and the new sections', async ($, on) => {
  let calls = 0
  const many = JSON.stringify({
    goal: 'a business plan',
    questions: Array.from({ length: 30 }, (_, i) => ({ question: `Question number ${i + 1}?`, why: 'Sets the depth', options: ['A', 'B', 'C'] })),
  })
  const rich = `CHANGES:
- Added the goal so Claude knows why
- Split the work into steps
---
Role: You are a startup advisor.
Goal: Win a small bank loan.
Task: Write a one-page business plan.
Steps:
1. Summarize the idea
2. List the costs
Context: A dog store.
Requirements: No invented numbers.
Format: One page, plain headings.
Quality check: Every number comes from me.`
  on('model.complete', () => {
    calls += 1
    return { value: { isAnswered: true, text: calls === 1 ? many : rich, usage: USAGE } as never }
  })
  on('session.messages', () => ({ value: [] as never }))
  const out = await $.command.run({ command: 'prompt-master', args: 'business plan for my store' } as never)
  expect(out.isTextDisplayOnly).toBe(true)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await waitFor(async () => (await band.find({ type: 'Text', text: /question 1 of 25/ })) !== undefined)).toBe(true)
  expect((await band.find({ type: 'Text', text: /Why it helps: Sets the depth/ })) !== undefined).toBe(true)
  for (let i = 0; i < 25; i++) await band.press({ key: `skip-${i}` })
  expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'use' })) !== undefined)).toBe(true)
  for (const label of ['Goal', 'Steps', 'Requirements']) {
    expect((await band.find({ type: 'Text', text: new RegExp(`^${label}$`) })) !== undefined).toBe(true)
  }
  expect((await band.find({ type: 'Text', text: /• Split the work into steps/ })) !== undefined).toBe(true)
  await band.unmount()
})

test('a rule line inside the prompt is kept, and notes without a separator stay out of the prompt', async ($, on) => {
  const filled: string[] = []
  let calls = 0
  const replies = [
    '{"goal":"x","questions":[]}',
    'Role: You are an editor.\n---\nTask: Keep this line.',
    '{"goal":"x","questions":[]}',
    'CHANGES:\n- Added a role\nRole: You are an editor.\nTask: Tidy it.',
  ]
  on('model.complete', () => ({ value: { isAnswered: true, text: replies[calls++] ?? '', usage: USAGE } as never }))
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('ui.toast', () => ({ value: undefined as never }))
  for (let round = 0; round < 2; round++) {
    await $.command.run({ command: 'prompt-master', args: 'tidy my essay' } as never)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await waitFor(async () => (await band.find({ type: 'Button', key: 'use' })) !== undefined)).toBe(true)
    await band.press({ key: 'use' })
    await band.unmount()
  }
  expect(filled[0]).toBe('Role: You are an editor.\n---\nTask: Keep this line.')
  expect(filled[1]).toBe('Role: You are an editor.\nTask: Tidy it.')
})
