import type { ClientModule } from 'claude-code'

// The "✦ Prompt Master" chip beside the message box. A click posts
// { type: 'open' } to the hooks module, which starts the flow.
type ChipState = { isHover: boolean }

const Chip: ClientModule<{ isBusy?: boolean }, ChipState> = (props, surface) => {
  const { Text } = surface.elements

  if (surface.state === undefined) {
    surface.post({ type: 'mounted' })
    surface.onPointer(event => {
      if (event.type === 'enter') surface.setState({ isHover: true })
      if (event.type === 'leave') surface.setState({ isHover: false })
      if (event.type === 'up' && event.button === 'left') surface.post({ type: 'open' })
    })
    surface.setState({ isHover: false })
  }

  const isHover = surface.state?.isHover ?? false
  const isBusy = props?.isBusy === true

  return Text({
    children: isBusy ? '✦ working…' : '✦ Prompt Master',
    color: 'magenta',
    bold: isHover,
    underline: isHover,
    dimColor: isBusy,
  })
}

export default Chip
