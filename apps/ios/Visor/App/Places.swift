import Observation
import SwiftUI
import VisorKit

/// The sidebar's places, which the owner orders and hides in Settings, Sidebar, as the web's rail.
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

  /// A brand's mark from the asset catalog, drawn in place of the symbol.
  var mark: String? { self == .github ? "Provider-Github" : nil }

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

  /// Home and Chats are always there, as Chats and Development are on the web.
  var locked: Bool { self == .home || self == .chats }
}

/// The places' order and the ones hidden, kept on this iPhone.
@Observable
final class PlaceStore {
  static let shared = PlaceStore()

  private(set) var order: [Place]
  private(set) var hidden: Set<Place>

  private static let orderKey = "sidebarPlaces"
  private static let hiddenKey = "sidebarHidden"

  init() {
    let saved = (UserDefaults.standard.stringArray(forKey: Self.orderKey) ?? []).compactMap(Place.init)

    // A place this build adds goes at the end of a saved order.
    order = saved + Place.allCases.filter { !saved.contains($0) }
    hidden = Set((UserDefaults.standard.stringArray(forKey: Self.hiddenKey) ?? []).compactMap(Place.init))
  }

  /// The places the sidebar lists: in order, without those hidden here or turned off on the web.
  func shown(off: [String]) -> [Place] {
    order.filter { !hidden.contains($0) && !(($0.view).map(off.contains) ?? false) }
  }

  func move(from source: IndexSet, to destination: Int) {
    order.move(fromOffsets: source, toOffset: destination)
    UserDefaults.standard.set(order.map(\.rawValue), forKey: Self.orderKey)
  }

  func set(_ place: Place, shown: Bool) {
    if shown { hidden.remove(place) } else if !place.locked { hidden.insert(place) }

    UserDefaults.standard.set(hidden.map(\.rawValue), forKey: Self.hiddenKey)
  }

  func reset() {
    order = Place.allCases
    hidden = []
    UserDefaults.standard.removeObject(forKey: Self.orderKey)
    UserDefaults.standard.removeObject(forKey: Self.hiddenKey)
  }
}

/// Settings, Sidebar: drag the places into the order the sidebar lists them, and switch off the ones
/// the owner doesn't use.
struct SidebarSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var places = PlaceStore.shared

  var body: some View {
    let off = app.dashboard?.sidebar?.off ?? []

    List {
      Section {
        ForEach(places.order) { place in
          let offOnWeb = place.view.map(off.contains) ?? false

          HStack(spacing: 12) {
            TintedIcon(symbol: place.symbol, tint: offOnWeb ? Palette.dim : place.tint, mark: place.mark)

            VStack(alignment: .leading, spacing: 1) {
              Text(place.title).foregroundStyle(offOnWeb ? Palette.dim : Palette.text)
              if offOnWeb {
                Text("Off in Visor's settings").font(.caption).foregroundStyle(Palette.dim)
              }
            }

            Spacer()

            if place.locked {
              Image(systemName: "lock.fill").font(.footnote).foregroundStyle(Palette.dim)
                .accessibilityLabel("Always shown")
            } else {
              Toggle(
                "Show \(place.title)",
                isOn: Binding(get: { !places.hidden.contains(place) }, set: { places.set(place, shown: $0) })
              )
              .labelsHidden()
              .disabled(offOnWeb)
            }
          }
        }
        .onMove { places.move(from: $0, to: $1) }
      } footer: {
        Text(
          "Drag to change the sidebar's order. Home and Chats are always there. A view turned off on the web is off here too."
        )
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the sidebar back", role: .destructive) { places.reset() }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Sidebar")
    .toolbarTitleDisplayMode(.large)
  }
}
