import SwiftUI
import VisorKit

/// The app's places: Home and three more in the tab bar, the rest in the slide-out. The owner picks,
/// orders and hides them in Settings, Navigation.
enum Place: String, CaseIterable, Codable, Identifiable {
  case home, needs, work, chats, todos, calendar, code, terminal, jira, github, servers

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
    case .github: "GitHub"
    case .jira: "Jira"
    case .servers: "Servers"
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
    case .github: "arrow.triangle.pull"
    case .jira: "rectangle.split.3x1"
    case .servers: "server.rack"
    }
  }

  /// Settings' tile colour; the slide-out, the tab bar and Go to draw places in one colour.
  var tint: Color {
    switch self {
    case .home: Palette.accent
    case .needs: Palette.yellow
    case .work: Palette.purple
    case .chats: Palette.blue
    case .todos: Palette.green
    case .calendar: Palette.red
    case .code: Palette.orange
    case .terminal: Palette.cyan
    case .github: Palette.text
    case .jira: Palette.blue
    case .servers: Palette.blue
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
    case .github: .github
    case .jira: .jira(nil)
    case .servers: .servers
    }
  }

  var path: [Route] { link.routes ?? [] }

  /// The place a route is the root screen of, so a link to it can select its tab.
  init?(root: Route) {
    guard let place = Place.allCases.first(where: { $0.path == [root] }) else { return nil }

    self = place
  }

  /// A brand's mark from the asset catalog, drawn in place of the symbol.
  var mark: String? {
    switch self {
    case .github: "Provider-Github"
    case .jira: "Brand-Jira"
    default: nil
    }
  }

  /// The web's view this place shows, so one turned off in Visor's settings stays off here too.
  var view: String? {
    switch self {
    case .work: "conversation"
    case .chats: "chat"
    case .todos: "todos"
    case .calendar: "calendar"
    case .code: "code"
    case .github: "github"
    case .jira: "jira"
    case .servers: "servers"
    default: nil
    }
  }

  /// The place that shows one of the web's views, for those the phone has.
  init?(view: String) {
    guard let place = Place.allCases.first(where: { $0.view == view }) else { return nil }

    self = place
  }

  /// What the palette says a place holds, where its name doesn't.
  var caption: String? {
    switch self {
    case .terminal: "Shells and Rex"
    case .github: "Pull requests and checks"
    case .jira: "The team board"
    default: nil
    }
  }

  func isOff(_ off: [String]) -> Bool { view.map(off.contains) ?? false }

  /// Whether a place is on in Visor's settings and set up there: Jira with its API token, GitHub with
  /// the GitHub CLI. The tab bar, the slide-out and the palette offer only these.
  func reachable(_ dashboard: Dashboard?, gh: Bool) -> Bool {
    guard let view else { return true }

    return Rail.shown(view, off: dashboard?.sidebar?.off ?? [], gh: gh, jira: dashboard?.jira?.panel == true)
  }

  /// The places in the order of the web's rail, which has no view for Terminal, so it follows Code.
  static func railOrder(_ views: [String]) -> [Place] {
    var places = views.compactMap(Place.init(view:))

    places.insert(.terminal, at: places.firstIndex(of: .code).map { $0 + 1 } ?? places.endIndex)

    return places
  }
}

/// A place's glyph as the nav draws it, in the muted text colour.
struct PlaceGlyph: View {
  let symbol: String
  var mark: String?

  var body: some View {
    Group {
      if let mark {
        Image(mark).renderingMode(.template).resizable().scaledToFit().frame(width: 17, height: 17)
      } else {
        Image(systemName: symbol).font(.system(size: 16, weight: .medium))
      }
    }
    .foregroundStyle(Palette.muted)
    .frame(width: 26, height: 26)
  }
}
