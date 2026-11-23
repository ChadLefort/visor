import Observation
import VisorKit

/// The sites Visor lists and the ones this iPhone opened lately, for the Sites place and a
/// conversation's chips.
@Observable
final class SitesStore {
  let read = Resource<[Site]>()
  private(set) var recents: [Site]
  @ObservationIgnored private let saved = SiteRecents(key: AppPreferences.siteRecents)

  init() {
    recents = saved.load()
  }

  var running: [Site] { (read.value ?? []).filter { $0.running && $0.address != nil } }

  /// Opened lately and not running now, as Visor lists them now where it does, then the stopped ones
  /// Visor lists for their conversations.
  var stopped: [Site] {
    let listed = read.value ?? []
    let running = Set(running.map(\.id))
    let recent = recents.filter { !running.contains($0.id) }.map { site in listed.first { $0.id == site.id } ?? site }

    return recent + listed.filter { !$0.running && !recent.map(\.id).contains($0.id) }
  }

  /// The servers a conversation's worktree runs.
  func running(for key: String) -> [Site] { running.filter { $0.owner?.key == key } }

  func load(_ client: VisorClient?) async { await read.load(client) { try await $0.sites() } }

  func remember(_ site: Site) { recents = saved.remember(site) }

  func forget() {
    saved.forget()
    recents = []
  }
}
