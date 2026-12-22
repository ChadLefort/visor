import SwiftUI
import VisorKit

struct JiraBoardPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let currentId: Int?
  let boardList: JiraBoardList?
  let problem: String?
  let onRetry: () -> Void
  let onSelect: (Int) -> Void

  @State private var query = ""
  @State private var remote: [JiraBoardSummary]?
  @State private var searching = false

  var body: some View {
    NavigationStack {
      List {
        if let problem, boardList == nil {
          Section {
            Text(problem).font(.footnote).foregroundStyle(Palette.red)
            Button("Try again", action: onRetry)
          }
          .listRowBackground(Palette.panel)
        } else if groups.isEmpty {
          Section {
            Text(searching ? "Searching boards..." : "No matching boards.").foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        } else {
          ForEach(groups) { group in
            Section(group.name) {
              ForEach(group.boards) { board in
                Button {
                  onSelect(board.id)
                } label: {
                  HStack {
                    VStack(alignment: .leading, spacing: 2) {
                      Text(board.name).foregroundStyle(Palette.text)
                      Text([board.project?.key, board.typeLabel].compactMap { $0 }.joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                    }
                    Spacer()
                    if board.id == currentId {
                      Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                    }
                  }
                }
              }
            }
            .listRowBackground(Palette.panel)
          }
        }
      }
      .scrollContentBackground(.hidden)
      .searchable(text: $query, prompt: "Search boards")
      .navigationTitle("Default board")
      .inlineBarTitle()
      .barItems {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
      }
      .task(id: query) { await searchIfNeeded() }
    }
    .drawer()
  }

  private var shownBoards: [JiraBoardSummary] {
    if let remote, !query.trimmingCharacters(in: .whitespaces).isEmpty { return remote }

    return (boardList?.boards ?? []).filter { $0.matches(query) }
  }

  private var groups: [JiraBoardList.Group] { JiraBoardList.grouped(shownBoards) }

  private func searchIfNeeded() async {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, boardList?.complete == false else {
      remote = nil
      return
    }

    searching = true
    defer { searching = false }
    try? await Task.sleep(for: .milliseconds(250))
    guard !Task.isCancelled else { return }

    remote = try? await app.queries.fetch(JiraService.searchBoards(trimmed))
  }
}
