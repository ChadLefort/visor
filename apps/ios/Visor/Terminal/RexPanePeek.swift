import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
// An overlay rather than a full-screen cover, which would cancel the touch still holding the map.
@Observable
final class RexPanePeek {
  let window: String
  let current: String?
  let pick: (RexSessions.Pane) -> Void
  private(set) var holding: Bool
  private(set) var hovered: String?
  @ObservationIgnored var frame: CGRect = .zero
  @ObservationIgnored private var start: CGPoint?
  @ObservationIgnored private var moved = false

  init(window: String, current: String?, holding: Bool, pick: @escaping (RexSessions.Pane) -> Void) {
    self.window = window
    self.current = current
    self.holding = holding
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

    if hovered != pane?.id { hovered = pane?.id }
  }

  func release(in window: RexSessions.Window?) -> RexSessions.Pane? {
    holding = false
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
    let window = app.rex.sessions?.sessions.lazy.flatMap(\.windows).first { $0.id == peek.window }

    ZStack {
      Rectangle()
        .fill(.ultraThinMaterial)
        .overlay(Color.black.opacity(0.35))
        .ignoresSafeArea()
        .onTapGesture { close() }
        .accessibilityLabel("Close the panes")
        .accessibilityAddTraits(.isButton)

      if let window {
        VStack(spacing: 18) {
          map(window)
          Text(peek.holding ? "Slide to a pane and let go" : "Tap a pane to switch to it")
            .font(.footnote)
            .foregroundStyle(Palette.muted)
        }
        .padding(24)
        .scaleEffect(shown || reduceMotion ? 1 : 0.6)
      }
    }
    .background {
      Button("Close the panes") { close() }.keyboardShortcut(.cancelAction).hidden()
    }
    .accessibilityAddTraits(.isModal)
    .accessibilityAction(.escape) { close() }
    .sensoryFeedback(.selection, trigger: peek.hovered) { _, now in now != nil }
    .onAppear {
      withAnimation(.spring(response: 0.28, dampingFraction: 0.72)) { shown = true }
    }
    .onChange(of: window == nil) { _, gone in
      if gone { close() }
    }
  }

  private func map(_ window: RexSessions.Window) -> some View {
    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.stacked) { pane in
          let frame = pane.frame(in: geometry.size).insetBy(dx: 3, dy: 3)

          tile(pane, number: (window.panes.firstIndex { $0.id == pane.id } ?? 0) + 1, frame: frame)
            .offset(x: frame.minX, y: frame.minY)
        }
      }
    }
    .aspectRatio(1.6, contentMode: .fit)
    .frame(maxWidth: 460)
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .global)
    } action: {
      peek.frame = $0
    }
  }

  private func tile(_ pane: RexSessions.Pane, number: Int, frame: CGRect) -> some View {
    let showing = pane.id == peek.current
    let hovered = pane.id == peek.hovered
    let status = app.rex.status(of: pane)
    let detail = showing ? "Showing" : status.label ?? pane.program

    return Button {
      close()
      peek.pick(pane)
    } label: {
      VStack(alignment: .leading, spacing: 2) {
        Group {
          if pane.floating {
            Image(systemName: "macwindow").font(.system(size: 16)).foregroundStyle(Palette.muted)
          } else {
            RexProgramMark(program: pane.program, size: 20)
          }
        }
        .padding(.bottom, 4)

        Text(pane.name(number))
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(2)
          .minimumScaleFactor(0.8)

        if let detail {
          Text(detail).font(.caption).foregroundStyle(showing ? Palette.accent : Palette.muted).lineLimit(1)
        }
      }
      .padding(10)
      .frame(width: frame.width, height: frame.height, alignment: .bottomLeading)
      .background(hovered ? Palette.accent.opacity(0.35) : Palette.panelLight, in: .rect(cornerRadius: 14))
      .overlay {
        RoundedRectangle(cornerRadius: 14)
          .strokeBorder(showing ? Palette.accent : Palette.border, lineWidth: showing ? 2 : 1)
      }
      .clipShape(.rect(cornerRadius: 14))
      .shadow(color: .black.opacity(pane.floating ? 0.4 : 0), radius: 10)
      .contentShape(.rect(cornerRadius: 14))
    }
    .buttonStyle(.plain)
    .accessibilityLabel([pane.name(number), detail].compactMap { $0 }.joined(separator: ", "))
    .accessibilityAddTraits(showing ? .isSelected : [])
  }

  private func close() {
    app.panePeek = nil
  }
}
