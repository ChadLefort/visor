import SwiftUI
import VisorKit

struct PaneFace {
  let icon: Image
  let title: String
  var subtitle: String?
  var subtitleKeeps = Text.TruncationMode.tail
  var kind: String?
  var ticket: Ticket?
}

extension Place {
  var paneIcon: Image { mark?.image.renderingMode(.template) ?? Image(systemName: symbol) }
}

extension Route {
  var paneIcon: Image? {
    switch self {
    case .conversation: Image(systemName: "bubble.left")
    case .jiraIssue: Place.jira.paneIcon
    case .pull, .pullFiles: Image(systemName: "arrow.triangle.pull")
    case .run: Image(systemName: "play.circle")
    case .server: Image(systemName: Place.servers.symbol)
    default: nil
    }
  }
}

extension AppModel {
  func face(of pane: PaneModel) -> PaneFace {
    switch pane.showing {
    case .empty:
      return PaneFace(icon: Image(systemName: "plus"), title: "New pane")
    case .newChat:
      return PaneFace(icon: Image(systemName: "square.and.pencil"), title: "New chat")
    case .terminal(let terminal):
      return PaneFace(
        icon: Image(systemName: "terminal"), title: terminal.title, subtitle: terminal.subtitle,
        subtitleKeeps: .head, kind: "Terminal")
    case .page:
      let place = place(in: pane)
      let pages = pages(in: pane)
      let published = pane.published(at: pages.count)

      return PaneFace(
        icon: pages.last?.paneIcon ?? place.paneIcon, title: published?.title ?? place.title,
        subtitle: published?.subtitle, kind: pages.last.flatMap(kind), ticket: pages.last.flatMap(ticket))
    }
  }

  private func ticket(of route: Route) -> Ticket? {
    if case .conversation(let key) = route { conversation(key) } else { nil }
  }

  func kind(of route: Route) -> String? {
    switch route {
    case .conversation(let key): conversation(key)?.isChat == false ? "Ticket" : "Chat"
    case .jiraIssue: "Issue"
    case .pull, .pullFiles: "Pull request"
    case .run: "Run"
    case .server: "Server"
    default: nil
    }
  }
}

struct PaneIcon: View {
  let image: Image
  let size: Double

  var body: some View {
    image
      .resizable()
      .scaledToFit()
      .fontWeight(.medium)
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}
