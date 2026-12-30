import Observation
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI rebuilds a page's whole view graph each time it's shown anew, so visited pages stay built behind the shown one
@Observable
final class KeptPages {
  // oxlint-disable-next-line visor/comments -- Chromium, WebKit and Metal terminals hold their surfaces while in a window, so only the last few places shown keep these pages
  private static let heavy: Set<Place> = [.sites, .terminal, .code]
  private static let recently = 3

  private(set) var places: [Place] = []
  // oxlint-disable-next-line visor/comments -- a hidden page keeps its last room, or SwiftUI lays it out on every resize frame; unobserved, so a resize doesn't redraw the workspace
  @ObservationIgnored private var sizes: [Place: CGSize] = [:]
  @ObservationIgnored private var size = CGSize.zero
  @ObservationIgnored private var recent: [Place] = []

  init() { LowMemory.clears { [weak self] in self?.dropHidden() } }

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
