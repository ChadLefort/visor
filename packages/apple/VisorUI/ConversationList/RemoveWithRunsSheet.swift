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
    #if os(macOS)
      desk.task { await load() }
    #else
      phone.task { await load() }
    #endif
  }

  #if os(macOS)
    private var desk: some View {
      DeskSheet(RemovalWords.title(item)) {
        Text(RemovalWords.outcome([item])).foregroundStyle(Palette.muted)

        if let choice = removable?.choice {
          let withRuns = chosen ?? choice.ticked

          Toggle(isOn: Binding(get: { withRuns }, set: { chosen = $0 })) {
            Text(choice.label)
            Text(withRuns ? choice.description : "\(choice.description) \(choice.off)")
          }
          .toggleStyle(SettingsRowSwitch())
        } else if removable == nil && submission.problem == nil {
          LoadingRing()
        }

        if let problem = submission.problem { Text(problem).foregroundStyle(Palette.red) }
      } actions: {
        Button("Cancel") { dismiss() }
        Button("Remove", role: .destructive, action: remove).disabled(submission.sending || removable == nil)
      }
    }
  #else
    private var phone: some View {
      NavigationStack {
        List {
          Section {
            Text(RemovalWords.outcome([item])).foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)

          if let choice = removable?.choice {
            let withRuns = chosen ?? choice.ticked

            Section {
              Toggle(choice.label, isOn: Binding(get: { withRuns }, set: { chosen = $0 })).tint(Palette.accent)
            } footer: {
              Text(withRuns ? choice.description : "\(choice.description) \(choice.off)")
            }
            .listRowBackground(Palette.panel)
          } else if removable == nil && submission.problem == nil {
            LoadingRing().frame(maxWidth: .infinity).listRowBackground(Color.clear)
          }

          if let problem = submission.problem {
            Text(problem).foregroundStyle(Palette.red).listRowBackground(Color.clear)
          }
        }
        .listScreen()
        .navigationTitle(RemovalWords.title(item))
        .toggleStyle(.switch)
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        }
        .safeAreaInset(edge: .bottom) {
          Button(role: .destructive, action: remove) {
            Text("Remove").fontWeight(.semibold).frame(maxWidth: .infinity)
          }
          .glassButton(prominent: true)
          .tint(Palette.red)
          .controlSize(.large)
          .disabled(submission.sending || removable == nil)
          .padding(16)
        }
      }
      .drawer()
    }
  #endif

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

    let withRuns = chosen ?? removable.choice?.ticked ?? false

    submission.run {
      do {
        let stayed = try await client.remove(item.key, runs: withRuns, seen: removable.runs.map(\.key))

        if !stayed.isEmpty { app.failure = stayed.joined(separator: " ") }

        app.queries.invalidate(StorageService.view.key)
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
