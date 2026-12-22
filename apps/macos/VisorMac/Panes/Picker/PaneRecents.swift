import Observation
import SwiftUI
import VisorKit

struct PaneRecent: Codable, Equatable {
  let path: String
  let title: String
  let kind: String
}

@Observable
final class PaneRecents {
  static let shared = PaneRecents()
  private static let kept = 30
  private static let key = AccountDefaults.key("macPaneRecents")

  private(set) var items: [PaneRecent] = []
  @ObservationIgnored private var origin: String?

  func load(_ origin: String?) {
    self.origin = origin
    items = origin.flatMap { stored[$0] } ?? []
  }

  func saw(_ recent: PaneRecent) {
    guard items.first != recent else { return }

    items = Array(([recent] + items.filter { $0.path != recent.path }).prefix(Self.kept))

    guard let origin, !PaneStore.capturing else { return }

    var all = stored

    all[origin] = items

    if let data = try? JSONEncoder().encode(all) { UserDefaults.standard.set(data, forKey: Self.key) }
  }

  private var stored: [String: [PaneRecent]] {
    guard !PaneStore.capturing, let data = UserDefaults.standard.data(forKey: Self.key) else { return [:] }

    return (try? JSONDecoder().decode([String: [PaneRecent]].self, from: data)) ?? [:]
  }
}

extension AppModel {
  func recent(_ route: Route, titled published: String? = nil) -> PaneRecent? {
    guard let path = PaneRoutes.path(route) else { return nil }

    let kind: String? =
      switch route {
      case .editor: "File"
      case .site: "Page"
      default: kind(of: route)
      }

    guard let kind else { return nil }

    let title: String? =
      switch route {
      case .conversation(let key): conversation(key)?.summary
      case .jiraIssue(let key): published.map { $0.contains(key) ? $0 : "\(key) \($0)" } ?? key
      case .pull(let repository, let number): published ?? "\(repository) #\(number)"
      case .run(let repository, let id): published ?? "\(repository) run \(id)"
      case .server(_, let name): name
      case .editor(_, let file, _): file
      case .site(let site, _): published ?? (site.title.isEmpty ? Self.siteLabel(site) : site.title)
      default: nil
      }

    return title.map { PaneRecent(path: path, title: $0, kind: kind) }
  }

  private static func siteLabel(_ site: Site) -> String {
    let raw = site.address?.absoluteString ?? site.localUrl

    for prefix in ["https://", "http://"] where raw.hasPrefix(prefix) {
      return String(raw.dropFirst(prefix.count))
    }

    return raw
  }
}

extension View {
  func recordsPaneRecents() -> some View { background { PaneRecentsWatch() } }
}

private struct PaneRecentsWatch: View {
  @Environment(AppModel.self) private var app
  @State private var recorded: [PaneID: Seen] = [:]

  var body: some View {
    let active = PaneStore.shared.active
    let route = app.path.last
    let title = active.published(at: app.path.count)?.title
    let origin = [app.server?.origin.absoluteString, app.viewing?.url].compactMap(\.self).joined(separator: " ")
    let seen = Seen(route: route, title: title)

    Color.clear
      .onChange(of: origin, initial: true) { _, next in
        recorded = [:]
        PaneRecents.shared.load(next.isEmpty ? nil : next)
      }
      .onChange(of: Visit(pane: active.id, seen: seen), initial: true) { _, visit in
        let live = Set(PaneStore.shared.models.keys)

        recorded = recorded.filter { live.contains($0.key) }

        guard recorded[visit.pane] != visit.seen else { return }

        recorded[visit.pane] = visit.seen

        if let recent = visit.seen.route.flatMap({ app.recent($0, titled: visit.seen.title) }) {
          PaneRecents.shared.saw(recent)
        }
      }
  }

  private struct Visit: Equatable {
    let pane: PaneID
    let seen: Seen
  }

  private struct Seen: Equatable {
    let route: Route?
    let title: String?
  }
}
