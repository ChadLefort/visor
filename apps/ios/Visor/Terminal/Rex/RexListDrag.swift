import Observation
import SwiftUI
import VisorKit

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
  func anchor(in window: RexSessions.Window, of session: String) -> String? {
    guard self.session == session, !window.panes.contains(where: { $0.id == block }), let shown = window.shown
    else { return nil }

    return shown
  }

  func breaksOut(of session: RexSessions.Session) -> Bool {
    self.session == session.id && session.breaksOut(block)
  }
}

extension AppModel {
  func rexMove(
    _ pane: RexPaneDrag, onto anchor: String, side: RexDropSide, workspace: RexWorkspace? = nil,
    on target: RexTarget? = nil
  ) {
    rexAct(
      "Couldn't move the pane", session: pane.session, .movePane(pane.block, onto: anchor, side: side),
      workspace: workspace, on: target)
  }

  func rexBreakOut(_ pane: RexPaneDrag, workspace: RexWorkspace? = nil, on target: RexTarget? = nil) {
    rexAct(
      "Couldn't move the pane to its own tab", session: pane.session, .breakOut(pane.block), workspace: workspace,
      on: target)
  }
}

@Observable
final class RexListDrag {
  var dragging: RexPaneDrag?
  private(set) var drops = 0

  func dropped() { drops += 1 }
}

enum RexDropTarget {
  case tab(RexSessions.Window, session: String)
  case pane(RexSessions.Pane, session: String)
  case session(RexSessions.Session)

  func move(of pane: RexPaneDrag, at point: CGPoint, in size: CGSize) -> RexDropMove? {
    switch self {
    case .tab(let window, let session):
      return pane.anchor(in: window, of: session).map {
        .split(anchor: $0, side: RexDropSide(nearest: point, in: size))
      }
    case .pane(let target, let session):
      guard pane.session == session, pane.block != target.id, !target.floating else { return nil }

      return .split(anchor: target.id, side: RexDropSide(nearest: point, in: size))
    case .session(let session):
      return pane.breaksOut(of: session) ? .breakOut : nil
    }
  }
}

enum RexDropMove: Equatable {
  case split(anchor: String, side: RexDropSide)
  case breakOut
}

extension View {
  func rexPaneDraggable(
    _ pane: RexPaneDrag, title: String, window: RexSessions.Window, session: RexSessions.Session, drag: RexListDrag,
    workspace: RexWorkspace? = nil, on target: RexTarget? = nil
  ) -> some View {
    modifier(
      RexPaneDraggable(
        pane: pane, title: title, window: window, session: session, drag: drag, workspace: workspace, target: target))
  }

  func rexMoveActions(
    _ pane: RexPaneDrag, in session: RexSessions.Session, workspace: RexWorkspace? = nil, on target: RexTarget? = nil
  )
    -> some View
  {
    modifier(RexMoveActions(pane: pane, session: session, workspace: workspace, target: target))
  }

  func rexDropRow(
    _ target: RexDropTarget, drag: RexListDrag, cornerRadius: CGFloat = TerminalsView.cardCorner,
    workspace: RexWorkspace? = nil, on visor: RexTarget? = nil
  ) -> some View {
    modifier(RexDropRow(target: target, drag: drag, cornerRadius: cornerRadius, workspace: workspace, visor: visor))
  }
}

struct RexMoveItems: View {
  @Environment(AppModel.self) private var app
  let pane: RexPaneDrag
  let session: RexSessions.Session
  var workspace: RexWorkspace?
  var target: RexTarget?

