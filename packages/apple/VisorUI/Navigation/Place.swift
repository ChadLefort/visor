import SwiftUI
import VisorKit

enum Place: String, CaseIterable, Codable, Identifiable {
  case home, needs, work, chats, todos, calendar, code, terminal, sites, jira, github, servers, usage
  #if os(macOS)
    case bot
  #endif

  var id: String { rawValue }

  var title: String {
    switch self {
    case .home: "Home"
    case .needs: "Needs you"
    case .work: "Work"
    case .chats: "Chats"
    case .todos: "Todos"
    case .calendar: "Calendar"
    case .code: "Code"
    case .terminal: "Terminal"
    case .sites: "Browser"
    case .github: "GitHub"
    case .jira: "Jira"
    case .servers: "Servers"
    case .usage: "Usage"
    #if os(macOS)
      case .bot: "Bot"
    #endif
    }
  }

  var symbol: String {
    switch self {
    case .home: "house"
    case .needs: "checkmark.shield"
    case .work: "square.grid.2x2"
    case .chats: "bubble.left.and.bubble.right"
    case .todos: "checklist"
    case .calendar: "calendar"
    case .code: "chevron.left.forwardslash.chevron.right"
    case .terminal: "apple.terminal"
    case .sites: "globe"
    case .github: "arrow.triangle.pull"
    case .jira: "rectangle.split.3x1"
    case .servers: "server.rack"
    case .usage: "gauge.open.with.lines.needle.33percent"
    #if os(macOS)
      case .bot: "cpu"
    #endif
    }
  }

  var link: DeepLink {
    switch self {
    case .home: .home
    case .needs: .needs
    case .work: .work
    case .chats: .chats
    case .todos: .todos
    case .calendar: .calendar
    case .code: .code
    case .terminal: .terminals
    case .sites: .browser
    case .github: .github
    case .jira: .jira(nil)
    case .servers: .servers
    case .usage: .usage
    #if os(macOS)
      case .bot: .bot
    #endif
    }
  }

  var path: [Route] { link.routes ?? [] }

  init?(root: Route) {
    guard let place = Place.allCases.first(where: { $0.path == [root] }) else { return nil }

    self = place
  }

  var mark: BrandMark? {
    switch self {
    case .github: .github
    case .jira: .jira
    default: nil
    }
  }

  /// The rail's view this place shows, so one turned off in Visor's settings stays off here too. Terminal
  /// and Browser are the phone's own entries in the rail.
  var view: String? {
    switch self {
    case .work: "work"
    case .chats: "chat"
    case .todos: "todos"
    case .calendar: "calendar"
    case .code: "code"
    case .terminal: "terminal"
    case .sites: "sites"
    case .github: "github"
    case .jira: "jira"
    case .servers: "servers"
    case .usage: "usage"
    #if os(macOS)
      case .bot: "bot"
    #endif
    default: nil
    }
  }

  init?(view: String) {
    guard let place = Place.allCases.first(where: { $0.view == view }) else { return nil }

    self = place
  }

  var caption: String? {
    switch self {
    case .terminal, .sites, .github, .jira: view.flatMap(Rail.note)
    default: nil
    }
  }

  func isOff(_ off: [String]) -> Bool { view.map(off.contains) ?? false }

  func reachable(off: [String], gh: Bool, jira: Bool) -> Bool {
    guard let view else { return true }

    return Rail.shown(view, off: off, gh: gh, jira: jira)
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of an observed value whenever it's set
/// The part of the dashboard the rail reads, kept apart so a reply starting or a title changing doesn't redraw the
/// rail, menus and window chrome that only ask which places are on.
struct RailShape: Equatable {
  let off: [String]
  let jira: Bool?

  init(_ dashboard: Dashboard?) {
    off = dashboard?.sidebar?.off ?? []
    jira = dashboard.map { $0.jira?.panel == true }
  }
}
