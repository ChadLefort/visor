import SwiftUI
import VisorKit

struct JiraMappingSection: View {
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
    let unmapped = cards.filter { $0.place == nil }
    let places = rules.workStages + rules.endStages + ["ignore"]

    Section {
      if !otherBoards.isEmpty {
        Picker("Board to map", selection: $pickedBoardId) {
          Text("\(defaultBoard.name) (Default)").tag(Optional<Int>.none)

          ForEach(otherBoards, id: \.name) { board in
            if let id = board.id {
              Text(board.name).tag(Optional(id))
            }
          }
        }
        .disabled(disabled)
      }

      if !mappedBoard.hasShownStatus {
        Label("Show at least one status on the board.", systemImage: "exclamationmark.triangle")
          .font(.footnote)
          .foregroundStyle(Palette.red)
      }

      ForEach(warnings) { warning in
        Label(warning.message, systemImage: "exclamationmark.triangle")
          .font(.footnote)
          .foregroundStyle(Palette.yellow)
      }
    } header: {
      Text("Workflow for \(mappedBoard.name)")
    } footer: {
      Text("Assign each Jira status to the Visor stage it means.")
    }
    .listRowBackground(Palette.panel)

    if !unmapped.isEmpty {
      Section("Unmapped") {
        ForEach(unmapped) { card in statusRow(card, currentPlace: nil) }
      }
      .listRowBackground(Palette.panel)
    }

    ForEach(places, id: \.self) { place in
      let copy = rules.copy(for: place)
      let laneCards = cards.filter { $0.place == place }

      Section {
        if laneCards.isEmpty {
          Text("No statuses mapped here.")
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        } else {
          ForEach(laneCards) { card in statusRow(card, currentPlace: place) }
        }
      } header: {
        HStack(spacing: 8) {
          Circle().fill(stageColor(place)).frame(width: 8, height: 8)
          Text(copy.name)
        }
      } footer: {
        if !copy.meaning.isEmpty { Text(copy.meaning) }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func statusRow(_ card: JiraMappingCard, currentPlace: String?) -> some View {
    HStack(spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        Text(card.name).foregroundStyle(Palette.text)

        if let column = card.column {
          Text("Column: \(column)").font(.caption).foregroundStyle(Palette.dim)
        }
      }

      Spacer()

      Menu {
        Section("Work stages") {
          ForEach(rules.workStages, id: \.self) { target in
            moveButton(card: card, target: target, current: currentPlace)
          }
        }

        Section("Ends the ticket") {
          ForEach(rules.endStages, id: \.self) { target in
            moveButton(card: card, target: target, current: currentPlace)
          }
        }

        Section {
          moveButton(card: card, target: "ignore", current: currentPlace)
        }
      } label: {
        Label("Move", systemImage: "arrow.up.arrow.down")
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.accent)
      }
      .disabled(disabled)
      .accessibilityLabel("Move \(card.name)")
    }
  }

  private func moveButton(card: JiraMappingCard, target: String, current: String?) -> some View {
    Button {
      onChangeBoard(mappedBoard.placing(card.id, in: target))
    } label: {
      if target == current {
        Label(rules.copy(for: target).name, systemImage: "checkmark")
      } else {
        Text(rules.copy(for: target).name)
      }
    }
  }

  private func stageColor(_ place: String) -> Color {
    if place == "ignore" { return Palette.dim }

    return Palette.stage(place)
  }
}
