import Foundation
import Observation
import VisorKit

@Observable
final class NewTabChoices {
  static let shared = NewTabChoices()

  private var sections: [NewTab.Section]?
  private var favorites: [Favorite]?
  @ObservationIgnored private let store = SettingsStore()
  @ObservationIgnored private var saving: Task<Void, Never>?

  func sections(_ app: AppModel) -> [NewTab.Section] {
    sections ?? app.dashboard?.newTabSections ?? NewTab.standard
  }

  func favorites(_ app: AppModel) -> [Favorite] { favorites ?? app.dashboard?.favorites ?? [] }

  func turn(_ id: NewTab.SectionID, on: Bool, app: AppModel) {
    save(sections(app).map { $0.id == id ? NewTab.Section(id: id, on: on) : $0 }, app: app)
  }

  func order(_ ids: [String], app: AppModel) {
    let now = sections(app)

    save(ids.compactMap { id in now.first { $0.id.rawValue == id } }, app: app)
  }

  func reset(_ app: AppModel) { save(NewTab.standard, app: app) }

  func toggle(_ page: Favorite, app: AppModel) {
    guard let next = Favorite.toggled(favorites(app), page) else {
      app.failure =
        favorites(app).count >= Favorite.most
        ? "Favorites hold \(Favorite.most) sites. Remove one to add another." : "This page can't be a favorite."

      return
    }

    favorites = next
    save(.browserFavorites, next.isEmpty ? nil : .array(next.map(\.json)), app: app) {
      if self.favorites == next { self.favorites = nil }
    }
  }

  private func save(_ next: [NewTab.Section], app: AppModel) {
    sections = next
    save(.newTabSections, next == NewTab.standard ? nil : .array(next.map(\.json)), app: app) {
      if self.sections == next { self.sections = nil }
    }
  }

  private func save(_ key: SettingKey, _ value: JSONValue?, app: AppModel, settled: @escaping () -> Void) {
    let before = saving

    saving = Task {
      await before?.value

      do {
        try await store.write(app.queries, now: value.map { [key: $0] } ?? [:], remove: value == nil ? [key] : [])
      } catch {
        app.failure = "Couldn't save the new tab page: \(error.localizedDescription)"
      }

      await app.live.refresh()
      settled()
    }
  }
}

extension NewTab.Section {
  fileprivate var json: JSONValue { .object(["id": .string(id.rawValue), "on": .bool(on)]) }
}

extension Favorite {
  fileprivate var json: JSONValue {
    var fields: [String: JSONValue] = ["url": .string(url), "title": .string(title)]

    if let icon { fields["icon"] = .string(icon) }

    return .object(fields)
  }
}
