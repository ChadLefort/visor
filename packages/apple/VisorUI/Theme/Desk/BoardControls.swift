#if os(macOS)
  import SwiftUI
  import VisorKit

  struct BoardSwitchStyle: ToggleStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
      Button {
        configuration.isOn.toggle()
      } label: {
        Capsule()
          .fill(configuration.isOn ? Palette.accent : Palette.text.opacity(0.15))
          .frame(width: 40, height: 24)
          .overlay(alignment: configuration.isOn ? .trailing : .leading) {
            Circle().fill(.white).frame(width: 20, height: 20).padding(2).shadow(
              color: .black.opacity(0.25), radius: 1, y: 1)
          }
          .animation(DeskMotion.enter, value: configuration.isOn)
          .opacity(enabled ? 1 : 0.5)
      }
      .buttonStyle(.plain)
      .vimKeyboardRing(in: Capsule())
      .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
  }

  struct BoardSlider: View {
    @Binding var value: Double
    let range: ClosedRange<Double>
    var width: CGFloat? = 260
    var onCommit: () -> Void = {}
    @Environment(\.vimKeys) private var vim
    @Environment(\.isEnabled) private var enabled
    @FocusState private var focused: Bool
    @State private var track: CGFloat = 0

    var body: some View {
      let span = range.upperBound - range.lowerBound
      let share = span > 0 ? (min(max(value, range.lowerBound), range.upperBound) - range.lowerBound) / span : 0

      ZStack(alignment: .leading) {
        Capsule().fill(Palette.text.opacity(0.12)).frame(height: 4)
        Capsule().fill(Palette.accent).frame(width: track * share, height: 4)
        Circle()
          .fill(.white)
          .frame(width: 20, height: 20)
          .shadow(color: .black.opacity(0.4), radius: 2, y: 1)
          .offset(x: max(track - 20, 0) * share)
      }
      .frame(width: width, height: 20)
      .onGeometryChange(for: CGFloat.self, of: \.size.width) { track = $0 }
      .opacity(enabled ? 1 : 0.5)
      .contentShape(.rect)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { drag in
            guard track > 0 else { return }

            value = range.lowerBound + min(max(drag.location.x / track, 0), 1) * span
          }
          .onEnded { _ in onCommit() }
      )
      .focusable()
      .focusEffectDisabled()
      .focused($focused)
      .vimFocusRing(focused && vim?.keyboardFocused != false, in: Capsule())
      .onKeyPress(.leftArrow) { step(-1) }
      .onKeyPress(.rightArrow) { step(1) }
      .onKeyPress(keys: [.leftArrow, .rightArrow], phases: .up) { _ in
        onCommit()

        return .ignored
      }
      .accessibilityElement()
      .accessibilityValue(Text(share, format: .percent.precision(.fractionLength(0))))
      .accessibilityAdjustableAction { direction in
        _ = step(direction == .increment ? 1 : -1)
        onCommit()
      }
    }

    private func step(_ by: Double) -> KeyPress.Result {
      let next = value + by * (range.upperBound - range.lowerBound) / 20

      value = min(max(next, range.lowerBound), range.upperBound)

      return .handled
    }
  }

  private struct WholeWords: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
      subviews.first?.sizeThatFits(widened(proposal, subviews)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
      subviews.first?.place(
        at: CGPoint(x: bounds.midX, y: bounds.midY), anchor: .center, proposal: widened(proposal, subviews))
    }

    private func widened(_ proposal: ProposedViewSize, _ subviews: Subviews) -> ProposedViewSize {
      let whole = subviews.first?.sizeThatFits(.unspecified).width ?? 0

      return ProposedViewSize(width: proposal.width.map { max($0, whole) }, height: proposal.height)
    }
  }

  struct BoardButtonStyle: ButtonStyle {
    var prominent = false
    var small = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
      WholeWords { configuration.label.lineLimit(1) }
        .font(.desk(.row, weight: prominent ? .semibold : .medium))
        .foregroundStyle(prominent ? Palette.onAccent : configuration.role == .destructive ? Palette.red : Palette.text)
        .padding(.horizontal, small ? Space.sm : 18)
        .frame(height: small ? ControlHeight.small : ControlHeight.regular)
        .boardCapsule(prominent: prominent, pressed: configuration.isPressed)
        .vimKeyboardRing(in: Capsule())
        .opacity(enabled ? 1 : 0.5)
    }
  }

  struct BoardChipToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
      Button {
        configuration.isOn.toggle()
      } label: {
        configuration.label
          .font(.desk(.caption, weight: .medium))
          .foregroundStyle(configuration.isOn ? Palette.text : Palette.muted)
          .boardChip(open: configuration.isOn)
      }
      .buttonStyle(.plain)
      .vimKeyboardRing(in: Capsule())
      .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI's plain button style fades a disabled label to half
  /// `.plain` fades a disabled row until its reason can't be read, so the row draws its own disabled look.
  private struct CheckRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label }
  }

  struct BoardCheckStyle: ToggleStyle {
    enum Mark { case check, radio }

    var mark = Mark.check
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
      let shape = RoundedRectangle(cornerRadius: mark == .radio ? 10 : 6, style: .continuous)

      Button {
        configuration.isOn.toggle()
      } label: {
        HStack(spacing: Space.md) {
          shape
            .fill(configuration.isOn ? Palette.accent : .clear)
            .strokeBorder(configuration.isOn ? .clear : Palette.text.opacity(0.3), lineWidth: 1.5)
            .frame(width: 20, height: 20)
            .overlay { if configuration.isOn { chosen } }
            .opacity(enabled ? 1 : 0.5)

          configuration.label
            .foregroundStyle(enabled ? Palette.text : Palette.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(.rect)
      }
      .buttonStyle(CheckRowStyle())
      .vimKeyboardRing(in: RoundedRectangle(cornerRadius: Space.xs, style: .continuous))
      .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }

    @ViewBuilder private var chosen: some View {
      switch mark {
      case .check:
        Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.onAccent)
      case .radio:
        Circle().fill(Palette.onAccent).frame(width: 8, height: 8)
      }
    }
  }

  struct BoardPicker<Value: Hashable>: View {
    let title: String
    var inBar = false
    var fills = false
    @Binding var selection: Value
    let choices: [(value: Value, name: String)]
    var mark: (Value) -> MenuMark? = { _ in nil }

    var body: some View {
      Menu {
        Picker(title, selection: $selection) {
          ForEach(choices, id: \.value) { choice in
            Label {
              Text(choice.name)
            } icon: {
              mark(choice.value)
            }
            .tag(choice.value)
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } label: {
        PopUpLabel(inBar: inBar) {
          mark(selection)
          Text(choices.first { $0.value == selection }?.name ?? title)

          if fills { Spacer(minLength: Space.xs) }
        }
      }
      .boardPopUp(fills: fills)
      .accessibilityLabel(title)
    }
  }

  struct PopUpLabel<Content: View>: View {
    var inBar = false
    @ViewBuilder let content: Content

    var body: some View {
      let row = HStack(spacing: Space.xs) {
        content.lineLimit(1)
        Image(systemName: "chevron.up.chevron.down").font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .foregroundStyle(Palette.text)
      .accessibilityElement(children: .combine)

      if inBar {
        row.font(.desk(.row, weight: .medium))
          .padding(.horizontal, 18)
          .frame(height: ControlHeight.regular)
          .boardCapsule(prominent: false, pressed: false)
      } else {
        row.font(FieldLook.font()).fieldBox()
      }
    }
  }

  extension View {
    func boardPopUp(fills: Bool = false) -> some View {
      menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).fixedSize(horizontal: !fills, vertical: true)
        .menuChoices()
    }

    // oxlint-disable-next-line visor/comments -- SwiftUI draws a Picker's choices in a Menu as toggles, in the toggle style around it
    /// A toggle style made of several views, like a settings row's, would turn each choice in a menu into as many items.
    func menuChoices() -> some View { toggleStyle(.automatic) }

    func boardCapsule(prominent: Bool, pressed: Bool) -> some View {
      controlGlass(in: .capsule, tint: prominent ? Palette.accent : nil)
        .overlay {
          Capsule().fill(.black.opacity(pressed ? 0.12 : 0)).animation(DeskMotion.hover, value: pressed)
            .allowsHitTesting(
              false)
        }
        .contentShape(.capsule)
    }

    func boardChip(open: Bool = false) -> some View {
      padding(.horizontal, 12)
        .frame(minHeight: ControlHeight.small)
        .fixedSize()
        .controlGlass(in: .capsule, tint: open ? Palette.accent.opacity(0.3) : nil)
        .contentShape(.capsule)
    }
  }
#endif
