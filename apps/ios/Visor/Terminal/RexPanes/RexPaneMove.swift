import Observation
import SwiftUI
import VisorKit

@Observable
final class RexPaneMover {
  let session: String
  let block: String
  let name: String
  let target: RexTarget?
  var move: RexPaneMove?
  @ObservationIgnored var maps: [String: CGRect] = [:]
  @ObservationIgnored var titles: [String: CGRect] = [:]
  @ObservationIgnored var strip = CGRect.null
  @ObservationIgnored private let ticks = UISelectionFeedbackGenerator()

  init(session: String, block: String, name: String, target: RexTarget?) {
    self.session = session
    self.block = block
    self.name = name
    self.target = target
  }

  func track(_ point: CGPoint, in session: RexSessions.Session) {
    let now = strip.contains(point) ? nil : landing(at: point, in: session)

    guard now != move else { return }

    move = now

    if now != nil { ticks.selectionChanged() }
  }

  private func landing(at point: CGPoint, in session: RexSessions.Session) -> RexPaneMove? {
    if let tab = titles.first(where: { $0.value.insetBy(dx: 0, dy: -8).contains(point) })?.key {
      return session.move(of: block, ontoTab: tab)
    }

    for window in session.windows {
      guard let map = maps[window.id], map.contains(point) else { continue }

      let inside = CGPoint(x: point.x - map.minX, y: point.y - map.minY)

      guard let pane = window.pane(at: inside, in: map.size) else { return nil }

      let frame = pane.frame(in: map.size)
      let side = RexDropSide(
        nearest: CGPoint(x: inside.x - frame.minX, y: inside.y - frame.minY), in: frame.size)

      return session.move(of: block, over: pane, side: side)
    }

    return session.move(of: block, over: nil, side: .right)
  }
}

extension View {
  func rexPaneMovable(
    _ pane: RexSessions.Pane, name: String, in session: RexSessions.Session, on target: RexTarget?
  ) -> some View {
    modifier(RexPaneMovable(pane: pane, name: name, session: session.id, target: target))
  }
}

extension AppModel {
  // oxlint-disable-next-line visor/comments -- iOS sends a drop and the drag's end in either order
  // The system sends the drop and the drag's end in either order.
  func endPaneMove(dropped: Bool) {
    guard let mover = terminals.paneMove else { return }

    terminals.paneMove = nil

    guard dropped else { return }

    let pane = RexPaneDrag(session: mover.session, block: mover.block)

    switch mover.move {
    case .split(let anchor, let side): rexMove(pane, onto: anchor, side: side, on: mover.target)
    case .breakOut: rexBreakOut(pane, on: mover.target)
    case .reorder(let window, _, let order): moveRexTab(window, to: order, in: mover.session, on: mover.target)
    case .putBack, nil: return
    }

    UIImpactFeedbackGenerator(style: .light).impactOccurred()
  }
}

private struct RexPaneMovable: ViewModifier {
  @Environment(AppModel.self) private var app
  let pane: RexSessions.Pane
  let name: String
  let session: String
  let target: RexTarget?

  func body(content: Content) -> some View {
    content
      .draggable(RexPaneDrag(session: session, block: pane.id)) {
        HStack(spacing: 6) {
          RexProgramMark(program: pane.program, size: 16)
          Text(name).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Palette.panelLight, in: .capsule)
        .overlay { Capsule().strokeBorder(Palette.accent, lineWidth: 1.5) }
        .contentShape(.dragPreview, .capsule)
      }
      .onDragSessionUpdated { dragging in
        switch dragging.phase {
        case .initial, .active:
          if app.terminals.paneMove?.block != pane.id {
            app.terminals.paneMove = RexPaneMover(session: session, block: pane.id, name: name, target: target)
          }
        case .ending(let operation), .ended(let operation):
          app.endPaneMove(dropped: operation == .copy || operation == .move)
        default:
          app.endPaneMove(dropped: false)
        }
      }
  }
}

