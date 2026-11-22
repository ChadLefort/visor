import Observation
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

  func isOff(_ off: [String]) -> Bool { view.map(off.contains) ?? false }

  /// Chats can't be hidden, as Chats and Development are always on the web's rail.
  var hideable: Bool { self != .home && self != .chats }

  /// The slide-out's heading for it.
  var group: PlaceGroup {
    switch self {
    case .home, .needs, .work, .chats: .agents
    case .todos, .calendar: .plan
    case .github, .jira, .code, .terminal: .ship
    case .servers: .watch
    }
  }
}

enum PlaceGroup: String, CaseIterable, Identifiable {
  case agents = "Agents"
  case plan = "Plan"
  case ship = "Ship"
  case watch = "Watch"

  var id: String { rawValue }
}

/// A place's glyph as the nav draws it: plain, in the muted text colour, or the accent where it's open.
struct PlaceGlyph: View {
  let symbol: String
  var mark: String?
  var color = Palette.muted

  init(_ place: Place, color: Color = Palette.muted) {
    self.init(symbol: place.symbol, mark: place.mark, color: color)
  }

  init(symbol: String, mark: String? = nil, color: Color = Palette.muted) {
    self.symbol = symbol
    self.mark = mark
    self.color = color
  }

  var body: some View {
    Group {
      if let mark {
        Image(mark).renderingMode(.template).resizable().scaledToFit().frame(width: 17, height: 17)
      } else {
        Image(systemName: symbol).font(.system(size: 16, weight: .medium))
      }
    }
    .foregroundStyle(color)
    .frame(width: 26, height: 26)
  }
}

/// Which places are tabs, the slide-out's order, and the ones hidden from it, kept on this iPhone.
@Observable
final class PlaceStore {
  static let shared = PlaceStore()
  static let defaultTabs: [Place] = [.chats, .work, .terminal]
  /// Beside Home, which is always the first.
  static let tabLimit = 3

  private(set) var tabs: [Place]
  /// Every place but Home, in the slide-out's order, tabs included for when they come back to it.
  private(set) var order: [Place]
  private(set) var hidden: Set<Place>

  init() {
    let defaults = UserDefaults.standard
    let saved = (defaults.stringArray(forKey: AppPreferences.sidebarOrder) ?? []).compactMap(Place.init)
      .filter { $0 != .home }

    order = saved + Place.allCases.filter { $0 != .home && !saved.contains($0) }
    tabs =
      defaults.stringArray(forKey: AppPreferences.tabPlaces).map {
        Array($0.compactMap(Place.init).filter { $0 != .home }.prefix(Self.tabLimit))
      } ?? Self.defaultTabs
    hidden = Set((defaults.stringArray(forKey: AppPreferences.sidebarHidden) ?? []).compactMap(Place.init))
  }

  /// The tab bar: Home, then the picked tabs that aren't turned off on the web.
  func bar(off: [String]) -> [Place] { [.home] + tabs.filter { !$0.isOff(off) } }

  /// The slide-out's places, in order: the ones that aren't tabs, hidden here or turned off on the web.
  func slideOut(off: [String]) -> [Place] {
    order.filter { !tabs.contains($0) && !hidden.contains($0) && !$0.isOff(off) }
  }

  /// The places Settings lists under the slide-out, hidden ones too.
  var rest: [Place] { order.filter { !tabs.contains($0) } }

  func moveTabs(from source: IndexSet, to destination: Int) {
    tabs.move(fromOffsets: source, toOffset: destination)
    saveTabs()
  }

  /// Back to the slide-out, where it keeps its place in the order.
  func removeTabs(at offsets: IndexSet) {
    tabs.remove(atOffsets: offsets)
    saveTabs()
  }

  /// Into the tab bar, in the last tab's place once it's full.
  func addTab(_ place: Place) {
    guard place != .home, !tabs.contains(place) else { return }

    if tabs.count >= Self.tabLimit { tabs.removeLast() }

    tabs.append(place)
    set(place, shown: true)
    saveTabs()
  }

