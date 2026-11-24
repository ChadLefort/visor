import Observation
import SwiftUI
import VisorKit

/// A Rex pane on its way across the terminal list. It only travels within the app, as text naming its
/// session and block.
nonisolated struct RexPaneDrag: Transferable, Hashable {
  let session: String
  let block: String

  static var transferRepresentation: some TransferRepresentation {
    ProxyRepresentation(exporting: { "\($0.session) \($0.block)" }, importing: parse)
  }

  private static func parse(_ text: String) throws -> RexPaneDrag {
    let parts = text.split(separator: " ").map(String.init)

    guard parts.count == 2, parts[0].hasPrefix("session:"), parts[1].hasPrefix("block:") else {
      throw CocoaError(.coderReadCorrupt)
    }

    return RexPaneDrag(session: parts[0], block: parts[1])
  }
}

extension RexPaneDrag {
  /// The pane this one splits beside when it lands on another tab: the one that tab shows, for a pane
  /// of the same session.
  func anchor(in window: RexSessions.Window, of session: String) -> String? {
    guard self.session == session, !window.panes.contains(where: { $0.id == block }), let shown = window.shown
    else { return nil }

    return shown
  }

  /// Whether it can leave its tab for one of its own: it's in a split of a tab of `session`. A
  /// floating pane has no split to leave.
  func breaksOut(of session: RexSessions.Session) -> Bool {
    guard self.session == session.id else { return false }

    return session.windows.contains { window in
      let tiled = window.panes.filter { !$0.floating }

      return tiled.count > 1 && tiled.contains { $0.id == block }
    }
  }
}

extension AppModel {
  /// A pane moves into a split beside `anchor`, as a drop on a tab or its accessibility action asks.
  func rexMove(_ pane: RexPaneDrag, onto anchor: String, side: RexDropSide) {
    rexAct("Couldn't move the pane", session: pane.session, .movePane(pane.block, onto: anchor, side: side))
  }

  /// A pane leaves its split for a tab of its own.
  func rexBreakOut(_ pane: RexPaneDrag) {
    rexAct("Couldn't move the pane to its own tab", session: pane.session, .breakOut(pane.block))
  }
}

/// The pane being dragged in the terminal list, for the drop targets to show whether they take it,
/// and the drops, for the haptic each one gives.
@Observable
final class RexListDrag {
  var dragging: RexPaneDrag?
  private(set) var drops = 0

  func dropped() { drops += 1 }
}

extension View {
  /// Lets a pane, or a tab holding just one, be held and dragged onto another tab of its session. A
  /// short hold still opens the row's menu. Its accessibility actions do the same as the drops.
  func rexPaneDraggable(
    _ pane: RexPaneDrag, title: String, window: RexSessions.Window, session: RexSessions.Session, drag: RexListDrag
  ) -> some View {
    modifier(RexPaneDraggable(pane: pane, title: title, window: window, session: session, drag: drag))
  }

  /// A tab that takes a dragged pane of its session into a split with the pane it shows, on the side
  /// of the row the pane is over.
  func rexTabDrop(_ window: RexSessions.Window, in session: String, drag: RexListDrag) -> some View {
    modifier(RexTabDrop(window: window, session: session, drag: drag))
  }

  /// A session's row, which takes a pane from one of its split tabs into a tab of its own.
  func rexBreakOutDrop(_ session: RexSessions.Session, drag: RexListDrag) -> some View {
    modifier(RexBreakOutDrop(session: session, drag: drag))
  }
}

/// A pane's moves, for a row's long-press menu: into a split with another tab of its session, on the
/// side picked, or out of its split to a tab of its own. They do what the drops do.
struct RexMoveItems: View {
  @Environment(AppModel.self) private var app
  let pane: RexPaneDrag
  let session: RexSessions.Session

  var body: some View {
    let targets = session.windows.enumerated().compactMap { index, window in
      pane.anchor(in: window, of: session.id).map { (anchor: $0, name: window.name(index + 1)) }
    }

    if !targets.isEmpty {
      Menu("Split with", systemImage: "rectangle.split.2x1") {
        ForEach(targets, id: \.anchor) { target in
          Menu(target.name) {
            ForEach(RexDropSide.allCases, id: \.self) { side in
              Button(side.rawValue.capitalized) { app.rexMove(pane, onto: target.anchor, side: side) }
            }
          }
        }
      }
    }

    if pane.breaksOut(of: session) {
      Button("Move to its own tab", systemImage: "rectangle.portrait.and.arrow.right") { app.rexBreakOut(pane) }
    }
  }
}

private struct RexPaneDraggable: ViewModifier {
  @Environment(AppModel.self) private var app
  let pane: RexPaneDrag
  let title: String
  let window: RexSessions.Window
  let session: RexSessions.Session
  let drag: RexListDrag
  /// The tab whose side the pane is to take, while that's asked.
  @State private var splitting: (anchor: String, name: String)?

