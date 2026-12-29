import SwiftUI
import VisorKit

struct PaneFace {
  let icon: Image
  let title: String
  var crumb: String?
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
    case .conversation, .linked: Image(systemName: "bubble.left")
    case .jiraIssue: Place.jira.paneIcon
    case .pull, .pullFiles: Image(systemName: "arrow.triangle.pull")
    case .run: Image(systemName: "play.circle")
    case .server: Image(systemName: Place.servers.symbol)
    case .newChat: Image(systemName: "square.and.pencil")
    default: nil
    }
  }
}

extension AppModel {
  func face(of pane: PaneModel) -> PaneFace {
    if let held = pane.held { return held.face }

    switch pane.showing {
    case .empty:
      return PaneFace(icon: Image(systemName: "plus"), title: "New pane")
    case .newChat:
      return PaneFace(icon: Image(systemName: "square.and.pencil"), title: "New chat")
    case .terminal(let terminal):
      return PaneFace(
        icon: Image(systemName: "terminal"), title: terminal.title, subtitle: terminal.subtitle,
        subtitleKeeps: .head, kind: "Terminal")
    case .rex(let rex):
      return PaneFace(
        icon: Image(systemName: "terminal"), title: rex.sessionName, crumb: rex.windowName, subtitle: rex.subtitle,
        kind: "Rex")
    case .browser(let browser):
      return PaneFace(
        icon: Image(systemName: "globe"), title: browser.title, subtitle: browser.subtitle, kind: "Browser")
    case .tools(let tools):
      return PaneFace(
        icon: Image(systemName: "wrench.and.screwdriver"), title: "Developer tools", subtitle: tools.subtitle,
        kind: "Developer tools")
    case .device(let device):
      return PaneFace(
        icon: Image(systemName: "iphone"), title: device.deviceName ?? "Simulator", subtitle: nil, kind: "Simulator")
    case .vmDesktop(let desktop):
      return PaneFace(
        icon: Image(systemName: "desktopcomputer"), title: desktop.title, subtitle: desktop.subtitle, kind: "VM Desktop"
      )
    case .page:
      let place = place(in: pane)
      let pages = pages(in: pane)
      let published = pane.published(at: pages.count)
      let fallback = pages.last.flatMap(fallbackTitle)

      return PaneFace(
        icon: pages.last?.paneIcon ?? place.paneIcon, title: published?.title ?? fallback?.title ?? place.title,
        subtitle: published?.subtitle ?? fallback?.subtitle, kind: pages.last.flatMap(kind),
        ticket: pages.last.flatMap(ticket))
    }
  }

  private func fallbackTitle(of route: Route) -> PaneTitle? {
    switch route {
    case .conversation(let key):
      guard let ticket = conversation(key) else { return PaneTitle(title: key, subtitle: key) }

      return PaneTitle(
        title: String(ticket.summary.prefix { !$0.isNewline }),
        subtitle: ticket.shownKey ?? project(at: ticket.repository)?.name)
    case .pull(let repository, let number):
      return PaneTitle(title: repository, subtitle: "Pull request #\(number)")
    case .run(let repository, let id):
      return PaneTitle(title: repository, subtitle: "Run #\(id)")
    case .jiraIssue(let key):
      return PaneTitle(title: key, subtitle: nil)
    case .server(_, let name):
      return name.isEmpty ? nil : PaneTitle(title: name, subtitle: nil)
    case .site(let site, _):
      return PaneTitle(title: site.shownTitle, subtitle: site.address?.host(percentEncoded: false))
    case .newChat(let path):
      return PaneTitle(title: (project(at: path) ?? Project(path: path)).name, subtitle: "New chat")
    case .editor(_, let path, _):
      return PaneTitle(title: (path as NSString).lastPathComponent, subtitle: nil)
    default: return nil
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
