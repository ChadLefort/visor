import SwiftUI
import VisorKit

struct RemoveWithRunsSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let item: Ticket
  let removed: () -> Void
  @State private var removable: RemovableRuns?
  @State private var chosen: Bool?
  @State private var submission = Submission()

  var body: some View {
    NavigationStack {
      List {
        Section {
          Text(RemovalWords.outcome).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)

        if let removable, !removable.runs.isEmpty {
          let choice = removable.choice
          let withRuns = chosen ?? choice.ticked

          Section {
            Toggle(choice.label, isOn: Binding(get: { withRuns }, set: { chosen = $0 })).tint(Palette.accent)
          } footer: {
            Text(
              withRuns
                ? choice.description : "\(choice.description) Left off, its runs stay as conversations of their own."
            )
          }
          .listRowBackground(Palette.panel)
        } else if removable == nil && submission.problem == nil {
          ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
        }

        if let problem = submission.problem {
          Text(problem).foregroundStyle(Palette.red).listRowBackground(Color.clear)
        }
      }
      .listScreen()
      .navigationTitle(RemovalWords.title(item))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      }
      .safeAreaInset(edge: .bottom) {
        Button(role: .destructive, action: remove) {
          Text("Remove").fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        .tint(Palette.red)
        .controlSize(.large)
        .disabled(submission.sending || removable == nil)
        .padding(16)
      }
    }
    .presentationDetents([.medium, .large])
    .task { await load() }
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      removable = try await client.removableRuns(item.key)
    } catch {
      submission.problem = error.localizedDescription
    }
  }

  private func remove() {
    guard let client = app.client, let removable else { return }

    let withRuns = chosen ?? removable.choice.ticked

    submission.run {
      do {
        let stayed = try await client.remove(item.key, runs: withRuns, seen: removable.runs.map(\.key))

        if !stayed.isEmpty { app.failure = stayed.joined(separator: " ") }

        dismiss()
        removed()
      } catch {
        self.removable = nil
        await load()
        throw error
      }
    }
  }
}
