import SwiftUI
import VisorKit

struct JiraWorkflowMappingSection: View {
  let defaultBoard: JiraBoard
  let otherBoards: [JiraBoard]
  let mappedBoard: JiraBoard
  @Binding var pickedBoardId: Int?
  let disabled: Bool
  let onChangeBoard: (JiraBoard) -> Void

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

      VStack(alignment: .leading, spacing: Space.md) {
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

        workLanes(cards: cards, flagged: flagged)
        endAndIgnoredLanes(cards: cards, flagged: flagged)
      }
      .padding(.vertical, Space.xs)
      .settingsSpan()
    } header: {
      Text("Workflow for \(mappedBoard.name)")
    } footer: {
      Text("Drag each Jira status to the stage it means.")
    }
  }

  private var boardPickerRow: some View {
    LabeledContent("Board to map") {
      Picker("Board to map", selection: $pickedBoardId) {
        Text("\(defaultBoard.name) (Default)").tag(Int?.none)
        ForEach(otherBoards, id: \.name) { board in
          if let id = board.id {
            Text(board.name).tag(Optional(id))
          }
        }
      }
      .labelsHidden()
      .frame(minWidth: 220)
      .disabled(disabled)
    }
  }

  private func unmappedTray(_ cards: [JiraMappingCard]) -> some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Text("Not mapped")
          .font(.system(size: 13.5, weight: .semibold))
          .foregroundStyle(Palette.text)
        Text("Shown, but Visor won't act")
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
      }

      WrappingRow(spacing: Space.xs) {
        ForEach(cards) { card in
          StatusMappingCardView(card: card, disabled: disabled) { place in
            move(card.id, to: place)
          }
          .frame(minWidth: 160, maxWidth: 220)
        }
      }
    }
    .padding(Space.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.yellow.opacity(0.08), in: .rect(cornerRadius: 12))
    .overlay(
      RoundedRectangle(cornerRadius: 12)
        .strokeBorder(Palette.yellow.opacity(0.35), style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
    )
  }

  private func workLanes(cards: [JiraMappingCard], flagged: Set<String>) -> some View {
    HStack(alignment: .top, spacing: Space.xs) {
      ForEach(rules.workStages, id: \.self) { place in
        MappingLaneView(
          place: place,
          cards: cards.filter { $0.place == place },
          warn: flagged.contains(place),
          disabled: disabled,
          onMove: move
        )
      }
    }
  }

  private func endAndIgnoredLanes(cards: [JiraMappingCard], flagged: Set<String>) -> some View {
    HStack(alignment: .bottom, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: Space.xs) {
        HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
          Text("Ends the ticket")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Palette.text)
          Text("Leaves My tickets. Chat archives.")
            .font(.system(size: 12.5))
            .foregroundStyle(Palette.dim)
        }
        .padding(.bottom, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .bottom) {
          Rectangle().fill(CardLook.hairline).frame(height: 1)
        }

        HStack(alignment: .top, spacing: Space.xs) {
          ForEach(rules.endStages, id: \.self) { place in
            MappingLaneView(
              place: place,
              cards: cards.filter { $0.place == place },
              warn: flagged.contains(place),
              disabled: disabled,
              onMove: move
            )
          }
        }
      }
      .frame(maxWidth: .infinity)
      .layoutPriority(3)

      MappingLaneView(
        place: "ignore",
        cards: cards.filter { $0.place == "ignore" },
        warn: false,
        disabled: disabled,
        onMove: move
      )
      .frame(maxWidth: 340)
      .layoutPriority(2)
    }
  }

  private func move(_ id: String, to place: String) {
    guard mappedBoard.stages[id] != place else { return }

    onChangeBoard(mappedBoard.placing(id, in: place))
  }
}

private struct MappingLaneView: View {
  let place: String
  let cards: [JiraMappingCard]
  let warn: Bool
  let disabled: Bool
  let onMove: (String, String) -> Void

  @State private var targeted = false

