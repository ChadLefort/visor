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

extension AppModel {
  func openNewPage() { show([.sites, .newPage]) }
}