  var body: some View {
    let targets = session.windows.enumerated().compactMap { index, window in
      pane.anchor(in: window, of: session.id).map { (anchor: $0, name: window.name(index + 1)) }
    }

    if !targets.isEmpty {
      Menu("Split with", systemImage: "rectangle.split.2x1") {
        ForEach(targets, id: \.anchor) { anchor in
          Menu(anchor.name) {
            ForEach(RexDropSide.allCases, id: \.self) { side in
              Button(side.rawValue.capitalized) {
                app.rexMove(pane, onto: anchor.anchor, side: side, workspace: workspace, on: target)
              }
            }
          }
        }
      }
    }

    if pane.breaksOut(of: session) {
      Button("Move to its own tab", systemImage: "rectangle.portrait.and.arrow.right") {
        app.rexBreakOut(pane, workspace: workspace, on: target)
      }
    }
  }
}

private struct RexPaneDraggable: ViewModifier {
  let pane: RexPaneDrag
  let title: String
  let window: RexSessions.Window
  let session: RexSessions.Session
  let drag: RexListDrag
  let workspace: RexWorkspace?
  let target: RexTarget?

  func body(content: Content) -> some View {
    content
      .draggable(pane) {
        HStack(spacing: 10) {
          if window.panes.count > 1 {
            RexLayoutPreview(window: window, current: pane.block).frame(width: 44)
          } else {
            RexProgramMark(program: window.panes.first?.program, size: 18)
          }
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
      .rexMoveActions(pane, in: session, workspace: workspace, on: target)
  }
}

private struct RexMoveActions: ViewModifier {
  @Environment(AppModel.self) private var app
  let pane: RexPaneDrag
  let session: RexSessions.Session
  let workspace: RexWorkspace?
  let target: RexTarget?
  @State private var splitting: (anchor: String, name: String)?

  func body(content: Content) -> some View {
    content
      .accessibilityActions {
        ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, target in
          if let anchor = pane.anchor(in: target, of: session.id) {
            Button("Split with \(target.name(index + 1))…") { splitting = (anchor, target.name(index + 1)) }
          }
        }

        if pane.breaksOut(of: session) {
          Button("Move to its own tab") { app.rexBreakOut(pane, workspace: workspace, on: target) }
        }
      }
      .confirmationDialog(
        splitting.map { "Split with \($0.name)" } ?? "",
        isPresented: Binding(get: { splitting != nil }, set: { if !$0 { splitting = nil } }),
        titleVisibility: .visible
      ) {
        ForEach(RexDropSide.allCases, id: \.self) { side in
          Button(side.rawValue.capitalized) {
            if let anchor = splitting?.anchor {
              app.rexMove(pane, onto: anchor, side: side, workspace: workspace, on: target)
            }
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
  let cornerRadius: CGFloat
  let workspace: RexWorkspace?
  let visor: RexTarget?
  @State private var size = CGSize.zero
  @State private var move: RexDropMove?
  @State private var trailing = false

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: CGSize.self) {
        $0.size
      } action: {
        size = $0
      }
      .overlay {
        if let move {
          RexDropMark(move: move, clear: trailing ? .leading : .trailing, cornerRadius: cornerRadius)
        }
      }
      .dropDestination(for: RexPaneDrag.self) { items, dropping in
        move = nil

        guard let pane = items.first, let landing = target.move(of: pane, at: dropping.location, in: size) else {
          return
        }

        drag.dropped()

        switch landing {
        case .split(let anchor, let side): app.rexMove(pane, onto: anchor, side: side, workspace: workspace, on: visor)
        case .breakOut: app.rexBreakOut(pane, workspace: workspace, on: visor)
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

private struct RexDropMark: View {
  let move: RexDropMove
  let clear: HorizontalAlignment
  let cornerRadius: CGFloat

  var body: some View {
    GeometryReader { geometry in
      let area = area(in: geometry.size)

      // Inset and concentric with the card, whose clip would cut a tighter corner on its first row.
      RoundedRectangle(cornerRadius: max(4, cornerRadius - dropInset))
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
  fileprivate var place: String {
    switch self {
    case .left: "left"
    case .right: "right"
    case .top: "above"
    case .bottom: "below"
    }
  }
}

private let dropInset: CGFloat = 4
