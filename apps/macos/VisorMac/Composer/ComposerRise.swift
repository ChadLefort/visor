import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI takes two or three screen refreshes to lay out a chat's message box, so it opens in one step and only what is drawn moves into place
struct ComposerRise: Equatable {
  var open = false
  var settled = false
  var growth: CGFloat = 60

  fileprivate var end: CGFloat { open ? 1 : 0 }
}

extension EnvironmentValues {
  @Entry fileprivate var composerRise = ComposerRise()
}

extension Transaction {
  @Entry var raisesComposer = false

  static var raisingComposer: Transaction {
    var raising = Transaction()

    raising.raisesComposer = true

    return raising
  }
}

extension View {
  func composerRises(_ part: ComposerPart) -> some View { modifier(ComposerRising(part: part)) }

  func composerPaper() -> some View { modifier(ComposerPaper()) }

  func raisesComposer(_ open: Bool) -> some View { modifier(RaisesComposer(open: open)) }
}

private nonisolated struct ComposerStand: Equatable {
  let open: Bool
  let height: CGFloat
}

private struct RaisesComposer: ViewModifier {
  let open: Bool
  @State private var settled = false
  @State private var growth = ComposerRise().growth

  func body(content: Content) -> some View {
    content
      .environment(\.composerRise, ComposerRise(open: open, settled: settled, growth: growth))
      .task(id: open) {
        settled = false

        guard open, (try? await Task.sleep(for: .seconds(DeskMotion.drawerDuration))) != nil else { return }

        settled = true
      }
      .onGeometryChange(for: ComposerStand.self) { [open] in
        ComposerStand(open: open, height: $0.size.height)
      } action: { before, now in
        if before.open != now.open { growth = abs(now.height - before.height) }
      }
  }
}

private struct ComposerPaper: ViewModifier {
  @Environment(\.glassDepth) private var depth

  func body(content: Content) -> some View {
    content
      .environment(\.glassDepth, depth + 1)
      .background {
        Color.clear
          .paperGlass(Palette.panel, in: RoundedRectangle(cornerRadius: ComposerLook.radius, style: .continuous))
          .composerRises(.edge)
      }
  }
}

private struct ComposerRising: ViewModifier {
  let part: ComposerPart
  @Environment(\.composerRise) private var rise
  @State private var arrived = false

  func body(content: Content) -> some View {
    let here = arrived || rise.settled || DeskMotion.still

    content
      .animation(DeskMotion.still ? nil : DeskMotion.easeOut(DeskMotion.drawerDuration)) {
        $0.modifier(RisingPart(part: part, rise: rise, drawn: here ? rise.end : 0))
      }
      .animation(DeskMotion.fade.delay(0.05)) { $0.opacity(part != .tools || here ? 1 : 0) }
      .onAppear { arrived = true }
  }
}

private struct RisingPart: ViewModifier, Animatable {
  let part: ComposerPart
  let rise: ComposerRise
  var drawn: CGFloat

  var animatableData: CGFloat {
    get { drawn }
    set { drawn = newValue }
  }

  func body(content: Content) -> some View {
    let left = rise.end - drawn

    content
      .padding(.top, part == .edge ? left * rise.growth : 0)
      .offset(offset(left))
  }

  private func offset(_ left: CGFloat) -> CGSize {
    let slim = ComposerLook.slimCard
    let card = ComposerLook.card

    return switch part {
    case .above: CGSize(width: 0, height: left * rise.growth)
    case .text:
      CGSize(
        width: 0,
        height: left * (rise.growth + slim.top + ComposerLook.slimField.top - card.top - ComposerLook.fieldTop))
    case .edge, .tools: .zero
    case .buttons: CGSize(width: left * (card.trailing - slim.trailing), height: left * (card.bottom - slim.bottom))
    }
  }
}
