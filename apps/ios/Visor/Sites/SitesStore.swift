import Observation
import VisorKit

/// The sites Visor lists and the ones this iPhone opened lately, for the Sites place and a
/// conversation's chips.
@Observable
final class SitesStore {
  let read = Resource<SiteList>()
  private(set) var recents: [Site]
  @ObservationIgnored private let saved = SiteRecents(key: AppPreferences.siteRecents)

  init() {
    recents = saved.load()
  }

  var listed: [Site] { read.value?.sites ?? [] }

  var running: [Site] { listed.filter { $0.running && $0.address != nil } }

  /// Opened lately and not running now, then the stopped ones Visor lists, without the APIs.
  var stopped: [Site] { read.value?.stopped(recents: recents) ?? recents }

  /// The servers a conversation's worktree runs.
  func running(for key: String) -> [Site] { running.filter { $0.owner?.key == key } }

  func load(_ client: VisorClient?) async { await read.load(client) { try await $0.siteList() } }

  func remember(_ site: Site) { recents = saved.remember(site) }

  func forget() {
    saved.forget()
    recents = []
  }
}
