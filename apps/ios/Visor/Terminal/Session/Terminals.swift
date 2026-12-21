import SwiftUI
import VisorKit

@Observable
final class Terminals {
  static let havePlace = true

  let rex = RexList()
  let linkedRex = LinkedRexLists()
  let rexReorder = RexReorder()
  let agents = TerminalAgents()
  let snippets = TerminalSnippets()
  var panePeek: RexPanePeek?
  var paneMove: RexPaneMover?

  func attach(_ client: VisorClient?) {
    rex.attach(client)
  }

  func wake() async {
    for list in [rex] + linkedRex.all { await list.wake() }
  }

  func forget() {
    linkedRex.forget()
    agents.forget()
  }
}

struct TerminalRouteScreen: View {
  let route: Route

  var body: some View {
    switch route {
    case .terminal(let id, let member): TerminalScreen.shell(id, on: member)
    case .terminals: TerminalsView()
    case .rexTerminal(let session, let block, let member):
      // oxlint-disable-next-line visor/comments -- NavigationStack reuses a destination's view when only its value changes
      // A pane picked on another Visor takes the terminal's place in the path, which keeps the view without this.
      TerminalScreen(source: .rex(session: session, block: block, on: member)).id(route)
    default: EmptyView()
    }
  }
}
