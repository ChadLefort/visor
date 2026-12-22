import Foundation

struct PromptVisual {
  let state: PromptState

  func press(_ key: String) -> PromptKeyResult {
    let typed = state.pending + key
    let command = PromptCommand(typed)
    let rest = command.rest
    let cursor = state.cursor
    let anchor = state.anchor ?? cursor
    let line = PromptLine(state.text)

    if PromptVim.leavesInsert(key) { return state.done { $0.mode = .normal } }

    if rest.isEmpty { return state.waiting(typed) }

    if let switched = rest == "v" ? PromptMode.visual : rest == "V" ? .visualLine : nil {
      return state.done { $0.mode = switched == state.mode ? .normal : switched }
    }

    let (from, to) = line.selected(state)

    switch rest {
    case "o":
      return state.done {
        $0.cursor = anchor
        $0.anchor = cursor
      }
    case "y":
      return state.done(action: .yank(line.text(from, to))) {
        $0.mode = .normal
        $0.cursor = from
      }
    case "d", "x": return state.remove(from, to, insert: false)
    case "c", "s": return state.remove(from, to, insert: true)
    default:
      let motion = line.motion(rest, from: cursor, count: command.given)

      return state.done { if let motion { $0.cursor = motion.to } }
    }
  }
}
