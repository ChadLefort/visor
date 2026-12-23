import Dispatch
import Observation
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI builds a page's whole view graph again each time it's shown anew
/// The places visited since launch, whose pages stay built behind the shown one, so going back to one is instant.
@Observable
final class KeptPages {
  // oxlint-disable-next-line visor/comments -- Chromium, WebKit and the terminals' Metal layers hold on to their surfaces while in a window
  /// Pages that cost far more to keep than a list does, so only one of the last few places shown keeps its own.
  private static let heavy: Set<Place> = [.sites, .terminal, .code]
  private static let recently = 3

  private(set) var places: [Place] = []
  // oxlint-disable-next-line visor/comments -- SwiftUI lays a hidden view out again whenever the room it's offered changes
  /// The room each page had when last shown, kept out of observation so a live resize or a sliding sidebar doesn't
  /// redraw the workspace; a page sent behind keeps the room it had, so it isn't laid out on every frame of either.
  @ObservationIgnored private var sizes: [Place: CGSize] = [:]
  @ObservationIgnored private var size = CGSize.zero
  @ObservationIgnored private var recent: [Place] = []
  @ObservationIgnored private var pressure: DispatchSourceMemoryPressure?

  init() {
    let source = DispatchSource.makeMemoryPressureSource(eventMask: [.warning, .critical], queue: .main)

    source.setEventHandler { [weak self] in
      MainActor.assumeIsolated { self?.dropHidden() }
    }
    source.resume()
    pressure = source
  }

  isolated deinit { pressure?.cancel() }

  func places(showing place: Place) -> [Place] { places.contains(place) ? places : places + [place] }

  func size(behind place: Place) -> CGSize? { sizes[place] }

  func show(_ place: Place) {
    recent = (recent.filter { $0 != place } + [place]).suffix(Self.recently)
    sizes[place] = size
    keep(places(showing: place).filter { !Self.heavy.contains($0) || recent.contains($0) })
  }

  func resize(_ place: Place, to next: CGSize) {
    size = next
    sizes[place] = next
  }

  func forget() {
    recent = []
    keep([])
  }

  private func dropHidden() { keep(recent.suffix(1)) }

  private func keep(_ next: [Place]) {
    sizes = sizes.filter { next.contains($0.key) }
    if next != places { places = next }
  }
}

/// Tells a kept page whether it can be seen, so it stops animating and reading while another page is shown.
struct PageSeen: ViewModifier {
  let shown: Bool
  @Environment(\.windowVisibility) private var window
  @State private var page = WindowVisibility()

  func body(content: Content) -> some View {
    content
      .environment(\.windowVisibility, page)
      .onChange(of: shown && window.visible, initial: true) { page.visible = $1 }
  }
}
