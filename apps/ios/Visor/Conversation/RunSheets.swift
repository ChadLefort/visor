import SwiftUI
import VisorKit

struct CombineSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let runs: [Run]
  @State private var unticked: Set<String> = []
  @State private var stopsAfter: String?
  @State private var stages: [TicketStage]?
  @State private var sending = false
  @State private var problem: String?

  private var ticked: [String] { runs.map(\.key).filter { !unticked.contains($0) } }

  var body: some View {
    NavigationStack {
      List {
        Section {
          ForEach(runs) { run in
            Button {
              if unticked.remove(run.key) == nil { unticked.insert(run.key) }
            } label: {
              HStack(spacing: 12) {
                Image(systemName: unticked.contains(run.key) ? "circle" : "checkmark.circle.fill")
                  .foregroundStyle(unticked.contains(run.key) ? Palette.dim : Palette.accent)
                VStack(alignment: .leading, spacing: 2) {
                  Text(run.title).foregroundStyle(Palette.text).lineLimit(1)
                  if let branch = run.branch {
                    Text(branch).font(.mono(13)).foregroundStyle(Palette.cyan).lineLimit(1)
                  }
                }
              }
            }
          }
        } header: {
          Text("Branches to stack, in this order").textCase(nil)
        } footer: {
          if let problem { Text(problem).foregroundStyle(Palette.red) }
        }
        .listRowBackground(Palette.panel)

        if let stages, !stages.isEmpty {
          Section("Stops after") {
            Picker("Stops after", selection: $stopsAfter) {
              Text("Workflow's default").tag(String?.none)
              ForEach(stages) { Text($0.name).tag(Optional($0.id)) }
            }
            .pickerStyle(.inline)
            .labelsHidden()
          }
          .listRowBackground(Palette.panel)
        }
      }
      .listScreen()
      .navigationTitle("Combine into one stack")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      }
      .safeAreaInset(edge: .bottom) {
        Button(action: combine) {
          Text("Combine \(ticked.count) runs").fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .controlSize(.large)
        .disabled(sending || ticked.count < 2)
        .padding(16)
      }
    }
    .presentationDetents([.medium, .large])
    .task { await loadStages() }
  }

  private func loadStages() async {
    guard model.instance == nil, let client = model.client else { return }

    let project = runs.first?.project ?? model.ticket?.repository
    let workflow = app.dashboard?.projects?.first { $0.path == project }?.workflow

    do {
      stages = try await RunWorkflows.load(client).stopStages(workflow)
    } catch {
      problem = error.localizedDescription
    }
  }

  private func combine() {
    guard let client = model.client else { return }

    let (keys, stage, key) = (ticked, stopsAfter, model.key)

    sending = true
    problem = nil
    Task {
      do {
        try await client.combineRuns(keys, of: key, stopsAfter: stage)
        dismiss()
      } catch {
        problem = error.localizedDescription
      }

      sending = false
    }
  }
}

struct MoveRunSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let run: Run
  @State private var answers: RunInstances?
  @State private var target: String?
  @State private var sending = false
  @State private var problem: String?

  private var here: String? { model.instance?.url ?? app.group.link?.selfURL }

  private var targets: [RunTarget] {
    (app.group.link?.members ?? []).filter { $0.url != here && $0.url != run.instance?.url }.map { member in
      RunTarget(member, answer: answers?.instances.first { $0.url == member.url })
    }
  }

  var body: some View {
    NavigationStack {
      List {
        Section {
          if run.instance != nil, let here {
            choice(here, pickable: true) {
              Image(systemName: "desktopcomputer").foregroundStyle(Palette.accent).frame(width: 24)
              Text("This instance").foregroundStyle(Palette.text)
            }
          }

          ForEach(targets) { option in
            choice(option.id, pickable: option.pickable) {
              InstanceBadge(instance: option.member, size: 24)
              VStack(alignment: .leading, spacing: 1) {
                Text(option.member.name).foregroundStyle(Palette.text)
                Text(option.status).font(.caption).foregroundStyle(Palette.dim)
              }
            }
          }
        } header: {
          Text("Where it carries on").textCase(nil)
        } footer: {
          if let problem { Text(problem).foregroundStyle(Palette.red) }
        }
        .listRowBackground(Palette.panel)
      }
      .listScreen()
      .navigationTitle("Move \(run.title)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      }
      .safeAreaInset(edge: .bottom) {
        Button(action: move) {
          Text("Move").fontWeight(.semibold).frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .controlSize(.large)
        .disabled(sending || target == nil)
        .padding(16)
      }
    }
    .presentationDetents([.medium, .large])
    .task {
      guard let project = run.project ?? model.ticket?.repository, let client = model.client else { return }

      // oxlint-disable-next-line visor/comments
      // As on the web, an instance whose answer didn't come reads as Can't tell and can still be picked.
      answers = try? await client.runInstances(project: project)
    }
  }

  private func choice(_ url: String, pickable: Bool, @ViewBuilder label: () -> some View) -> some View {
    Button {
      target = url
    } label: {
      HStack(spacing: 12) {
        label()
        Spacer(minLength: 0)
        if target == url { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
      }
    }
    .disabled(!pickable)
  }

  private func move() {
    guard let client = model.client, let target else { return }

    let (moved, key) = (run.key, model.key)

    sending = true
    problem = nil
    Task {
      do {
        try await client.moveRun(moved, of: key, to: target)
        dismiss()
      } catch {
        problem = error.localizedDescription
      }

      sending = false
    }
  }
}