  func moveRest(from source: IndexSet, to destination: Int) {
    var rest = rest

    rest.move(fromOffsets: source, toOffset: destination)
    order = rest + tabs
    UserDefaults.standard.set(order.map(\.rawValue), forKey: AppPreferences.sidebarOrder)
  }

  func set(_ place: Place, shown: Bool) {
    if shown { hidden.remove(place) } else if place.hideable { hidden.insert(place) }

    UserDefaults.standard.set(hidden.map(\.rawValue), forKey: AppPreferences.sidebarHidden)
  }

  func reset() {
    tabs = Self.defaultTabs
    order = Place.allCases.filter { $0 != .home }
    hidden = []

    for key in [AppPreferences.tabPlaces, AppPreferences.sidebarOrder, AppPreferences.sidebarHidden] {
      UserDefaults.standard.removeObject(forKey: key)
    }
  }

  private func saveTabs() {
    UserDefaults.standard.set(tabs.map(\.rawValue), forKey: AppPreferences.tabPlaces)
  }
}

/// Settings, Navigation: the three tabs beside Home, in order, and the slide-out's places, each one
/// tap from the tab bar, ordered and hidden here.
struct NavigationSettingsView: View {
  @Environment(AppModel.self) private var app
  @State private var places = PlaceStore.shared

  var body: some View {
    let off = app.dashboard?.sidebar?.off ?? []

    List {
      Section {
        HStack(spacing: 12) {
          TintedIcon(symbol: Place.home.symbol, tint: Place.home.tint)
          Text(Place.home.title)
          Spacer()
          Image(systemName: "lock.fill").font(.footnote).foregroundStyle(Palette.dim)
            .accessibilityLabel("Always first")
        }
        .moveDisabled(true)
        .deleteDisabled(true)

        ForEach(places.tabs) { place in
          row(place, offOnWeb: place.isOff(off)) { EmptyView() }
        }
        .onMove { places.moveTabs(from: $0, to: $1) }
        .onDelete { places.removeTabs(at: $0) }
      } header: {
        Text("Tab bar · \(places.tabs.count + 1) of \(PlaceStore.tabLimit + 1)")
      } footer: {
        Text("Sentinel sits beside the tabs. Home stays first.")
      }
      .listRowBackground(Palette.panel)

      Section {
        ForEach(places.rest) { place in
          let offOnWeb = place.isOff(off)

          row(place, offOnWeb: offOnWeb) {
            HStack(spacing: 14) {
              if place.hideable {
                Toggle(
                  "Show \(place.title)",
                  isOn: Binding(get: { !places.hidden.contains(place) }, set: { places.set(place, shown: $0) })
                )
                .labelsHidden()
                .disabled(offOnWeb)
              }

              Button("Add \(place.title) to the tab bar", systemImage: "plus.circle.fill") { places.addTab(place) }
                .labelStyle(.iconOnly)
                .font(.title3)
                .foregroundStyle(Palette.green)
                .buttonStyle(.borderless)
                .disabled(offOnWeb)
            }
          }
          .deleteDisabled(true)
        }
        .onMove { places.moveRest(from: $0, to: $1) }
      } header: {
        Text("Slide-out")
      } footer: {
        Text(
          "Add one to the tab bar to swap it with the last tab. Hide any you don't use. A view turned off on the web is off here too."
        )
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the navigation back", role: .destructive) { places.reset() }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .listScreen()
    .navigationTitle("Navigation")
    .toolbarTitleDisplayMode(.large)
  }

  private func row(_ place: Place, offOnWeb: Bool, @ViewBuilder trailing: () -> some View) -> some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: place.symbol, tint: offOnWeb ? Palette.dim : place.tint, mark: place.mark)

      VStack(alignment: .leading, spacing: 1) {
        Text(place.title).foregroundStyle(offOnWeb ? Palette.dim : Palette.text)
        if offOnWeb {
          Text("Off in Visor's settings").font(.caption).foregroundStyle(Palette.dim)
        }
      }

      Spacer()

      trailing()
    }
  }
}
