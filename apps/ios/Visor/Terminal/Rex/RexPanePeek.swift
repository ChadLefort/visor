import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
// An overlay rather than a full-screen cover, which would cancel the touch still holding the map.
@Observable
final class RexPanePeek {
  let window: String
  let list: RexList
  let current: String?
  private let pick: (RexSessions.Pane) -> Void
  private(set) var hovered: String?
  @ObservationIgnored var frame: CGRect = .zero
  @ObservationIgnored private var start: CGPoint?
  @ObservationIgnored private var moved = false
  @ObservationIgnored private let ticks = UISelectionFeedbackGenerator()

  init(window: String, list: RexList, current: String?, pick: @escaping (RexSessions.Pane) -> Void) {
    self.window = window
    self.list = list
    self.current = current
    self.pick = pick
  }

  func track(_ point: CGPoint, in window: RexSessions.Window) {
    guard let start else {
      self.start = point
      return
    }

    moved = moved || hypot(point.x - start.x, point.y - start.y) > 8

    guard moved else { return }

    let pane = window.pane(at: CGPoint(x: point.x - frame.minX, y: point.y - frame.minY), in: frame.size)

    guard hovered != pane?.id else { return }

    hovered = pane?.id

    if pane != nil { ticks.selectionChanged() }
  }

  func choose(_ pane: RexSessions.Pane) {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    pick(pane)
  }

  func release(in window: RexSessions.Window?) -> RexSessions.Pane? {
    defer { hovered = nil }

    return window?.panes.first { $0.id == hovered }
  }
}

struct RexPanePeekView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let peek: RexPanePeek
  @State private var shown = false

  var body: some View {
    let window = peek.list.sessions?.sessions.lazy.flatMap(\.windows).first { $0.id == peek.window }

    ZStack {
      Rectangle()
        .fill(.ultraThinMaterial)
        .overlay(Color.black.opacity(0.35))
        .ignoresSafeArea()
        .onTapGesture { close() }
        .accessibilityLabel("Close the panes")
        .accessibilityAddTraits(.isButton)

      if let window {
        RexBigMap(window: window) {
          peek.frame = $0
        } tile: { pane, number, frame in
          tile(pane, number: number, frame: frame)
        }
        .frame(maxWidth: 460)
        .padding(24)
        .scaleEffect(shown || reduceMotion ? 1 : 0.6)
      }
    }
    .background {
      Button("Close the panes") { close() }.keyboardShortcut(.cancelAction).hidden()
    }
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape) { close() }
    .onAppear {
      withAnimation(.spring(response: 0.28, dampingFraction: 0.72)) { shown = true }
    }
    .onChange(of: window == nil) { _, gone in
      if gone { close() }
    }
  }

  private func tile(_ pane: RexSessions.Pane, number: Int, frame: CGRect) -> some View {
    let showing = pane.id == peek.current
    let detail = showing ? "Showing" : peek.list.status(of: pane).label ?? pane.program

    return Button {
      close()
      peek.choose(pane)
    } label: {
      RexBigTile(
        pane: pane, name: pane.name(number), detail: detail, size: frame.size,
        look: pane.id == peek.hovered ? .lit : .plain, current: showing)
    }
    .buttonStyle(.plain)
    .accessibilityLabel([pane.name(number), detail].compactMap { $0 }.joined(separator: ", "))
    .accessibilityAddTraits(showing ? .isSelected : [])
  }

  private func close() {
    app.panePeek = nil
  }
}

struct RexBigMap<Tile: View>: View {
  let window: RexSessions.Window
  let placed: (CGRect) -> Void
  @ViewBuilder let tile: (RexSessions.Pane, Int, CGRect) -> Tile

  var body: some View {
    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.stacked) { pane in
          let frame = pane.frame(in: geometry.size).insetBy(dx: 3, dy: 3)

          tile(pane, (window.panes.firstIndex { $0.id == pane.id } ?? 0) + 1, frame)
            .frame(width: frame.width, height: frame.height)
            .offset(x: frame.minX, y: frame.minY)
        }
      }
    }
    .aspectRatio(1.6, contentMode: .fit)
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .global)
    } action: {
      placed($0)
    }
  }
}

struct RexBigTile: View {
  enum Look { case plain, lit, moving }

  let pane: RexSessions.Pane
  let name: String
  let detail: String?
  let size: CGSize
  var look = Look.plain
  var current = false

  var body: some View {
    let roomy = size.height >= 72 && size.width >= 90

    VStack(alignment: .leading, spacing: 2) {
      Group {
        if pane.floating {
          Image(systemName: "macwindow").font(.system(size: roomy ? 16 : 12)).foregroundStyle(Palette.muted)
        } else {
          RexProgramMark(program: pane.program, size: roomy ? 20 : 14)
        }
      }
      .padding(.bottom, roomy ? 4 : 0)

      Text(name)
        .font(roomy ? .subheadline.weight(.semibold) : .caption.weight(.semibold))
        .foregroundStyle(Palette.text)
        .lineLimit(roomy ? 2 : 1)
        .minimumScaleFactor(0.8)

      if roomy, let detail {
        Text(detail).font(.caption).foregroundStyle(current ? Palette.accent : Palette.muted).lineLimit(1)
      }
    }
    .padding(roomy ? 10 : 6)
    .frame(width: size.width, height: size.height, alignment: .bottomLeading)
    .opacity(look == .moving ? 0.5 : 1)
    .background(fill, in: .rect(cornerRadius: corner))
    .overlay {
      if look == .moving {
        RoundedRectangle(cornerRadius: corner)
          .strokeBorder(current ? Palette.accent : Palette.muted, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
      } else {
        RoundedRectangle(cornerRadius: corner)
          .strokeBorder(current ? Palette.accent : Palette.border, lineWidth: current ? 2 : 1)
      }
    }
    .clipShape(.rect(cornerRadius: corner))
    .shadow(color: .black.opacity(pane.floating ? 0.4 : 0), radius: 10)
    .contentShape(.rect(cornerRadius: corner))
  }

  private var corner: CGFloat { min(14, size.height / 4) }

  private var fill: Color {
    switch look {
    case .plain: Palette.panelLight
    case .lit: Palette.accent.opacity(0.35)
    case .moving: .clear
    }
  }
}