  func body(content: Content) -> some View {
    content
      .draggable(pane) {
        HStack(spacing: 10) {
          RexLayoutPreview(window: window, current: pane.block).frame(width: 44)
          Text(title).font(.body.weight(.medium)).foregroundStyle(Palette.text)
        }
        .padding(10)
        .background(Palette.panel, in: .rect(cornerRadius: 12))
      }
      .onDragSessionUpdated { session in
        switch session.phase {
        case .initial, .active: if drag.dragging != pane { drag.dragging = pane }
        default: drag.dragging = nil
        }
      }
      .accessibilityActions {
        ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, target in
          if let anchor = pane.anchor(in: target, of: session.id) {
            Button("Split with \(target.name(index + 1))…") { splitting = (anchor, target.name(index + 1)) }
          }
        }

        if pane.breaksOut(of: session) {
          Button("Move to its own tab") { app.rexBreakOut(pane) }
        }
      }
      .confirmationDialog(
        splitting.map { "Split with \($0.name)" } ?? "",
        isPresented: Binding(get: { splitting != nil }, set: { if !$0 { splitting = nil } }),
        titleVisibility: .visible
      ) {
        ForEach(RexDropSide.allCases, id: \.self) { side in
          Button(side.rawValue.capitalized) {
            if let anchor = splitting?.anchor { app.rexMove(pane, onto: anchor, side: side) }
          }
        }
      } message: {
        Text("The side of it the pane takes.")
      }
  }
}

private struct RexTabDrop: ViewModifier {
  @Environment(AppModel.self) private var app
  let window: RexSessions.Window
  let session: String
  let drag: RexListDrag
  @State private var size = CGSize.zero
  @State private var side: RexDropSide?

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGSize.self) {
        $0.size
      } action: {
        size = $0
      }
      .overlay { if let side { RexDropHalf(side: side) } }
      .onDropSessionUpdated { dropping in
        switch dropping.phase {
        case .entering, .active:
          side = takes ? Self.side(at: dropping.location, in: size) : nil
        default: side = nil
        }
      }
      .dropDestination(for: RexPaneDrag.self) { items, dropping in
        let at = Self.side(at: dropping.location, in: size)

        side = nil

        guard let pane = items.first, let anchor = pane.anchor(in: window, of: session) else { return }

        drag.dropped()
        app.rexMove(pane, onto: anchor, side: at)
      }
  }

  /// Whether the pane being dragged can drop here. A drag the list didn't see start may still be one.
  private var takes: Bool { drag.dragging.map { $0.anchor(in: window, of: session) != nil } ?? true }

  /// The edge of the row nearest the finger, measured as fractions so a wide row still has a top half.
  static func side(at point: CGPoint, in size: CGSize) -> RexDropSide {
    let x = size.width > 0 ? point.x / size.width : 0.5
    let y = size.height > 0 ? point.y / size.height : 0.5
    let edges: [(RexDropSide, Double)] = [(.left, x), (.right, 1 - x), (.top, y), (.bottom, 1 - y)]

    return edges.min { $0.1 < $1.1 }?.0 ?? .right
  }
}

/// The half of a tab a dropped pane would take.
private struct RexDropHalf: View {
  let side: RexDropSide

  var body: some View {
    GeometryReader { geometry in
      let size = geometry.size
      let half =
        switch side {
        case .left: CGRect(x: 0, y: 0, width: size.width / 2, height: size.height)
        case .right: CGRect(x: size.width / 2, y: 0, width: size.width / 2, height: size.height)
        case .top: CGRect(x: 0, y: 0, width: size.width, height: size.height / 2)
        case .bottom: CGRect(x: 0, y: size.height / 2, width: size.width, height: size.height / 2)
        }

      RoundedRectangle(cornerRadius: 10)
        .fill(Palette.accent.opacity(0.22))
        .stroke(Palette.accent, lineWidth: 1.5)
        .frame(width: half.width, height: half.height)
        .offset(x: half.minX, y: half.minY)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

private struct RexBreakOutDrop: ViewModifier {
  @Environment(AppModel.self) private var app
  let session: RexSessions.Session
  let drag: RexListDrag
  @State private var hovering = false

  func body(content: Content) -> some View {
    content
      .overlay {
        if hovering {
          RoundedRectangle(cornerRadius: 10).fill(Palette.accent.opacity(0.22)).stroke(Palette.accent, lineWidth: 1.5)
            .allowsHitTesting(false)
        }
      }
      .onDropSessionUpdated { dropping in
        switch dropping.phase {
        case .entering, .active: hovering = drag.dragging.map { $0.breaksOut(of: session) } ?? true
        default: hovering = false
        }
      }
      .dropDestination(for: RexPaneDrag.self) { items, _ in
        hovering = false

        guard let pane = items.first, pane.breaksOut(of: session) else { return }

        drag.dropped()
        app.rexBreakOut(pane)
      }
  }
}
