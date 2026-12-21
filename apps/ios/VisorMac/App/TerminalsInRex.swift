import AppKit
import SwiftUI
import VisorKit

@Observable
final class Terminals {
  static let havePlace = false

  let rex = RexList()
  @ObservationIgnored private var linked: [String: RexList] = [:]

  func list(for member: LinkMember?) -> RexList {
    guard let member else { return rex }

    if let existing = linked[member.url] { return existing }

    let created = RexList()

    linked[member.url] = created

    return created
  }

  func attach(_ client: VisorClient?) {
    rex.attach(client)
  }

  func wake() async {
    for list in [rex] + Array(linked.values) { await list.wake() }
  }

  func forget() {
    for list in linked.values { list.attach(nil) }

    linked = [:]
  }
}

// oxlint-disable-next-line visor/comments -- Rex's documented URL scheme only opens its settings
/// Rex's only documented link opens its settings, not a session, so this offers Rex itself.
struct TerminalRouteScreen: View {
  private static let rex = "com.superlogical.rex"

  let route: Route
  @State private var model: TerminalPaneModel?

  var body: some View {
    Group {
      if let model { TerminalPane(model: model) } else { inRex }
    }
    .task { model = model ?? source.map(TerminalPaneModel.init(source:)) }
    .onDisappear { model?.detach() }
  }

  private var source: TerminalSource? {
    switch route {
    case .terminal(let id, let member): .shell(id, on: member)
    case .rexTerminal(let session, let block, let member): .rex(session: session, block: block, on: member)
    default: nil
    }
  }

  private var inRex: some View {
    let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: Self.rex)

    return ContentUnavailableView {
      Label("This terminal is in Rex", systemImage: "apple.terminal")
    } description: {
      Text(app == nil ? "Install Rex to use Visor's terminals on this Mac." : "Visor's terminals open in Rex on a Mac.")
    } actions: {
      if let app {
        Button("Open Rex") { NSWorkspace.shared.openApplication(at: app, configuration: .init()) }
          .buttonStyle(BoardButtonStyle(prominent: true))
      }
    }
  }
}
