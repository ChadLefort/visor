import SwiftUI
import VisorKit

/// The statuses an issue's workflow can move it to from where it is, as the web's status menu lists
/// them; picking one moves it in Jira.
struct JiraMoveSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let key: String
  let status: String
  let board: JiraBoard?
  let onMoved: () async -> Void
  @State private var transitions = Resource<[JiraTransition]>()
  @State private var moving: String?

  var body: some View {
    NavigationStack {
      List {
        Section {
          ForEach((moves ?? []).filter { $0.status != status }) { move in
            Button {
              Task { await take(move) }
            } label: {
              HStack {
                StagePill(label: move.status, stage: stage(move.status, move.statusCategory))
                if move.name != move.status && move.name != "Move to \(move.status)" {
                  Text(move.name).font(.caption).foregroundStyle(Palette.dim)
                }
                Spacer()
                if moving == move.id { ProgressView() }
              }
            }
            .disabled(moving != nil)
          }
        } header: {
          HStack(spacing: 6) {
            Text("From")
            StagePill(label: status, stage: stage(status, nil))
          }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .screenBackground()
      .navigationTitle("Move \(key)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if moves?.allSatisfy({ $0.status == status }) == true {
          ContentUnavailableView("No other statuses from here", systemImage: "arrow.triangle.branch")
        } else {
          ResourceStatus(resource: transitions, failure: "Can't read where \(key) can move")
        }
      }
      .task {
        await transitions.load(app.client) {
          try await $0.get("/api/jira/issues/\(VisorClient.escape(key))/transitions", as: [JiraTransition].self)
        }
      }
    }
    .failureAlert()
    .presentationDetents([.medium, .large])
  }

  private var moves: [JiraTransition]? { transitions.value }

  private func stage(_ status: String, _ category: String?) -> String {
    board?.stage(status: status, category: category) ?? "new"
  }

  private func take(_ move: JiraTransition) async {
    moving = move.id

    defer { moving = nil }

    let moved: Void? = await app.attempt("Couldn't move \(key) to \(move.status)") {
      try await $0.send("/api/jira/issues/\(key)/transitions", ["id": move.id])
    }

    guard moved != nil else { return }

    await onMoved()
    dismiss()
  }
}
