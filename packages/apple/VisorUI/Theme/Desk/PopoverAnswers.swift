#if os(macOS)
  import SwiftUI
  import VisorKit

  struct PopoverAnswer {
    let label: String
    var role: ButtonRole?
    var prominent = false
    var ready = true
    let choose: () -> Void
  }

  struct PopoverAnswers: View {
    private enum Side: CaseIterable { case dismiss, confirm }

    let dismiss: PopoverAnswer
    let confirm: PopoverAnswer
    var small = false
    @State private var marked: Side?

    init(dismiss: PopoverAnswer, confirm: PopoverAnswer, small: Bool = false, startsOnConfirm: Bool = true) {
      self.dismiss = dismiss
      self.confirm = confirm
      self.small = small
      _marked = State(initialValue: startsOnConfirm ? .confirm : .dismiss)
    }

    var body: some View {
      HStack(spacing: Space.xs) {
        Spacer(minLength: 0)
        button(dismiss, .dismiss)
        button(confirm, .confirm)
      }
      .background(KeyWindow())
      .popoverKeys(Side.allCases, highlighted: $marked, across: true, close: dismiss.choose) { side in
        let answer = side == .confirm ? confirm : dismiss

        if answer.ready { answer.choose() }
      }
    }

    private func button(_ answer: PopoverAnswer, _ side: Side) -> some View {
      Button(answer.label, role: answer.role, action: answer.choose)
        .buttonStyle(BoardButtonStyle(prominent: answer.prominent, small: small))
        .overlay {
          if marked == side {
            Capsule().strokeBorder(Palette.blue, lineWidth: VimFocusRing.shared.width).allowsHitTesting(false)
          }
        }
        .disabled(!answer.ready)
        .accessibilityAddTraits(marked == side ? .isSelected : [])
    }
  }

  // oxlint-disable-next-line visor/comments -- NSPopover leaves the keys in the window it opened over
  /// Gives the popover's window the keys as it opens, so none goes on to what had them, like a terminal.
  private struct KeyWindow: NSViewRepresentable {
    final class Taker: NSView {
      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        Task { [weak self] in self?.window?.makeKey() }
      }
    }

    func makeNSView(context: Context) -> Taker { Taker() }

    func updateNSView(_ view: Taker, context: Context) {}
  }
#endif
