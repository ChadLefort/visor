import SwiftUI
import VisorKit

struct JiraWorkflowMappingSection: View {
  let defaultBoard: JiraBoard
  let otherBoards: [JiraBoard]
  let mappedBoard: JiraBoard
  let mappedIsDefault: Bool
  @Binding var pickedBoardId: Int?
  let disabled: Bool
  let onChangeBoard: (JiraBoard) -> Void

  @State private var drag = JiraStatusDrag()
  @Environment(\.accessibilityReduceMotion) private var still

  private var rules: JiraMappingRules { JiraMappingRules.shared }

  var body: some View {
    let cards = mappedBoard.mappingCards
    let warnings = mappedBoard.warnings
    let flagged = Set(
      warnings.compactMap { warning -> String? in
        if case .uncovered(let stage, _) = warning { return stage }
        return nil
      }
    )
    let unmapped = cards.filter { $0.place == nil }

    Section {
      if !otherBoards.isEmpty {
        boardPickerRow
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        if !mappedBoard.hasShownStatus {
          JiraSettingsNotice(text: "Show at least one status on the board.", isError: true)
        }

        if !warnings.isEmpty {
          VStack(alignment: .leading, spacing: Space.xs) {
            ForEach(warnings) { warning in
              JiraSettingsNotice(text: warning.message)
            }
          }
        }

        if !unmapped.isEmpty {
          unmappedTray(unmapped)
        }

        UniformColumnsLayout(columns: rules.workStages.count, spacing: Space.xs, minHeight: 136) {
          ForEach(rules.workStages, id: \.self) { place in
            MappingLaneView(
              place: place,
              cards: cards.filter { $0.place == place },
              warn: flagged.contains(place),
              disabled: disabled,
              drag: drag,
              onMove: move
            )
          }
        }

        EndsLanesLayout(spacing: Space.xs, minHeight: 136) {
          endsHeader

          ForEach(rules.endStages, id: \.self) { place in
            MappingLaneView(
              place: place,
              cards: cards.filter { $0.place == place },
              warn: flagged.contains(place),
              disabled: disabled,
              drag: drag,
              onMove: move
            )
          }

          MappingLaneView(
            place: "ignore",
            cards: cards.filter { $0.place == "ignore" },
            warn: false,
            disabled: disabled,
            drag: drag,
            onMove: move
          )
        }
      }
      .coordinateSpace(.named(drag.space))
      .overlay(alignment: .topLeading) {
        if let active = drag.active {
          StatusCardSurface(card: active, disabled: false, lifted: true)
            .frame(width: drag.cardSize.width)
            .scaleEffect(still ? 1 : 1.03)
            .shadow(color: .black.opacity(0.32), radius: 14, y: 6)
            .position(drag.previewCenter)
            .allowsHitTesting(false)
        }
      }
      .onKeyPress(.escape) {
        guard drag.isDragging else { return .ignored }
        drag.cancel()
        return .handled
      }
      .padding(.vertical, Space.xxs)
      .settingsSpan()
      .settingsRowHeight(0)
    } header: {
      Text("Workflow for \(mappedBoard.name)")
    } footer: {
      Text("Drag each Jira status to the stage it means.")
    }
  }

  private var boardPickerRow: some View {
    HStack(alignment: .center, spacing: Space.xl) {
      Text("Board to map")
        .font(.system(size: 14.5, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      JiraMappedBoardPicker(
        defaultBoard: defaultBoard,
        otherBoards: otherBoards,
        mappedBoard: mappedBoard,
        mappedIsDefault: mappedIsDefault,
        disabled: disabled
      ) { id in
        pickedBoardId = id
      }
    }
    .padding(.vertical, Space.xxs)
    .settingsRowHeight(0)
  }

  private var endsHeader: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      Text("Ends the ticket")
        .font(.system(size: 13.5, weight: .semibold))
        .foregroundStyle(Palette.text)
      Text("Leaves My tickets. Chat archives.")
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.dim)
    }
    .padding(.top, Space.xxs)
    .padding(.bottom, 6)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(alignment: .bottom) {
      Rectangle().fill(Palette.border).frame(height: 1)
    }
  }

  private func unmappedTray(_ cards: [JiraMappingCard]) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
        Text("Not mapped")
          .font(.system(size: 13.5, weight: .semibold))
          .foregroundStyle(Palette.yellow)
        Text("Shown, but Visor won't act")
          .font(.system(size: 13.5))
          .foregroundStyle(Palette.muted)
      }

      WrappingRow(spacing: Space.xs) {
        ForEach(cards) { card in
          StatusMappingCardView(card: card, disabled: disabled, drag: drag) { place in
            move(card.id, to: place)
          }
          .frame(minWidth: 150, maxWidth: 220)
        }
      }
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.yellow.opacity(0.08), in: .rect(cornerRadius: 10))
    .overlay(
      RoundedRectangle(cornerRadius: 10)
        .strokeBorder(Palette.yellow.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
    )
  }

  private func move(_ id: String, to place: String) {
    guard mappedBoard.stages[id] != place else { return }

    onChangeBoard(mappedBoard.placing(id, in: place))
  }
}

private struct JiraMappedBoardPicker: View {
  let defaultBoard: JiraBoard
  let otherBoards: [JiraBoard]
  let mappedBoard: JiraBoard
  let mappedIsDefault: Bool
  let disabled: Bool
  let onPick: (Int?) -> Void

  @State private var open = false
  @State private var keyed: String?

  private struct Choice: Identifiable {
    let key: String
    let board: JiraBoard
    let isDefault: Bool
    var id: String { key }
  }

  private var choices: [Choice] {
    [Choice(key: "default", board: defaultBoard, isDefault: true)]
      + otherBoards.compactMap { board in
        board.id.map { Choice(key: String($0), board: board, isDefault: false) }
      }
  }