  private var copy: JiraMappingRules.StageCopy { JiraMappingRules.shared.copy(for: place) }
  private var isOptional: Bool { copy.optional == true }
  private var isDashed: Bool { place == "ignore" || (isOptional && cards.isEmpty) }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: 6) {
        StageDot(place: place)
        Text(copy.name)
          .font(.system(size: 13.5, weight: .semibold))
          .foregroundStyle(place == "ignore" ? Palette.muted : Palette.stageText(place))
          .lineLimit(1)

        if isOptional {
          Text("Optional")
            .font(.system(size: 10.5, weight: .medium))
            .foregroundStyle(Palette.dim)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Palette.text.opacity(0.06), in: .capsule)
        }
      }

      Text(copy.meaning)
        .font(.system(size: 11.5))
        .foregroundStyle(Palette.dim)
        .lineLimit(2)
        .fixedSize(horizontal: false, vertical: true)

      if cards.isEmpty {
        Text(emptyText)
          .font(.system(size: 12.5, weight: warn ? .medium : .regular))
          .foregroundStyle(warn ? Palette.yellow : Palette.dim)
          .padding(.top, Space.xs)
      } else {
        VStack(alignment: .leading, spacing: 6) {
          ForEach(cards) { card in
            StatusMappingCardView(card: card, disabled: disabled) { target in
              onMove(card.id, target)
            }
          }
        }
        .padding(.top, 2)
      }

      Spacer(minLength: 0)
    }
    .padding(10)
    .frame(maxWidth: .infinity, minHeight: 132, alignment: .topLeading)
    .background(laneFill, in: .rect(cornerRadius: 12))
    .overlay(laneBorder)
    .dropDestination(for: String.self) { items, _ in
      guard !disabled, let id = items.first, !id.isEmpty else { return false }
      onMove(id, place)
      return true
    } isTargeted: { isOver in
      targeted = isOver
    }
  }

  private var emptyText: String {
    if warn { return "Needs a status" }
    return isOptional ? "Not used" : "No status"
  }

  private var laneFill: Color {
    if targeted { return Palette.accent.opacity(0.12) }
    if isDashed { return .clear }
    return Palette.bg.opacity(0.55)
  }

  private var laneBorder: some View {
    let color: Color = targeted ? Palette.accent : warn ? Palette.yellow.opacity(0.6) : CardLook.hairline
    let style = StrokeStyle(lineWidth: targeted ? 1.5 : 1, dash: isDashed && !targeted ? [5, 4] : [])

    return RoundedRectangle(cornerRadius: 12).strokeBorder(color, style: style)
  }
}

private struct StatusMappingCardView: View {
  let card: JiraMappingCard
  let disabled: Bool
  let onMove: (String) -> Void

  @State private var menuOpen = false

  var body: some View {
    let tint = card.place.map { $0 == "ignore" ? Palette.text : Palette.stage($0) } ?? Palette.yellow

    HStack(spacing: 6) {
      Image(systemName: "line.3.horizontal")
        .font(.system(size: 10, weight: .medium))
        .foregroundStyle(Palette.dim)

      VStack(alignment: .leading, spacing: 1) {
        Text(card.name)
          .font(.system(size: 12.5, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(2)
        if let column = card.column {
          Text(column)
            .font(.system(size: 11))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Button {
        menuOpen = true
      } label: {
        Image(systemName: "ellipsis")
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(Palette.dim)
          .frame(width: 22, height: 22)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(disabled)
      .help("Move \(card.name)")
      .anchoredPopover(isPresented: $menuOpen, arrowEdge: .bottom) {
        movePopover
      }
    }
    .padding(.horizontal, 8)
    .padding(.vertical, 7)
    .background(tint.opacity(card.place == "ignore" ? 0.06 : 0.14), in: .rect(cornerRadius: 8))
    .overlay(
      RoundedRectangle(cornerRadius: 8)
        .strokeBorder(tint.opacity(card.place == "ignore" ? 0.12 : 0.28), lineWidth: 1)
    )
    .draggable(card.id)
  }

  private var movePopover: some View {
    PopoverPanel(width: PopoverWidth.short) {
      PopoverHeading("Move \(card.name)")
      ForEach(JiraMappingRules.shared.mappings, id: \.self) { place in
        let copy = JiraMappingRules.shared.copy(for: place)
        let title = place == "ignore" ? "Ignore" : copy.name

        PopoverRow(
          title,
          detail: copy.meaning,
          selected: card.place == place
        ) {
          menuOpen = false
          onMove(place)
        } lead: {
          StageDot(place: place)
        }
      }
    }
  }
}

private struct StageDot: View {
  let place: String

  var body: some View {
    if place == "approved" {
      Image(systemName: "checkmark")
        .font(.system(size: 10, weight: .bold))
        .foregroundStyle(Palette.stage(place))
        .frame(width: 10, height: 10)
    } else if place == "ignore" {
      Circle()
        .strokeBorder(Palette.dim, lineWidth: 1.5)
        .frame(width: 8, height: 8)
    } else {
      Circle()
        .fill(Palette.stage(place))
        .frame(width: 8, height: 8)
    }
  }
}
