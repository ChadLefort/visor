import AppKit
import SwiftUI

struct VimListStops {
  struct Stop: Equatable {
    let id: String
    var heading = false
  }

  let all: [Stop]
  let current: () -> String?
  let land: (String) -> Void

  private var at: Int? {
    let id = current()

    return all.firstIndex { $0.id == id }
  }

  func step(_ by: Int) -> Int? {
    guard !all.isEmpty else { return nil }

    return min(max((at ?? (by > 0 ? -1 : all.count)) + by, 0), all.count - 1)
  }

  func section(_ by: Int) -> Int? {
    let starts = all.indices.filter { $0 == 0 || all[$0].heading }
    let here = starts.lastIndex { $0 <= at ?? 0 } ?? 0

    guard starts.indices.contains(here + by) else { return nil }

    let start = starts[here + by]
    let row = start + 1

    return all[start].heading && row < all.count && !all[row].heading ? row : start
  }
}

extension View {
  func vimListStops(_ stops: VimListStops) -> some View { background { VimListStopsAnchor(stops: stops) } }
}

private struct VimListStopsAnchor: NSViewRepresentable {
  let stops: VimListStops

  func makeNSView(context: Context) -> VimListStopsView { VimListStopsView(stops: stops) }

  func updateNSView(_ view: VimListStopsView, context: Context) { view.stops = stops }
}

final class VimListStopsView: ClickThroughView {
  private static var shown: [Weak<VimListStopsView>] = []

  fileprivate(set) var stops: VimListStops
  private weak var scroll: NSScrollView?

  init(stops: VimListStops) {
    self.stops = stops
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    Self.shown.removeAll { $0.value == nil || $0.value === self }

    if window != nil { Self.shown.append(Weak(value: self)) }
  }

  static func stops(of table: any KeyedRows) -> VimListStops? {
    shown.compactMap(\.value).first { $0.list === table }?.stops
  }

  private var list: NSView? {
    if scroll?.window == nil { scroll = scrollViewBehind() }

    return scroll?.documentView
  }
}
