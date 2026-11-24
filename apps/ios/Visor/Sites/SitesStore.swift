import Observation
import VisorKit

/// The sites Visor lists and the ones this iPhone opened lately, for the Sites place and a
/// conversation's chips.
@Observable
final class SitesStore {
  let read = Resource<SiteList>()
  private(set) var recents: [RecentSite]
  @ObservationIgnored private let saved = SiteRecents(key: AppPreferences.siteRecents)

  init() {
    recents = saved.load()
  }

  var listed: [Site] { read.value?.sites ?? [] }

  var running: [Site] { listed.filter { $0.running && $0.address != nil } }

  /// Opened lately and not running now, then the stopped ones Visor lists, never an API or another
  /// Visor.
  var stopped: [Site] { read.value?.stopped(recents: recents.apps) ?? recents.apps }

  /// The rows a swipe or Clear takes away: the recents, but not a stopped site Visor lists itself.
  var removable: Set<String> { Set(recents.map(\.id)).subtracting(listed.map(\.id)) }

  /// The servers a conversation's worktree runs.
  func running(for key: String) -> [Site] { running.filter { $0.owner?.key == key } }

  func load(_ client: VisorClient?) async {
    await read.load(client) { try await $0.siteList() }

    if let list = read.value { recents = saved.classify(with: list) }
  }

  func remember(_ site: Site) { recents = saved.remember(site, as: SiteKind.of(site, in: read.value)) }

  func forget(_ site: Site) { recents = saved.forget(site.id) }

  func forget() {
    saved.forget()
    recents = []
  }
}
