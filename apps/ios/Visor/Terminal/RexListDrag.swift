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

/// A row a dragged pane can land on: a tab, to split with the pane it shows, or a session, for a tab of
/// its own.
enum RexDropTarget {
  case tab(RexSessions.Window, session: String)
  case session(RexSessions.Session)

  /// What `pane` does if let go at `point` in a row of `size`, if this row takes it.
  func move(of pane: RexPaneDrag, at point: CGPoint, in size: CGSize) -> RexDropMove? {
    switch self {
    case .tab(let window, let session):
      pane.anchor(in: window, of: session).map { .split(anchor: $0, side: RexDropSide(nearest: point, in: size)) }
    case .session(let session):
      pane.breaksOut(of: session) ? .breakOut : nil
    }
  }
}

enum RexDropMove: Equatable {
  case split(anchor: String, side: RexDropSide)
  case breakOut
}

extension View {
  /// Lets a pane, or a tab holding just one, be held and dragged onto another tab of its session. A
  /// hold that moves at once drags it; one held still opens the row's menu, whose moves do the same as
  /// the drops, as its accessibility actions do.
  func rexPaneDraggable(
    _ pane: RexPaneDrag, title: String, window: RexSessions.Window, session: RexSessions.Session, drag: RexListDrag
  ) -> some View {
    modifier(RexPaneDraggable(pane: pane, title: title, window: window, session: session, drag: drag))
  }

  /// A row a dragged pane can land on, which shows where it would go, and what it would do, while the
  /// pane is over it.
  func rexDropRow(_ target: RexDropTarget, drag: RexListDrag) -> some View {
    modifier(RexDropRow(target: target, drag: drag))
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
        .contentShape(.dragPreview, .rect(cornerRadius: 12))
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

private struct RexDropRow: ViewModifier {
  @Environment(AppModel.self) private var app
  let target: RexDropTarget
  let drag: RexListDrag
  @State private var size = CGSize.zero
  @State private var move: RexDropMove?
  /// Which half of the row the finger is in, for the label to stay clear of the pane under it.
  @State private var trailing = false

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGSize.self) {
        $0.size
      } action: {
        size = $0
      }
      .overlay { if let move { RexDropMark(move: move, clear: trailing ? .leading : .trailing) } }
      .dropDestination(for: RexPaneDrag.self) { items, dropping in
        move = nil

        guard let pane = items.first, let landing = target.move(of: pane, at: dropping.location, in: size) else {
          return
        }

        drag.dropped()

        switch landing {
        case .split(let anchor, let side): app.rexMove(pane, onto: anchor, side: side)
        case .breakOut: app.rexBreakOut(pane)
        }
      }
      // Outside the drop destination, which is how it hears that destination's session.
      .onDropSessionUpdated { dropping in
        switch dropping.phase {
        case .entering, .active:
          let now = drag.dragging.flatMap { target.move(of: $0, at: dropping.location, in: size) }

          if now != move { move = now }
          if (dropping.location.x > size.width / 2) != trailing { trailing.toggle() }
        default: move = nil
        }
      }
  }
}

/// The part of a row a dropped pane would take, and what it would do: a half of a tab, or a whole
/// session, with a label saying so at the end of the row `clear` of the finger and the pane it holds.
private struct RexDropMark: View {
  let move: RexDropMove
  let clear: HorizontalAlignment

  var body: some View {
    GeometryReader { geometry in
      let area = area(in: geometry.size)

      // Inset and concentric with the card, whose clip would cut a tighter corner on its first row.
      RoundedRectangle(cornerRadius: cardCorner - dropInset)
        .fill(Palette.accent.opacity(0.22))
        .strokeBorder(Palette.accent, lineWidth: 1.5)
        .frame(width: area.width, height: area.height)
        .offset(x: area.minX, y: area.minY)
    }
    .padding(dropInset)
    .overlay(alignment: Alignment(horizontal: clear, vertical: .center)) {
      Text(label)
        .font(.caption.weight(.semibold))
        .foregroundStyle(Palette.onAccent)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(Palette.accent, in: .capsule)
        .fixedSize()
        .padding(.horizontal, 12)
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private var label: String {
    switch move {
    case .split(_, let side): "Split \(side.place)"
    case .breakOut: "Own tab"
    }
  }

  private func area(in size: CGSize) -> CGRect {
    guard case .split(_, let side) = move else { return CGRect(origin: .zero, size: size) }

    return switch side {
    case .left: CGRect(x: 0, y: 0, width: size.width / 2, height: size.height)
    case .right: CGRect(x: size.width / 2, y: 0, width: size.width / 2, height: size.height)
    case .top: CGRect(x: 0, y: 0, width: size.width, height: size.height / 2)
    case .bottom: CGRect(x: 0, y: size.height / 2, width: size.width, height: size.height / 2)
    }
  }
}

extension RexDropSide {
  /// Where the pane goes, as the drop's label says it.
  fileprivate var place: String {
    switch self {
    case .left: "left"
    case .right: "right"
    case .top: "above"
    case .bottom: "below"
    }
  }
}

/// How far a drop mark sits inside its row.
private let dropInset: CGFloat = 4