struct RexPaneMoveView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let mover: RexPaneMover
  @State private var shown = false
  @State private var origin = CGPoint.zero

  private var list: RexList { app.rexList(for: mover.target?.member) }

  var body: some View {
    let session = list.sessions?.sessions.first { $0.id == mover.session }
    let out = mover.move == .breakOut

    ZStack {
      Rectangle()
        .fill(.ultraThinMaterial)
        .overlay(Color.black.opacity(0.35))
        .ignoresSafeArea()

      if let session {
        VStack(spacing: 14) {
          Text("Moving \(Text(mover.name).bold())")
            .font(.headline)
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          maps(session)
            .opacity(out ? 0.45 : 1)
            .scaleEffect(shown || reduceMotion ? 1 : 0.94)

          strip(session)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
      }

    }
    .overlay {
      if out {
        ContainerRelativeShape().strokeBorder(Palette.accent, lineWidth: 3).ignoresSafeArea()
      }
    }
    .contentShape(.rect)
    .onGeometryChange(for: CGPoint.self) {
      $0.frame(in: .global).origin
    } action: {
      origin = $0
    }
    .dropDestination(for: RexPaneDrag.self) { _, _ in app.endPaneMove(dropped: true) }
    .onDropSessionUpdated { dropping in
      guard let session = list.sessions?.sessions.first(where: { $0.id == mover.session }) else { return }

      mover.track(CGPoint(x: origin.x + dropping.location.x, y: origin.y + dropping.location.y), in: session)
    }
    .animation(reduceMotion ? nil : .snappy(duration: 0.18), value: mover.move)
    .onTapGesture { app.endPaneMove(dropped: false) }
    .onChange(of: session?.window(holding: mover.block) == nil) { _, gone in
      if gone { app.endPaneMove(dropped: false) }
    }
    .onAppear {
      withAnimation(.spring(response: 0.28, dampingFraction: 0.8)) { shown = true }
    }
  }

  private func maps(_ session: RexSessions.Session) -> some View {
    GeometryReader { geometry in
      let count = session.windows.count
      let columns = count > 3 ? 2 : 1
      let rows = Int((Double(count) / Double(columns)).rounded(.up))
      let gap: CGFloat = 12
      let title: CGFloat = 22
      let tall = (geometry.size.height - gap * CGFloat(rows - 1)) / CGFloat(max(rows, 1)) - title
      let width = max(0, min((geometry.size.width - gap * CGFloat(columns - 1)) / CGFloat(columns), tall * 1.6))
      let numbered = Array(session.windows.enumerated())

      VStack(spacing: gap) {
        ForEach(0..<rows, id: \.self) { row in
          HStack(alignment: .top, spacing: gap) {
            ForEach(numbered[(row * columns)..<min(count, row * columns + columns)], id: \.element.id) {
              index, window in
              map(window, number: index + 1, width: width)
            }
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  private func map(_ window: RexSessions.Window, number: Int, width: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(window.name(number))
        .font(.caption.weight(.semibold))
        .foregroundStyle(Self.landsOn(window.id, mover.move) ? Palette.accent : Palette.muted)
        .lineLimit(1)
        .frame(width: width, height: 16, alignment: .leading)
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .global)
        } action: {
          mover.titles[window.id] = $0
        }

      RexBigMap(window: window) {
        mover.maps[window.id] = $0
      } tile: { pane, index, frame in
        RexBigTile(
          pane: pane, name: pane.name(index), detail: list.status(of: pane).label ?? pane.program,
          size: frame.size, look: pane.id == mover.block ? .moving : .plain,
          current: pane.id == mover.block && mover.move == .putBack
        )
        .overlay(alignment: .topLeading) {
          if case .split(pane.id, let side) = mover.move {
            let half = Self.half(side, of: frame.size)

            RoundedRectangle(cornerRadius: min(10, half.height / 4))
              .fill(Palette.accent.opacity(0.35))
              .strokeBorder(Palette.accent, lineWidth: 2)
              .frame(width: half.width, height: half.height)
              .offset(x: half.minX, y: half.minY)
          }
        }
      }
      .frame(width: width)
    }
  }

  private func strip(_ session: RexSessions.Session) -> some View {
    let move = mover.move

    return HStack(spacing: 12) {
      if let move {
        if let tiles = session.layout(after: move, of: mover.block) {
          RexLayoutPreview(tiles: tiles, active: mover.block).frame(width: 54)
        }

        Text(Self.saying(move, in: session)).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
        Spacer(minLength: 0)
      }
    }
    .padding(14)
    .frame(maxWidth: .infinity, minHeight: 64)
    .background(Palette.panel.opacity(move == nil ? 0 : 1), in: .rect(cornerRadius: 18))
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .global)
    } action: {
      mover.strip = $0
    }
  }

  static func saying(_ move: RexPaneMove, in session: RexSessions.Session) -> String {
    switch move {
    case .putBack: "Put it back"
    case .breakOut: "Move to its own tab"
    case .split(let target, let side): "Split \(side.beside) \(name(of: target, in: session))"
    case .reorder(let window, _, let order):
      RexOrder.before(window, in: order).map { "Move the tab before \(tabName($0, in: session))" }
        ?? "Move the tab to the end"
    }
  }

  private static func landsOn(_ tab: String, _ move: RexPaneMove?) -> Bool {
    if case .reorder(_, tab, _) = move { true } else { false }
  }

  private static func tabName(_ id: String, in session: RexSessions.Session) -> String {
    guard let index = session.windows.firstIndex(where: { $0.id == id }) else { return "the tab" }

    return session.windows[index].name(index + 1)
  }

  private static func name(of block: String, in session: RexSessions.Session) -> String {
    guard let window = session.window(holding: block), let index = window.panes.firstIndex(where: { $0.id == block })
    else { return "the pane" }

    return window.panes[index].name(index + 1)
  }

  private static func half(_ side: RexDropSide, of size: CGSize) -> CGRect {
    switch side {
    case .left: CGRect(x: 0, y: 0, width: size.width / 2, height: size.height)
    case .right: CGRect(x: size.width / 2, y: 0, width: size.width / 2, height: size.height)
    case .top: CGRect(x: 0, y: 0, width: size.width, height: size.height / 2)
    case .bottom: CGRect(x: 0, y: size.height / 2, width: size.width, height: size.height / 2)
    }
  }
}

extension RexDropSide {
  fileprivate var beside: String {
    switch self {
    case .left: "left of"
    case .right: "right of"
    case .top: "above"
    case .bottom: "below"
    }
  }
}
