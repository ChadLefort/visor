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
    guard let path = PaneRoutes.path(route), let kind = kind(of: route) else { return nil }

    let title: String? =
      switch route {
      case .conversation(let key): conversation(key)?.summary
      case .jiraIssue(let key): published.map { $0.contains(key) ? $0 : "\(key) \($0)" } ?? key
      case .pull(let repository, let number): published ?? "\(repository) #\(number)"
      case .run(let repository, let id): published ?? "\(repository) run \(id)"
      case .server(_, let name): name
      default: nil
      }

    return title.map { PaneRecent(path: path, title: $0, kind: kind) }
  }
}

extension View {
  func recordsPaneRecents() -> some View { background { PaneRecentsWatch() } }
}

private struct PaneRecentsWatch: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let title = PaneStore.shared.active.published(at: app.path.count)?.title

    Color.clear
      .onChange(of: app.server?.origin.absoluteString, initial: true) { _, origin in PaneRecents.shared.load(origin) }
      .onChange(of: Seen(route: app.path.last, title: title), initial: true) { _, seen in
        if let recent = seen.route.flatMap({ app.recent($0, titled: seen.title) }) { PaneRecents.shared.saw(recent) }
      }
  }

  private struct Seen: Equatable {
    let route: Route?
    let title: String?
  }
}
