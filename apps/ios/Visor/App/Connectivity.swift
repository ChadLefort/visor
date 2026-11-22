import Network
import Observation
import VisorKit

/// The phone's network from `NWPathMonitor`: whether it's online, and the changes that should wake
/// streams waiting to retry, like coming back online or a VPN connecting.
@Observable
final class Connectivity {
  private(set) var path: NetworkPath?
  @ObservationIgnored private let monitor = NWPathMonitor()
  @ObservationIgnored private var changed: () -> Void = {}

  var offline: Bool { path?.online == false }

  func start(_ changed: @escaping () -> Void) {
    self.changed = changed

    #if DEBUG
      // The simulator shares the Mac's network, so a screenshot run can say it's offline instead.
      if DemoMode.offline {
        path = NetworkPath(online: false, interfaces: [])

        return
      }
    #endif

    monitor.pathUpdateHandler = { [weak self] path in
      let next = NetworkPath(path)

      Task { @MainActor in self?.update(next) }
    }
    monitor.start(queue: DispatchQueue(label: "Visor network"))
  }

  private func update(_ next: NetworkPath) {
    let wakes = next.wakes(from: path)

    path = next

    if wakes { changed() }
  }
}
