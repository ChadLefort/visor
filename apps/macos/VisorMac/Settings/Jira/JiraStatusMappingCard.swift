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
      DragHandle(color: gripColor)
        .frame(width: 10, height: 14)
        .padding(.top, 2)

      VStack(alignment: .leading, spacing: 1) {
        Text(card.name)
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(textColor)
          .fixedSize(horizontal: false, vertical: true)

        if let column = card.column {
          Text(column)
            .font(.desk(.caption))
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

  @State private var hovered = false
  @GestureState private var gestureActive = false
  @FocusState private var focused: Bool

  private var held: Bool { drag.active?.id == card.id }
  private var showsMore: Bool { !disabled && !drag.isDragging && (hovered || focused) }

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
    .contextMenu { moveMenuItems }
    .accessibilityElement(children: .combine)
    .accessibilityLabel(card.name)
    .accessibilityHint("Drag to another stage, or use the Move menu.")
  }

  @ViewBuilder
  private var moveMenuItems: some View {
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

  private var moveButton: some View {
    Menu {
      moveMenuItems
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .frame(width: 24, height: 24)
        .background(Palette.panel, in: .rect(cornerRadius: 5))
        .contentShape(.rect(cornerRadius: 5))
    }
    .menuStyle(.borderlessButton)
    .menuIndicator(.hidden)
    .fixedSize()
    .padding(4)
    .opacity(showsMore ? 1 : 0)
    .allowsHitTesting(showsMore)
    .disabled(disabled)
    .accessibilityLabel("Move \(card.name)")
    .help("Move to")
  }
}
