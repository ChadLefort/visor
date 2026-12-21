import Observation
import VisorKit

@Observable
final class SitesStore {
  let read = Resource<SiteList>()
  private(set) var recents: [RecentSite]
  @ObservationIgnored private let saved = SiteRecents(key: SiteSettings.recents)

  init() {
    recents = saved.load()
  }

  var listed: [Site] { read.value?.sites ?? [] }

  var running: [Site] { listed.filter(\.running) }

  var stopped: [Site] { read.value?.stopped(recents: recents.apps) ?? recents.apps }

  var removable: Set<String> { Set(recents.map(\.id)).subtracting(listed.map(\.id)) }

  func running(for key: String) -> [Site] { running.filter { $0.owner?.key == key && $0.address != nil } }

  func load(_ queries: QueryStore) async {
    await read.load(queries.client) { _ in try await queries.fetch(SitesService.list) }

    if let list = read.value { recents = saved.classify(with: list) }
  }

  func refresh(_ queries: QueryStore) async {
    queries.invalidate(SitesService.list.key)
    await load(queries)
  }

  func remember(_ site: Site) { recents = saved.remember(site, as: SiteKind.of(site, in: read.value)) }

  func forget(_ site: Site) { recents = saved.forget(site.id) }

  func forget() {
    saved.forget()
    recents = []
  }
}

extension AppModel {
  func openNewPage() { show([.sites, .newPage]) }
}