  var body: some View {
    Button {
      open.toggle()
    } label: {
      ViewThatFits(in: .horizontal) {
        mappedTriggerLabel(compact: true)
        mappedTriggerLabel(compact: false)
      }
      .frame(maxWidth: 340, alignment: .trailing)
    }
    .buttonStyle(.plain)
    .disabled(disabled)
    .opacity(disabled ? 0.55 : 1)
    .accessibilityLabel("Board to map")
    .accessibilityValue(mappedBoard.name)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.short) {
        ForEach(choices) { choice in
          let selected = choice.isDefault ? mappedIsDefault : (!mappedIsDefault && choice.board.id == mappedBoard.id)

          PopoverRow(
            choice.board.name,
            selected: selected,
            highlighted: keyed == choice.key
          ) {
            open = false
            onPick(choice.isDefault ? nil : choice.board.id)
          } lead: {
            EmptyView()
          } trailing: {
            if choice.isDefault {
              Text("Default")
                .font(.system(size: 12))
                .foregroundStyle(Palette.dim)
                .fixedSize()
            }
          }
        }
      }
      .popoverKeys(
        choices.map(\.key),
        highlighted: $keyed,
        close: { open = false },
        choose: { key in
          open = false
          onPick(key == "default" ? nil : Int(key))
        }
      )
    }
  }

  private func mappedTriggerLabel(compact: Bool) -> some View {
    HStack(spacing: Space.sm) {
      Text(mappedBoard.name)
        .foregroundStyle(Palette.text)
        .lineLimit(1)
        .truncationMode(.tail)
        .fixedSize(horizontal: compact, vertical: false)

      Spacer(minLength: Space.xs)

      if mappedIsDefault {
        Text("Default")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .fixedSize()
      }

      Image(systemName: "chevron.down")
        .font(.system(size: 10.5, weight: .semibold))
        .foregroundStyle(Palette.dim)
    }
    .font(.system(size: 13.5, weight: .medium))
    .padding(.horizontal, 14)
    .frame(minWidth: 220, minHeight: 34, maxHeight: 34)
    .fixedSize(horizontal: compact, vertical: false)
    .boardCapsule(prominent: false, pressed: false)
  }
}

private struct MappingLaneView: View {
  let place: String
  let cards: [JiraMappingCard]
  let warn: Bool
  let disabled: Bool
  let drag: JiraStatusDrag
  let onMove: (String, String) -> Void

  private var copy: JiraMappingRules.StageCopy { JiraMappingRules.shared.copy(for: place) }
  private var isOptional: Bool { copy.optional == true }
  private var isDashed: Bool { place == "ignore" || (isOptional && cards.isEmpty) }
  private var targeted: Bool { drag.isDragging && drag.hoveredLane == place }
  private var showsDropSlot: Bool { targeted && drag.active?.place != place }
  private var stageColor: Color { place == "ignore" ? Palette.dim : Palette.stage(place) }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      laneHeader

      Text(copy.meaning)
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
        .lineSpacing(1.5)
        .fixedSize(horizontal: false, vertical: true)

      VStack(alignment: .leading, spacing: 6) {
        if cards.isEmpty, !showsDropSlot {
          Text(emptyText)
            .font(.system(size: 13, weight: warn ? .medium : .regular))
            .foregroundStyle(warn ? Palette.yellow : Palette.dim)
            .padding(.vertical, 6)
            .padding(.horizontal, 2)
        } else {
          ForEach(cards) { card in
            StatusMappingCardView(card: card, disabled: disabled, drag: drag) { target in
              onMove(card.id, target)
            }
          }
        }

        if showsDropSlot {
          RoundedRectangle(cornerRadius: 7)
            .fill(place == "ignore" ? Palette.panelLight : Palette.stageSoft(place))
            .overlay(
              RoundedRectangle(cornerRadius: 7)
                .strokeBorder(stageColor, style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
            )
            .frame(height: 32)
        }
      }
      .padding(.top, 2)

      Spacer(minLength: 0)
    }
    .padding(10)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(laneFill, in: .rect(cornerRadius: 10))
    .overlay(laneBorder)
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .named(drag.space))
    } action: {
      drag.laneFrames[place] = $0
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(copy.name)
  }

  private var emptyText: String {
    if warn { return "Needs a status" }
    return isOptional ? "Not used" : "No status"
  }

  private var laneHeader: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 5) {
        JiraStageDot(place: place)
        Text(copy.name)
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(place == "ignore" ? Palette.muted : Palette.stageText(place))
          .fixedSize()

        if isOptional { JiraOptionalTag() }
      }

      VStack(alignment: .leading, spacing: 3) {
        HStack(spacing: 5) {
          JiraStageDot(place: place)
          Text(copy.name)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(place == "ignore" ? Palette.muted : Palette.stageText(place))
            .lineLimit(1)
        }

        if isOptional { JiraOptionalTag() }
      }
    }
  }

  private var laneFill: Color {
    if targeted { return stageColor.opacity(0.10) }
    if warn { return Palette.yellow.opacity(0.08) }
    if isDashed { return .clear }
    return Palette.bg
  }

  private var laneBorder: some View {
    let color: Color =
      if targeted {
        stageColor
      } else if drag.isDragging {
        Palette.border
      } else if warn {
        Palette.yellow.opacity(0.45)
      } else {
        Palette.borderSubtle
      }

    let dashed = !targeted && (drag.isDragging || isDashed)
    let style = StrokeStyle(lineWidth: targeted ? 2 : 1, dash: dashed ? [5, 4] : [])

    return RoundedRectangle(cornerRadius: 10).strokeBorder(color, style: style)
  }
}
