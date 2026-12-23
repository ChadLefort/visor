import AppKit
import Observation
import SwiftUI
import VisorKit

/// Where a click in the rail or the sidebar is going. Building the page can hold the main thread for many frames, so
/// the click lights what it opens first, and the page follows once that frame has left for the screen. A click made
/// while a page was being built is lit before the page of the click before it, which then is never built.
@Observable
final class SidebarGoing {
  static let shared = SidebarGoing(PaneStore.shared)

  private(set) var place: Place?
  private(set) var page: Route?
  private(set) var departures = 0
  @ObservationIgnored private let panes: PaneStore
  @ObservationIgnored private var trip: Trip?

  private struct Trip {
    let routes: [Route]
    let navigation: Navigation
    let shows: Int
  }

  init(_ panes: PaneStore) { self.panes = panes }

  func go(_ routes: [Route]) {
    let app = panes.app
    let navigation = app.navigation
    let target = navigation.target(of: routes, among: app.tabs)

    guard navigation === panes.docked.navigation,
      panes.sidebar != PaneStore.SidebarState(place: target.place, path: target.path)
    else {
      end()
      app.show(routes)

      return
    }

    trip = Trip(routes: routes, navigation: navigation, shows: navigation.shows)
    departures += 1
    if place != target.place { place = target.place }
    if page != target.path.last { page = target.path.last }
  }

  func arrive() {
    guard let trip else { return }

    end()

    if panes.app.navigation === trip.navigation, trip.navigation.shows == trip.shows { panes.app.show(trip.routes) }
  }

  private func end() {
    trip = nil
    if place != nil { place = nil }
    if page != nil { page = nil }
  }
}

/// Sits behind the rail and the sidebar, where it's updated together with the row a click lights.
struct SidebarArrival: View {
  var body: some View {
    ArrivalView(departure: SidebarGoing.shared.departures).allowsHitTesting(false).accessibilityHidden(true)
  }
}

private struct ArrivalView: NSViewRepresentable {
  let departure: Int

  func makeNSView(context: Context) -> ArrivalNSView { ArrivalNSView(departure: departure) }

  func updateNSView(_ view: ArrivalNSView, context: Context) { view.follow(departure) }
}

private final class ArrivalNSView: NSView {
  private var departure: Int

  init(departure: Int) {
    self.departure = departure
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  func follow(_ next: Int) {
    guard next != departure else { return }

    departure = next
    arrive(next)
  }

  private func arrive(_ leaving: Int) {
    afterCommit { [weak self] in
      guard let self, leaving == departure else { return }

      if clickWaiting { arrive(leaving) } else { SidebarGoing.shared.arrive() }
    }
  }

  private var clickWaiting: Bool {
    guard
      let event = NSApp.nextEvent(
        matching: [.leftMouseDown, .leftMouseUp], until: .distantPast, inMode: .default, dequeue: false),
      event.window === window
    else { return false }

    return bounds.contains(convert(event.locationInWindow, from: nil))
  }
}
