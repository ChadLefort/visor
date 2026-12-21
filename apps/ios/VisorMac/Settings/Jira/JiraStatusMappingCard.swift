import SwiftUI
import VisorKit

struct StatusCardSurface: View {
  let card: JiraMappingCard
  let disabled: Bool
  var lifted = false

  private var fill: Color {
    guard let place = card.place else { return Palette.yellow.opacity(0.10) }
    return place == "ignore" ? Palette.panelLight : Palette.stageSoft(place)
  }

  private var textColor: Color {
    guard let place = card.place else { return Palette.text }
    return place == "ignore" ? Palette.muted : Palette.stageText(place)
  }

  private var gripColor: Color {
    guard let place = card.place else { return Palette.yellow }
    return (place == "ignore" ? Palette.dim : Palette.stage(place)).opacity(0.55)
  }

  var body: some View {
    HStack(alignment: .top, spacing: 6) {
      JiraStatusGrip(color: gripColor)
        .padding(.top, 2)

      VStack(alignment: .leading, spacing: 1) {
        Text(card.name)
          .font(.system(size: 13.5, weight: .medium))
          .foregroundStyle(textColor)
          .fixedSize(horizontal: false, vertical: true)

        if let column = card.column {
          Text(column)
            .font(.system(size: 11.5))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.leading, 5)
    .padding(.trailing, 8)
    .padding(.vertical, 6)
    .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
    .background {
      if lifted {
        RoundedRectangle(cornerRadius: 7).fill(Palette.panelDark)
      }
      RoundedRectangle(cornerRadius: 7).fill(fill)
    }
    .overlay {
      if card.place == nil {
        RoundedRectangle(cornerRadius: 7)
          .strokeBorder(Palette.yellow.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
      } else if lifted {
        RoundedRectangle(cornerRadius: 7)
          .strokeBorder(Palette.border, lineWidth: 1)
      }
    }
    .opacity(disabled ? 0.6 : 1)
  }
}

struct StatusMappingCardView: View {
  let card: JiraMappingCard
  let disabled: Bool
  let drag: JiraStatusDrag
  let onMove: (String) -> Void

  @State private var menuOpen = false
  @State private var hovered = false
  @State private var hoveredMore = false
  @State private var keyed: String?
  @GestureState private var gestureActive = false
  @FocusState private var focused: Bool

  private var held: Bool { drag.active?.id == card.id }
  private var showsMore: Bool { !disabled && !drag.isDragging && (hovered || focused || menuOpen) }

  var body: some View {
    ZStack(alignment: .topTrailing) {
      StatusCardSurface(card: card, disabled: disabled)
        .opacity(held ? 0.5 : 1)
        .contentShape(.rect(cornerRadius: 7))
        .pointerStyle(disabled ? .default : held ? .grabActive : .grabIdle)
        .onGeometryChange(for: CGRect.self) {
          $0.frame(in: .named(drag.space))
        } action: {
          drag.cardFrames[card.id] = $0
        }
        .highPriorityGesture(
          DragGesture(minimumDistance: 4, coordinateSpace: .named(drag.space))
            .updating($gestureActive) { _, state, _ in state = true }
            .onChanged { value in
              guard !disabled else { return }
              drag.update(card: card, value: value)
            }
            .onEnded { value in
              guard !disabled else { return }
              if let moved = drag.commit(at: value.location) {
                onMove(moved.place)
              }
            }
        )
        .onChange(of: gestureActive) { _, active in
          if !active {
            if let moved = drag.commit() {
              onMove(moved.place)
            } else {
              drag.clearCancelled()
            }
          }
        }

      moveButton
    }
    .onHover { hovered = $0 }
    .focusable(!disabled)
    .focusEffectDisabled()
    .focused($focused)
    .overlay {
      if focused && !held && !drag.isDragging {
        RoundedRectangle(cornerRadius: 7)
          .strokeBorder(Palette.accent, lineWidth: 2)
      }
    }
    .onKeyPress(.return) {
      guard !disabled else { return .ignored }
      menuOpen = true
      return .handled
    }
    .contextMenu {
      ForEach(JiraMappingRules.shared.mappings, id: \.self) { place in
        let copy = JiraMappingRules.shared.copy(for: place)
        let title = place == "ignore" ? "Ignore" : copy.name

        Button {
          onMove(place)
        } label: {
          if card.place == place {
            Label(title, systemImage: "checkmark")
          } else {
            Text(title)
          }
        }
        .disabled(disabled)
      }
    }
    .accessibilityElement(children: .combine)
    .accessibilityLabel(card.name)
    .accessibilityHint("Drag to another stage, or press Return to move.")
    .accessibilityAction(named: "Move \(card.name)") {
      if !disabled { menuOpen = true }
    }
  }

  private var moveButton: some View {
    Button {
      menuOpen.toggle()
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(hoveredMore ? Palette.text : Palette.muted)
        .frame(width: 24, height: 24)
        .background(hoveredMore ? Palette.panelLight : Palette.panel, in: .rect(cornerRadius: 5))
        .contentShape(.rect(cornerRadius: 5))
    }
    .buttonStyle(.plain)
    .padding(4)
    .opacity(showsMore ? 1 : 0)
    .allowsHitTesting(showsMore)
    .onHover { hoveredMore = $0 }
    .disabled(disabled)
    .accessibilityLabel("Move \(card.name)")
    .help("Move to")
    .anchoredPopover(isPresented: $menuOpen, arrowEdge: .bottom) {
      movePopover
    }
  }

  private var movePopover: some View {
    let places = JiraMappingRules.shared.mappings

    return PopoverPanel(width: PopoverWidth.short, maxHeight: 460) {
      PopoverHeading("Move \(card.name)")

      ForEach(places, id: \.self) { place in
        MoveOptionRow(
          place: place,
          selected: card.place == place,
          highlighted: keyed == place
        ) {
          menuOpen = false
          onMove(place)
        }
      }
    }
    .popoverKeys(
      places,
      highlighted: $keyed,
      close: { menuOpen = false },
      choose: { place in
        menuOpen = false
        onMove(place)
      }
    )
  }
}

private struct MoveOptionRow: View {
  let place: String
  let selected: Bool
  let highlighted: Bool
  let action: () -> Void

  @Environment(VimFocus.self) private var vimFocus

  private var copy: JiraMappingRules.StageCopy { JiraMappingRules.shared.copy(for: place) }
  private var title: String { place == "ignore" ? "Ignore" : copy.name }

  var body: some View {
    Button(action: action) {
      HStack(spacing: Space.sm) {
        VStack(alignment: .leading, spacing: 2) {
          HStack(spacing: 6) {
            JiraStageDot(place: place)
            Text(title)
              .font(.system(size: 13.5, weight: .medium))
              .foregroundStyle(place == "ignore" ? Palette.muted : Palette.stageText(place))

            if copy.optional == true { JiraOptionalTag() }
          }

          Text(copy.meaning)
            .font(.system(size: 12))
            .foregroundStyle(Palette.dim)
            .padding(.leading, 13)
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if selected {
          Image(systemName: "checkmark")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.accent)
        }
      }
      .padding(.horizontal, Space.md)
      .frame(minHeight: 48)
      .rowHighlight(chosen: selected || highlighted, focused: highlighted && vimFocus.showsRing)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}
